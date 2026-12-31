import type { ActivityContext } from "./types/BehaviorTypes";

type Signal = "head" | "trunk" | "motor";
export type SourceFrame = { image: HTMLCanvasElement; sourceTime: number };
type Peak = { sourceTime?: number; signal: Signal; value: number; time: number; block: number | null; image: HTMLCanvasElement };
type Stored = { id:string; session:string; expires:number; local?:boolean; salt:Uint8Array<ArrayBuffer>; iv:Uint8Array<ArrayBuffer>; data:ArrayBuffer };
const day = 86400000;

async function database() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request = indexedDB.open("neuroexplora-private",1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos",{keyPath:"id"});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(op:(store:IDBObjectStore)=>void) {
  const db = await database();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx = db.transaction("photos","readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      op(tx.objectStore("photos"));
    });
  } finally { db.close(); }
}

export async function storedPhotos(session?:string, remove=false) {
  const rows:Stored[] = [];
  await transaction(store=>{
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const row = cursor.value as Stored;
      if (row.expires <= Date.now() || (remove && row.session === session)) cursor.delete();
      else if (row.session === session) rows.push(row);
      cursor.continue();
    };
  });
  return rows;
}

async function derive(password:string,salt:Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},base,
    {name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
function params(row:Omit<Stored,"data">) {
  return {name:"AES-GCM",iv:row.iv,additionalData:new TextEncoder().encode(JSON.stringify([row.session,row.id,row.expires]))};
}

export class PhotoEvidence {
  private key?: CryptoKey | "local";
  private salt = crypto.getRandomValues(new Uint8Array(16));
  private maxima = new Map<string, number>();
  private peaks = new Map<string, Peak>();
  private pending = new Set<Promise<void>>();
  private session = "";
  failed = false;

  async enable(session:string, password?:string) {
    if (password === undefined) {
      this.session=session;
      this.key="local";
      return;
    }
    if (password.length < 14) throw new Error("Utilice una frase de al menos 14 caracteres.");
    const current = (await storedPhotos(session)).filter(row=>!row.local);
    if (current.length) this.salt = current[0]!.salt;
    const key = await derive(password,this.salt);
    if (current.length) {
      try { await crypto.subtle.decrypt(params(current[0]!),key,current[0]!.data); }
      catch { throw new Error("La frase no coincide con las evidencias guardadas. Puede continuar sin fotos."); }
    }
    this.session = session;
    this.key = key;
  }

  consider(ctx:ActivityContext, signal:Signal, value:number|null, image?:HTMLCanvasElement, sourceTime=ctx.elapsedSessionTimeMs) {
    if (!this.key || this.session !== ctx.sessionId || !ctx.attemptId ||
        !ctx.scenarioId || ctx.activityState !== "running-block" || value == null || !Number.isFinite(value) || value<=0) return;
    const id = ctx.attemptId+"/"+signal;
    const highest = this.maxima.get(id) ?? 0;
    if (value < highest || (value === highest && this.peaks.has(id))) return;
    this.maxima.set(id,value);
    if (!image) {
      this.peaks.delete(id);
      this.failed=true;
      return;
    }
    this.peaks.set(id,{signal,value,sourceTime,time:ctx.elapsedSessionTimeMs,block:ctx.blockNumber,image});
  }

  frame(input: ImageBitmap | HTMLVideoElement, ctx: ActivityContext): SourceFrame | undefined {
    if (!this.key || ctx.sessionId!==this.session || ctx.activityState!=="running-block" || !ctx.attemptId) return;
    const width = "videoWidth" in input ? input.videoWidth : input.width;
    const height = "videoHeight" in input ? input.videoHeight : input.height;
    if (!width || !height) return;
    try {
      const image=document.createElement("canvas");
      const scale=Math.min(320/width,480/height,1);
      image.width=Math.round(width*scale);
      image.height=Math.round(height*scale);
      const pen=image.getContext("2d");
      if (!pen) throw new Error();
      pen.drawImage(input,0,0,image.width,image.height);
      return {image,sourceTime:ctx.elapsedSessionTimeMs};
    } catch { this.failed=true; return; }
  }

  discard(attempt?:string) {
    for (const id of this.maxima.keys()) {
      if (attempt && !id.startsWith(attempt+"/")) continue;
      this.peaks.delete(id);
      this.maxima.delete(id);
    }
  }

  save(attempt?:string) {
    if (!this.key || !attempt) return;
    const key=this.key;
    const selected=[...this.peaks].filter(([id])=>id.startsWith(attempt+"/"));
    this.discard(attempt);
    if (!selected.length) return;
    const work=Promise.all(selected.map(async ([id,peak])=>{
      const meta={id:this.session+"/"+id,session:this.session,expires:Date.now()+day,salt:this.salt,iv:crypto.getRandomValues(new Uint8Array(12))};
      const jpeg=await new Promise<Blob>((resolve,reject)=>peak.image.toBlob(b=>b?resolve(b):reject(),"image/jpeg",0.72));
      const header=new TextEncoder().encode(JSON.stringify({signal:peak.signal,value:peak.value,time:peak.time,block:peak.block,sourceTime:peak.sourceTime,version:2})+"\n");
      const bytes=await new Blob([header,jpeg]).arrayBuffer();
      if (key==="local") return {...meta,local:true,data:bytes};
      const data=await crypto.subtle.encrypt(params(meta),key,bytes);
      return {...meta,data};
    })).then(rows=>transaction(store=>rows.forEach(row=>store.put(row)))).catch(()=>{this.failed=true;});
    this.pending.add(work);
    void work.finally(()=>this.pending.delete(work));
  }

  async finish() {
    await Promise.all(this.pending);
    this.key=undefined;
    this.discard();
  }
}

export async function readPhotos(session:string,password:string) {
  const rows=await storedPhotos(session);
  if (!rows.length) return [];
  const legacy=rows.find(row=>!row.local);
  const key=legacy && password ? await derive(password,legacy.salt) : null;
  return Promise.all(rows.filter(row=>row.local || key).map(async row=>{
    const bytes=new Uint8Array(row.local ? row.data : await crypto.subtle.decrypt(params(row),key!,row.data));
    if (Date.now()>=row.expires) throw new Error();
    const split=bytes.indexOf(10);
    const info=JSON.parse(new TextDecoder().decode(bytes.slice(0,split))) as Omit<Peak,"image">;
    return {...info,attempt:row.id.split("/")[1],expires:row.expires,image:new Blob([bytes.slice(split+1)],{type:"image/jpeg"})};
  }));
}
