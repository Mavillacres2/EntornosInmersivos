import { afterEach, describe, expect, it, vi } from "vitest";
import { ANALYSIS_CONFIG } from "../config/AnalysisConfig";
import { MediaPipeManager } from "../mediapipe/MediaPipeManager";
import type { MediaPipeRuntime } from "../mediapipe/MediaPipeRuntime";
import { VisionWorkerClient } from "../mediapipe/VisionWorkerClient";
import { VisionWorkerHandler } from "../mediapipe/VisionWorkerHandler";
import type { VisionRequest, VisionResponse } from "../mediapipe/VisionWorkerProtocol";

class FakeWorker {
  onmessage: Worker["onmessage"] = null;
  onerror: Worker["onerror"] = null;
  onmessageerror: Worker["onmessageerror"] = null;
  terminate = vi.fn();
  postMessage = vi.fn((request: VisionRequest, _transfers: Transferable[] = []) => {
    if (request.type !== "analyze") queueMicrotask(() => this.reply({ id: request.id, type: "ready" }));
  });
  reply(response: VisionResponse) { this.onmessage?.call(this as unknown as Worker, { data: response } as MessageEvent<VisionResponse>); }
  frames() { return this.postMessage.mock.calls.map(([request]) => request).filter(request => request.type === "analyze"); }
}

const frame = () => ({timestampMs: 123,headOrientation:null,faceLandmarks:null,faceDetected:false,faceUpdated:true,poseLandmarks:null,poseUpdated:false,quality:"unavailable" as const});
const video = () => ({srcObject:{},readyState:2,videoWidth:640,videoHeight:480,currentTime:1}) as HTMLVideoElement;
const bitmap = () => ({width:640,height:480,close:vi.fn()}) as unknown as ImageBitmap;
const command = (id:number, image:ImageBitmap|null) => ({id,type:"analyze" as const,mode:"upper-staggered" as const,image,width:640,height:480,currentTime:1,sourceId:1,timestampMs:123,includeFaceLandmarks:false});

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

describe("worker transport and frame ownership",()=>{
  it("transfiere el fotograma sin reducir resolución y conserva configuración, resultado y tiempo",async()=>{
    const worker=new FakeWorker(), image=bitmap(), captureFrame=vi.fn(async()=>image);
    const manager=new MediaPipeManager(ANALYSIS_CONFIG,{workerFactory:()=> (worker.onmessage ? new FakeWorker() : worker) as unknown as Worker,captureFrame});
    await manager.initialize();
    expect(worker.postMessage.mock.calls[0]?.[0]).toMatchObject({type:"initialize",config:ANALYSIS_CONFIG});
    const source=video(), operation=manager.analyzeUpperBodyStaggered(source,123);
    await vi.waitFor(()=>expect(worker.frames()).toHaveLength(1));
    const request=worker.frames()[0]!;
    expect(request).toMatchObject({timestampMs:123,width:640,height:480,currentTime:1,mode:"upper-staggered"});
    expect(worker.postMessage.mock.calls.at(-1)?.[1]).toEqual([image]);
    worker.reply({id:request.id,type:"frame",frame:frame(),diagnostics:{face:{calls:1}}});
    expect(await operation).toEqual(frame());
    expect(image.close).toHaveBeenCalledOnce();
    expect(manager.getPerformanceDiagnostics()).toMatchObject({execution:"worker",face:{calls:1}});
    manager.dispose();expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("cierra y descarta una captura si cambia la cámara mientras se obtiene el bitmap",async()=>{
    const worker=new FakeWorker(), image=bitmap();let resolve!:(image:ImageBitmap)=>void;
    const captureFrame=vi.fn(()=>new Promise<ImageBitmap>(done=>{resolve=done;}));
    const manager=new MediaPipeManager(ANALYSIS_CONFIG,{workerFactory:()=> (worker.onmessage ? new FakeWorker() : worker) as unknown as Worker,captureFrame});
    await manager.initialize();const source=video();const operation=manager.analyzeUpperBody(source,123);
    const rejected=expect(operation).rejects.toMatchObject({name:"AbortError"});
    await vi.waitFor(()=>expect(captureFrame).toHaveBeenCalledOnce());
    source.srcObject={} as MediaStream;resolve(image);await rejected;
    expect(worker.frames()).toHaveLength(0);expect(image.close).toHaveBeenCalledOnce();manager.dispose();
  });

  it("un reset no acepta la respuesta de un intento anterior ni reinicia contadores al pausar",async()=>{
    const worker=new FakeWorker(), manager=new MediaPipeManager(ANALYSIS_CONFIG,{workerFactory:()=> (worker.onmessage ? new FakeWorker() : worker) as unknown as Worker,captureFrame:async()=>bitmap()});
    await manager.initialize();const operation=manager.analyzeUpperBodyStaggered(video(),123);
    const rejected=expect(operation).rejects.toMatchObject({name:"AbortError"});
    await vi.waitFor(()=>expect(worker.frames()).toHaveLength(1));
    manager.resetUpperBodyAnalysis(false);
    expect(worker.postMessage.mock.calls.at(-1)?.[0]).toMatchObject({type:"reset-upper",resetMetrics:false});
    worker.reply({id:worker.frames()[0]!.id,type:"frame",frame:frame(),diagnostics:{}});await rejected;
    manager.dispose();
  });

  it("libera solicitudes pendientes al cerrar y permite inicializar un Worker nuevo",async()=>{
    const first=new FakeWorker(), second=new FakeWorker();let calls=0;
    const manager=new MediaPipeManager(ANALYSIS_CONFIG,{workerFactory:()=> (++calls===2?first:calls===3?second:new FakeWorker()) as unknown as Worker,captureFrame:async()=>bitmap()});
    await manager.initialize();const operation=manager.analyzeFullBody(video(),123);
    const rejected=expect(operation).rejects.toMatchObject({name:"AbortError"});
    await vi.waitFor(()=>expect(first.frames()).toHaveLength(1));manager.dispose();await rejected;
    await manager.initialize();expect(second.postMessage.mock.calls[0]?.[0].type).toBe("initialize");manager.dispose();
  });

  it("correlaciona respuestas por identificador y rechaza toda la cola si falla el Worker",async()=>{
    const worker=new FakeWorker(),client=new VisionWorkerClient(worker as unknown as Worker);
    const a=client.request(command(0,null)),b=client.request(command(0,null));
    const [ra,rb]=worker.frames();worker.reply({id:rb!.id,type:"frame",frame:frame(),diagnostics:{}});
    expect(await b).toMatchObject({id:rb!.id});
    const rejected=expect(a).rejects.toThrow("GPU error");
    worker.onerror!.call(worker as unknown as Worker,{message:"GPU error",preventDefault:vi.fn()} as unknown as ErrorEvent);
    await rejected;expect(worker.terminate).toHaveBeenCalledOnce();
    expect(ra!.id).not.toBe(rb!.id);
  });

  it("un Worker bloqueado vence sin bloquear la interfaz ni dejar solicitudes pendientes",async()=>{
    vi.useFakeTimers();const worker=new FakeWorker(),client=new VisionWorkerClient(worker as unknown as Worker);
    const operation=client.request(command(0,null));const rejected=expect(operation).rejects.toThrow("tiempo de espera");
    await vi.advanceTimersByTimeAsync(15001);await rejected;expect(worker.terminate).toHaveBeenCalledOnce();
  });
});

describe("original runtime inside the worker",()=>{
  it("mantiene la identidad de cámara y pasa al runtime los mismos píxeles, tiempos y opciones",async()=>{
    const analyze=vi.fn(()=>frame());const runtime={initialize:vi.fn(async()=>{}),dispose:vi.fn(),resetUpperBodyAnalysis:vi.fn(),resetBodyAnalysis:vi.fn(),analyzeUpperBodyStaggered:analyze,getPerformanceDiagnostics:()=>({face:{calls:1}})};
    const make=vi.fn(()=>runtime as unknown as MediaPipeRuntime),handler=new VisionWorkerHandler(make);
    expect(await handler.handle({id:1,type:"initialize",config:ANALYSIS_CONFIG})).toEqual({id:1,type:"ready"});
    expect(make).toHaveBeenCalledWith(ANALYSIS_CONFIG);
    const image=bitmap();expect(await handler.handle(command(2,image))).toMatchObject({type:"frame",frame:frame()});
    const captured=analyze.mock.calls[0] as unknown as [any,number,boolean];
    expect(captured[0]).toMatchObject({image,videoWidth:640,videoHeight:480,currentTime:1,readyState:2});
    expect(captured.slice(1)).toEqual([123,false]);expect(image.close).toHaveBeenCalledOnce();
    await handler.handle({...command(3,bitmap()),currentTime:2});
    const next=analyze.mock.calls[1] as unknown as [any,number,boolean];
    expect(next[0].srcObject).toBe(captured[0].srcObject);
    await handler.handle({...command(4,bitmap()),sourceId:2});
    expect((analyze.mock.calls[2] as unknown as [any])[0].srcObject).not.toBe(captured[0].srcObject);
    await handler.handle({id:5,type:"reset-upper",resetMetrics:false});
    expect(runtime.resetUpperBodyAnalysis).toHaveBeenCalledWith(false);
  });

  it("cierra el bitmap también si la inferencia falla",async()=>{
    const runtime={initialize:async()=>{},analyzeUpperBodyStaggered:()=>{throw new Error("inference failed");}};
    const handler=new VisionWorkerHandler(()=>runtime as unknown as MediaPipeRuntime);
    await handler.handle({id:1,type:"initialize",config:ANALYSIS_CONFIG});const image=bitmap();
    expect(await handler.handle(command(2,image))).toMatchObject({type:"error",message:"inference failed"});
    expect(image.close).toHaveBeenCalledOnce();
  });
});
