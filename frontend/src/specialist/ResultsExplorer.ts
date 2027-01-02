import type {SessionDetail, TimelineResponse, TimelineSample} from "./SpecialistDataApi";
import {recordedBlinks, cognitiveIndicators, performanceByRound, distractorStarts, observationSummary, difficultyLabel} from "./ResultIndicators";
import {eventName} from "./EventHistory";
import "./resultsExplorer.css";

type Activity = SessionDetail["activityResults"][number];
type Row = Record<string,unknown>;
type Block = Row & {scenarioId:string;blockNumber:number;condition:string;posture?:Summary["posture"]};
type Summary = Row & {byBlock?:Block[];upperBodyQuality?:Row;dataQuality?:Row;handCoverage?:Row;posture?:{source?:string;shoulders?:Row;trunk?:Row}};
const worlds = new Map([["classroom","Aula escolar"],["space-station","Estación espacial"],["interactive-museum","Museo interactivo"]]);
const names = new Map([["none","Sin distractores"],["baseline","Sin distractores"],["visual","Visual"],["auditory","Auditiva"],["combined","Combinada"]]);
const label = (id:string)=>worlds.get(id) ?? id;
const condition = (id:string)=>names.get(id) ?? id ?? "Sin condición";
const finite = (v:unknown):v is number=>typeof v==="number" && Number.isFinite(v);
const fmt = (v:unknown,unit="")=>finite(v)?v.toLocaleString("es-EC",{maximumFractionDigits:2})+unit:"—";
const pct = (n:unknown,d:unknown)=>finite(n)&&finite(d)&&d>0&&n>=0&&n<=d?100*n/d:null;
const fraction = (n:unknown,d:unknown)=>pct(n,d)!==null?fmt(n)+" de "+fmt(d)+" · "+fmt(pct(n,d)," %"):"Sin datos suficientes";
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls=""){
  const node=document.createElement(tag);node.textContent=text;node.className=cls;return node;
}
function action(text:string,run:()=>void){
  const b=el("button",text,"nxAction");b.type="button";b.onclick=run;return b;
}
function picker(parent:HTMLElement,title:string,choices:string[]){
  const wrap=el("label",title,"nxField"), sel=el("select");
  choices.forEach((v,i)=>sel.add(new Option(v,String(i))));
  wrap.append(sel);parent.append(wrap);return sel;
}
function trials(a:Activity){
  return (Array.isArray(a.result.trials)?a.result.trials:[]).filter((r):r is Row=>!!r&&typeof r==="object");
}
function response(t:Row){
  if(t.omission===true||t.isOmission===true)return "Omisión";
  if(t.commissionError===true)return "Comisión";
  if(t.correct===true||t.hit===true||t.correctRejection===true||t.isCorrect===true)return "Correcta";
  if(t.isCorrect===false&&t.isOmission===false)return "Selección incorrecta";
  return "Sin clasificación";
}

type EventFilters = {scenarioId?:string;blockNumber?:number;condition?:string;lane?:string;startMs?:number;endMs?:number};
/** Counts recorded outcomes without assigning a timestamp to an unanchored trial. */
export function eventAvailability(items:Activity[],events:TimelineResponse["events"],filters:EventFilters={}) {
  const selected=items.filter(a=>!filters.scenarioId||a.scenarioId===filters.scenarioId);
  const categories=filters.lane && filters.lane!=="Todas" ? [filters.lane] : ["Correcta","Omisión","Comisión","Selección incorrecta"];
  if(!categories.some(c=>["Estímulo","Correcta","Omisión","Comisión","Selección incorrecta"].includes(c)))return "";
  const messages:string[]=[];
  let scoped=0,unknown=false;
  for(const lane of categories){
    let expected=0,missing=0;
    for(const a of selected){
      const all=trials(a);
      if(!all.length){
        if(filters.blockNumber!==undefined||filters.condition){unknown=true;continue;}
        const m=Object.fromEntries(cognitiveIndicators(a.activityId,a.result));
        const v=m[({Estímulo:"Ensayos",Correcta:"Respuestas correctas",Omisión:"Omisiones",Comisión:"Errores de comisión","Selección incorrecta":"Errores de selección"} as Record<string,string>)[lane]??""];
        if(finite(v)){expected+=v;missing+=v;scoped+=v;}else unknown=true;
        continue;
      }
      const group=all.filter(t=>(filters.blockNumber===undefined||(a.activityId==="visual-discrimination"?Number(t.blockIndex)+1:t.blockNumber)===filters.blockNumber)&&
        (!filters.condition||condition(String(a.activityId==="visual-discrimination"?t.blockType:t.condition))===condition(filters.condition)));
      for(const t of group){
        if(response(t)==="Sin clasificación"&&lane!=="Estímulo")unknown=true;
        if(lane!=="Estímulo"&&response(t)!==lane)continue;
        expected++;scoped++;
        const id=t.globalTrialNumber??t.trialId;
        const block=a.activityId==="visual-discrimination"?Number(t.blockIndex)+1:t.blockNumber;
        const anchored=a.attemptId&&finite(id)&&events.some(e=>e.attemptId===a.attemptId&&e.scenarioId===a.scenarioId&&e.blockNumber===block&&
          e.type===(lane==="Estímulo"?"TRIAL_STARTED":"TRIAL_ENDED")&&finite(e.elapsedMs)&&
          (!e.activityState||e.activityState==="running-block")&&e.details?.globalTrialNumber===id);
        if(!anchored)missing++;
      }
    }
    if(missing){
      const noun=({Estímulo:["ensayo","ensayos"],Correcta:["respuesta correcta","respuestas correctas"],Omisión:["omisión","omisiones"],Comisión:["comisión","comisiones"],"Selección incorrecta":["selección incorrecta","selecciones incorrectas"]} as Record<string,string[]>)[lane]?.[expected===1?0:1]??"resultados";
      messages.push(`Se ${expected===1?"registró":"registraron"} ${expected} ${noun} en las actividades, bloques y condiciones seleccionados. `+
        (missing===expected?"Esta sesión no dispone de información temporal compatible para representar esos resultados en la gráfica.":`${missing} ${missing===1?"resultado carece":"resultados carecen"} de información temporal compatible para su ubicación en la gráfica.`));
    }
  }
  if(messages.length && (finite(filters.startMs)||finite(filters.endMs)))messages.push("El intervalo de tiempo solo filtra marcas disponibles; no es posible determinar cuáles de esos resultados sin marca pertenecen al intervalo.");
  if(unknown)messages.push("Hay datos históricos no disponibles o únicamente resultados agregados; no se puede verificar su desglose temporal con estos filtros.");
  if(!messages.length && scoped===0 && filters.lane && selected.length)messages.push("No se registraron resultados de este tipo en las actividades, bloques y condiciones seleccionados.");
  return messages.join(" ");
}
function bar(parent:HTMLElement,title:string,value:unknown,max:number,info:string,color=0){
  const row=el("div","","nxBar"), track=el("div"), fill=el("i");
  fill.style.width=finite(value)&&max>0?Math.min(100,100*value/max)+"%":"0";
  fill.style.background=["#008577","#536cb0","#b86b2d","#8258a2","#718096"][color]!;
  track.append(fill);row.append(el("span",title),track,el("strong",info));parent.append(row);
}
function rounds(a:Activity,blocks:Block[]){
  const museum=a.activityId==="visual-discrimination", all=trials(a);
  const map=new Map<number,Block>();
  blocks.filter(b=>b.scenarioId===a.scenarioId).forEach(b=>map.set(b.blockNumber,b));
  for(const t of all){
    const n=museum&&finite(t.blockIndex)?t.blockIndex+1:t.blockNumber;
    const c=museum?t.blockType:t.condition;
    if(finite(n)&&typeof c==="string"&&!map.has(n))map.set(n,{scenarioId:a.scenarioId,blockNumber:n,condition:c});
  }
  return [...map.values()].sort((x,y)=>x.blockNumber-y.blockNumber).map(b=>{
    const group=all.filter(t=>museum?t.blockIndex===b.blockNumber-1:t.blockNumber===b.blockNumber);
    const c=String((museum?group[0]?.blockType:group[0]?.condition)??b.condition);
    const r=performanceByRound(a.activityId,a.result,b.blockNumber,c);
    const flags=group.map(t=>museum?true:a.activityId==="cpt"?t.isTarget:t.stimulusType==="go"?true:t.stimulusType==="no-go"?false:null);
    const go=flags.every(v=>typeof v==="boolean")?flags.filter(Boolean).length:null;
    const wait=go===null?null:flags.length-go;
    return {b:{...b,attemptId:a.attemptId} as Block,c,r,go,wait,values:[r?.precision,pct(r?.omissions,go),pct(r?.errors,wait),r?.median,r?.cv,b.offTaskOrientationPercentage,b.headMovementMean,b.trunkMovementMean,b.globalMotorActivityMean]};
  });
}
export function blockDifference(value:unknown,base:unknown,starts:number,reference:boolean){
  if(reference)return starts?"Referencia con estímulos":finite(value)?"Referencia":"Sin datos";
  if(!starts)return "Exposición sin confirmar";
  if(!finite(value)||!finite(base))return "Sin comparación";
  const diff=Math.round((value-base)*100)/100;
  return diff===0?"Igual precisión":fmt(Math.abs(diff)," pp")+(diff>0?" más":" menos");
}

function comparison(items:Activity[],blocks:Block[],starts:(b:Row)=>number){
  const panel=el("section","","nxBox"), filters=el("div","","nxTools"), graph=el("div");
  const scenario=picker(filters,"Actividad",items.map(a=>label(a.scenarioId)));
  const metric=picker(filters,"Indicador",["Aciertos","Omisiones / respuestas esperadas","Comisiones / esperas","Mediana de aciertos","Coeficiente de variación (CV)","Desvío de cabeza","Movimiento angular de cabeza · CAM1","Desplazamiento superior · CAM1","Actividad motora · CAM2"]);
  function update(){
    graph.replaceChildren();
    const a=items[scenario.selectedIndex];if(!a){graph.append("Sin actividades completadas.");return;}
    const i=metric.selectedIndex, rows=rounds(a,blocks);
    const base=rows.find(x=>condition(x.c)==="Sin distractores"&&starts(x.b)===0)?.values[i];
    const unit=i===3?" ms":i<6?" %":i===6?" °":" anchos de hombros";
    const max=unit===" %"&&i!==4?100:Math.max(0,...rows.map(x=>x.values[i]).filter(finite));
    graph.append(el("h4",metric.selectedOptions[0]!.text+" · "+label(a.scenarioId)));
    for(const x of rows){
      const v=x.values[i], delta=finite(v)&&finite(base)?v-base:null;
      const d=i===3||i===4?x.r?.timed:i===0?x.r?.total:i===1?x.go:i===2?x.wait:x.b.sampleCount;
      const detail=i===0?blockDifference(v,base,starts(x.b),condition(x.c)==="Sin distractores"):!starts(x.b)&&condition(x.c)!=="Sin distractores"?"Exposición sin confirmar":condition(x.c)==="Sin distractores"?"Referencia":delta===null?"Sin comparación":(delta>0?"+":"")+fmt(delta,unit===" %"?" pp":unit);
      bar(graph,condition(x.c),v,max,fmt(v,unit)+" · "+detail);
      graph.append(el("small","Ronda "+x.b.blockNumber+" · "+fmt(d)+(i<3?" oportunidades":i<5?" aciertos cronometrados": " muestras almacenadas del bloque")+" · "+starts(x.b)+" inicios registrados"));
      if(i===3||i===4)graph.append(el("p",x.r?.observations.text??"Sin tiempos desglosados para esta ronda."),el("small",x.r?.observations.caution??""));
      if(i>=5)graph.append(el("small","Muestras almacenadas del bloque: "+fmt(x.b.sampleCount)+". La disponibilidad depende de la señal; no son detecciones corporales independientes."));
    }
    if(!rows.length||!rows.some(x=>finite(x.values[i])))graph.append(el("p","Sin datos comparables para este indicador."));
  }
  panel.append(filters,graph,el("p","Diferencia frente a la condición sin distractores de la misma actividad. pp = puntos porcentuales. El orden, la dificultad y el número de observaciones pueden variar. Un inicio registrado no demuestra percepción ni causalidad."));
  scenario.onchange=metric.onchange=update;update();return panel;
}

function signal(s:TimelineSample,i:number){
  return [s.upperCamera?.head?.orientationDeviation,s.upperCamera?.head?.movementMagnitude,s.upperCamera?.trunk?.movementMagnitude,s.fullBodyCamera?.globalMotorActivity][i];
}
function body(summary:Summary,blocks:Block[],samples:TimelineSample[]){
  const panel=el("section","","nxBody nxBox"),figure=el("div"),info=el("div"),buttons=el("div","","nxTools");
  const q=summary.upperBodyQuality, angles=summary.posture,h=summary.handCoverage,total=summary.sampleCount;
  const regions=[
    ["Cabeza","CAM1",q?.headMotion,summary.headMovementMean,1,"Movimiento angular medio en grados entre detecciones. La orientación no equivale a mirada."],
    ["Hombros","CAM1",angles?.shoulders?.count,angles?.shoulders?.mean,-1,"Desnivel absoluto medio en grados respecto a la horizontal."],
    ["Tronco",angles?.source??"Origen no disponible",angles?.trunk?.count,angles?.trunk?.mean,-1,"Inclinación absoluta media en grados. La serie de movimiento superior de CAM1 se consulta en Eventos."],
    ["Brazos","CAM2",null,null,-1,"El resumen no separa el movimiento de los brazos."],
    ["Manos","CAM2",finite(h?.single)&&finite(h?.both)?h.single+h.both:null,null,-1,"Al menos una visible. Izquierda "+fmt(h?.left)+" · Derecha "+fmt(h?.right)+". La oclusión y los controles influyen."],
    ["Pelvis","CAM2",null,null,-1,"Sin serie de pelvis individual en el contrato actual."],
    ["Piernas","CAM2",null,null,-1,"Movimiento normalizado medio · Izquierda "+fmt(summary.leftLegMovementMean)+" · Derecha "+fmt(summary.rightLegMovementMean)]
  ] as const;
  const shapes=["M120 35v13","M83 91Q120 72 157 91","M120 109v64","M74 112l-23 77M166 112l23 77","M47 213v8M193 213v8","M97 201h46","M99 230l-10 118M141 230l10 118"];
  figure.innerHTML='<svg viewBox="0 0 240 380" aria-hidden="true">'+shapes.map((d,i)=>'<path d="'+d+'" fill="none" stroke-width="'+[49,22,65,24,23,39,32][i]+'" stroke-linecap="round"/>').join("")+'</svg>';
  const paths=figure.querySelectorAll("path");
  function select(i:number){
    const [name,cam,n,value,index,description]=regions[i]!;
    paths.forEach((p,j)=>p.style.stroke=j===i?"#007f77":finite(regions[j]![2])?"#8bccca":"#ccd6e3");
    Array.from(buttons.children).forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
    info.replaceChildren(el("small",cam),el("h3",name),el("p",description),el("strong","Cobertura · "+fraction(n,total)));
    if(finite(value))info.append(el("h4","Media · "+fmt(value," °")));
    const data=blocks.map(b=>[b.headMovementMean,b.posture?.shoulders?.mean,b.posture?.trunk?.mean,null,null,null,b.leftLegMovementMean][i]);
    if(data.some(finite)){
      info.append(el("h4",i===6?"Por condición · izquierda / derecha":"Por condición prevista"));
      blocks.forEach((b,j)=>info.append(el("p",label(b.scenarioId)+" · "+condition(b.condition)+" · "+fmt(data[j])+(i===6?" / "+fmt(b.rightLegMovementMean)+" anchos de hombros":" °"))));
    } else info.append(el("p","Sin desglose por condición para esta región."));
    if(index>=0){
      info.append(el("p","Desvío de orientación · "+fmt(summary.offTaskOrientationPercentage," %")+" de las orientaciones medidas."));
      info.append(spark(samples,index));
    }
    else info.append(el("small","Sin serie temporal específica en la API."));
  }
  regions.forEach(([name],i)=>{buttons.append(action(name,()=>select(i)));paths[i]!.onclick=()=>select(i);});
  figure.append(el("small","Verde oscuro · selección. Turquesa · cobertura informada. Gris · sin recuento propio."));
  panel.append(buttons,figure,info);select(0);return panel;
}
function spark(samples:TimelineSample[],index:number){
  const box=el("div"),vals=samples.map(s=>signal(s,index)),max=Math.max(0,...vals.filter(finite));
  box.append(el("small","Evolución · selección de muestras en el tiempo"));
  if(!vals.some(finite)){box.append(" · Sin datos");return box;}
  const start=samples[0]!.elapsedMs,span=Math.max(1,samples.at(-1)!.elapsedMs-start);
  box.innerHTML+='<svg viewBox="0 0 450 64" width="100%">'+vals.map((v,j)=>finite(v)?'<circle cx="'+(3+443*(samples[j]!.elapsedMs-start)/span)+'" cy="'+(60-55*v/(max||1))+'" r="1.8" fill="#007f77"/>':"").join("")+'</svg>';
  return box;
}

function tracks(items:Activity[],timeline:TimelineResponse,excluded:Set<unknown>){
  const panel=el("section","","nxBox"),tools=el("div","","nxTools"),plot=el("div"),context=el("p","","nxContext"),availability=el("p","","nxAvailability");
  availability.setAttribute("role","status");
  const lanes=["Estímulo","Correcta","Omisión","Comisión","Selección incorrecta","Distractor","Orientación","Tronco","Actividad motora","Incidencia","Sin clasificación"];
  type Point={ms:number;world:string;round:number|null;c:string;lane:string;note:string;attempt?:string};
  const points:Point[]=[];
  const lookup=new Map<string,Row>();
  const key=(attempt:string,id:unknown)=>JSON.stringify([attempt,id]);
  items.forEach(a=>trials(a).forEach(t=>{if(a.attemptId&&finite(t.globalTrialNumber??t.trialId))lookup.set(key(a.attemptId,t.globalTrialNumber??t.trialId),t);}));
  for(const e of timeline.events){
    if(excluded.has(e.attemptId)||!finite(e.elapsedMs))continue;
    const id=e.details?.globalTrialNumber;
    const t=e.attemptId&&finite(id)?lookup.get(key(e.attemptId,id)):undefined;
    const lane=({TRIAL_STARTED:"Estímulo",TRIAL_ENDED:t?response(t):"Sin clasificación",DISTRACTOR_STARTED:"Distractor",HEAD_TURN:"Orientación",OFF_TASK_ORIENTATION_START:"Orientación",ANALYSIS_ERROR:"Incidencia",CAMERA_DISCONNECTED:"Incidencia",CAMERA_RECONNECTED:"Incidencia",BUFFER_OVERFLOW:"Incidencia"} as Record<string,string>)[e.type];
    if(!lane|| (e.activityState && e.activityState!=="running-block"&&lane!=="Incidencia"))continue;
    const stimulus=t?.stimulus??(t?.stimulusType==="go"?"Responder":t?.stimulusType==="no-go"?"Esperar":t?.difficulty?difficultyLabel(t.difficulty):"Sin estímulo detallado");
    const note=t?"Ensayo "+id+" · "+String(stimulus)+" · "+response(t)+" · "+fmt(t.rtMs??t.reactionTimeMs," ms"):eventName(e.type);
    points.push({ms:e.elapsedMs,world:e.scenarioId??"",round:e.blockNumber,c:String((e as unknown as Row).condition??t?.condition??t?.blockType??""),lane,note,attempt:e.attemptId});
  }
  for(const s of timeline.samples){
    if(s.activityState!=="running-block"||excluded.has(s.attemptId))continue;
    for(const i of [0,2,3]){
      const v=signal(s,i);
      if(finite(v))points.push({ms:s.elapsedMs,world:s.scenarioId??"",round:s.blockNumber,c:String((s as unknown as Row).condition??""),lane:i===0?"Orientación":i===2?"Tronco":"Actividad motora",note:fmt(v,i===0?" °":" anchos de hombros entre detecciones"),attempt:s.attemptId});
    }
  }
  points.sort((a,b)=>a.ms-b.ms);
  const unique=(fn:(p:Point)=>string)=>[...new Set(points.map(fn).filter(Boolean))];
  const ids=[...new Set([...unique(p=>p.world),...items.map(a=>a.scenarioId)])];
  const trialContexts=items.flatMap(a=>trials(a).map(t=>({round:a.activityId==="visual-discrimination"?Number(t.blockIndex)+1:t.blockNumber,c:a.activityId==="visual-discrimination"?t.blockType:t.condition})));
  const rounds=[...new Set([...unique(p=>p.round==null?"":String(p.round)),...trialContexts.filter(t=>finite(t.round)).map(t=>String(t.round))])].sort();
  const rawConditions=[...new Set([...points.map(p=>p.c),...trialContexts.map(t=>typeof t.c==="string"?t.c:"")].filter(Boolean))];
  const conditions=[...new Set(rawConditions.map(condition))];
  const world=picker(tools,"Actividad",["Todas",...ids.map(label)]),round=picker(tools,"Bloque",["Todos",...rounds]),cond=picker(tools,"Condición",["Todas",...conditions]),type=picker(tools,"Pista",["Todas",...lanes]);
  const times=["Desde (s)","Hasta (s)"].map(name=>{
    const wrap=el("label",name,"nxField"),input=el("input");input.type="number";input.min="0";input.step="any";wrap.append(input);tools.append(wrap);return input;
  });
  function refresh(){
    const start=times[0]!.valueAsNumber*1000,end=times[1]!.valueAsNumber*1000;
    const c=cond.selectedIndex?rawConditions.find(c=>condition(c)===conditions[cond.selectedIndex-1]):undefined;
    availability.textContent=eventAvailability(items,timeline.events,{scenarioId:world.selectedIndex?ids[world.selectedIndex-1]:undefined,
      blockNumber:round.selectedIndex?Number(rounds[round.selectedIndex-1]):undefined,condition:c,lane:type.selectedIndex?lanes[type.selectedIndex-1]:undefined,startMs:start,endMs:end});
    availability.hidden=!availability.textContent;
    const rows=points.filter(p=>(!world.selectedIndex||p.world===ids[world.selectedIndex-1])&&(!round.selectedIndex||String(p.round)===rounds[round.selectedIndex-1])&&(!cond.selectedIndex||condition(p.c)===conditions[cond.selectedIndex-1])&&(!type.selectedIndex||p.lane===lanes[type.selectedIndex-1])&&(!finite(start)||p.ms>=start)&&(!finite(end)||p.ms<=end));
    plot.replaceChildren();context.textContent="";
    if(!rows.length){plot.append(availability.textContent?"No hay marcas temporales visibles para esta selección.":points.length?"Ninguna marca disponible coincide con los filtros seleccionados. Amplíe el intervalo o cambie los filtros.":"Esta sesión no contiene eventos temporales disponibles para representar.");return;}
    const lo=rows[0]!.ms,hi=rows.at(-1)!.ms;
    const x=(p:Point)=>100*(p.ms-lo)/Math.max(1,hi-lo);
    const cursor=el("input");cursor.type="range";cursor.setAttribute("aria-label","Recorrer eventos relacionados");cursor.min="0";cursor.max=String(rows.length-1);
    const byTime=new Map<string,Point[]>();
    for(const p of rows){const k=key(p.attempt??"",p.ms);if(!byTime.has(k))byTime.set(k,[]);byTime.get(k)!.push(p);}
    function show(p:Point){
      const peers=p.attempt?byTime.get(key(p.attempt,p.ms))!.filter(v=>v!==p&&v.world===p.world&&v.round===p.round):[];
      context.textContent=[fmt(p.ms," ms"),label(p.world)||"Sin actividad","Ronda "+fmt(p.round),condition(p.c),p.lane,p.note,peers.length?"Mismo instante · "+peers.map(v=>v.lane+" "+v.note).join(" · "):"Sin coincidencia exacta adicional entre los registros visibles."].join(" · ");
      cursor.value=String(rows.indexOf(p));plot.style.setProperty("--at",x(p)+"%");
    }
    plot.append(el("small",fmt(lo/1000," s")+" — "+fmt(hi/1000," s")+" · "+rows.length+" registros"));
    for(const lane of lanes){
      const list=rows.filter(p=>p.lane===lane);
      if(!list.length)continue;
      const line=el("div","","nxLane"),strip=el("button");strip.type="button";strip.setAttribute("aria-label","Seleccionar en "+lane);
      strip.innerHTML='<svg viewBox="0 0 1000 24" preserveAspectRatio="none"><path d="'+list.map(p=>"M"+(x(p)*10).toFixed(2)+" 4v16").join("")+'" stroke="currentColor" stroke-width="2"/></svg>';
      strip.onclick=e=>{const rect=strip.getBoundingClientRect(),target=100*(e.clientX-rect.left)/rect.width;show(e.detail?list.reduce((a,b)=>Math.abs(x(a)-target)<Math.abs(x(b)-target)?a:b):list[0]!);};
      line.append(el("span",lane+" ("+list.length+")"),strip);plot.append(line);
    }
    cursor.oninput=()=>show(rows[Number(cursor.value)]!);plot.append(cursor);show(rows[0]!);
  }
  tools.onchange=refresh;tools.oninput=event=>{if(event.target instanceof HTMLInputElement)refresh();};panel.append(tools,availability,plot,context,el("small","Seleccione una marca o recorra los registros con las flechas. El resultado se sitúa al cierre del ensayo vinculado, no en el instante de pulsación. Las pistas corporales usan la serie reducida. Se excluyen los intentos marcados como interrumpidos."));refresh();return panel;
}

export function organize(root:HTMLElement,session:SessionDetail,timeline:TimelineResponse,summary:Summary,interruptions:Row[]){
  const excluded=new Set(interruptions.map(r=>r.attemptId).filter(Boolean));
  const items=(session.activityResults??[]).filter(a=>!excluded.has(a.attemptId)&&a.result);
  const blocks=Array.isArray(summary.byBlock)?summary.byBlock:[];
  const starts=distractorStarts(timeline.events,interruptions,!!session.summary?.evaluationOnly);
  const nav=el("nav","","nxTabs");nav.setAttribute("aria-label","Secciones del informe");
  const titles=["Resumen general","Desempeño cognitivo","Distractores","Actividad corporal","Eventos relacionados","Datos técnicos"];
  const questions=["¿Qué ocurrió durante la evaluación?","¿Cómo respondió el participante?","¿Qué diferencias se observaron entre condiciones?","¿Qué movimientos se registraron?","¿Qué acontecimientos coincidieron en el tiempo?","¿Cómo se obtuvieron las mediciones?"];
  const pages=titles.map((name,i)=>{
    const section=el("section","","nxPage");section.id="nxPage"+i;
    const h=el("h3",questions[i],"nxTitle");h.tabIndex=-1;section.append(h);
    const button=action(name,()=>open(i));button.setAttribute("aria-controls",section.id);nav.append(button);
    return section;
  });
  const [home,cog,dist,motor,events,tech]=pages as [HTMLElement,HTMLElement,HTMLElement,HTMLElement,HTMLElement,HTMLElement];
  function open(i:number){
    pages.forEach((page,j)=>{page.hidden=i!==j;nav.children[j]!.setAttribute("aria-pressed",String(i===j));});
  }
  function jump(i:number){open(i);pages[i]!.querySelector("h3")!.focus();}
  nav.onkeydown=e=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
    e.preventDefault();
    const idx=pages.findIndex(p=>!p.hidden);
    const next=e.key==="Home"?0:e.key==="End"?5:(idx+(e.key==="ArrowLeft"?5:1))%6;
    open(next);(nav.children[next] as HTMLElement).focus();
  };
  const header=root.querySelector(".resultsHeader")!;
  const move=(selector:string,target:HTMLElement)=>root.querySelectorAll(selector).forEach(n=>target.append(n));
  move(".readingNote:not(.activityResultCard *)",home);
  const cards=el("div","","nxCards"),insights=el("section","","nxBox"),tools=el("div","","nxTools");
  home.append(cards,insights);cog.append(tools);
  const chooser=picker(tools,"Actividad evaluada",items.map(a=>label(a.scenarioId)));
  const focus=el("p","","nxFocus");focus.hidden=true;cog.prepend(focus);
  const performance=root.querySelector(".activityResults")!.closest(".resultsBand")!;
  cog.append(performance);
  const activityCards=Array.from(performance.querySelectorAll<HTMLElement>(".activityResultCard"));
  const breakdown=el("div","","nxBreak");cog.append(breakdown);
  function pick(){
    const current=items[chooser.selectedIndex];
    activityCards.forEach(c=>c.hidden=c.dataset.scenario!==current?.scenarioId);
    Array.from(breakdown.children).forEach((c,i)=>(c as HTMLElement).hidden=i!==chooser.selectedIndex);
  }
  chooser.onchange=()=>{focus.hidden=true;delete cog.dataset.dimension;pick();};
  function exploreDimension(dimension:"attention"|"inhibition",activity:string){
    const index=items.findIndex(a=>a.activityId===activity);
    chooser.selectedIndex=index>=0?index:items.length?0:-1;
    pick();cog.dataset.dimension=dimension;focus.hidden=false;
    focus.textContent=(dimension==="attention"?"Atención: revise omisiones, tiempos de reacción, coeficiente de variación y evolución por rondas.":"Control inhibitorio: revise comisiones, inhibiciones correctas y oportunidades de esperar entre condiciones.")+
      (index<0?" La actividad preferida no está disponible; se muestra otra actividad con resultados, si existe.":"");
    const current=activityCards.find(c=>c.dataset.scenario===items[chooser.selectedIndex]?.scenarioId);
    current?.querySelector("button")?.setAttribute("aria-expanded","true");jump(1);
  }
  for(const [id,name] of worlds){
    const i=items.findIndex(a=>a.scenarioId===id),a=items[i];
    const card=action("",()=>{chooser.selectedIndex=i;pick();jump(1);});
    card.className="nxCard";card.append(el("small",name),el("span",id==="classroom"?"Go / No-Go":id==="space-station"?"CPT":"Discriminación visual"));
    if(!a){
      card.disabled=true;card.append(el("strong",interruptions.some(r=>r.scenarioId===id)?"Interrumpida":session.status==="finished"?"Sin resultado":"Pendiente"));
    }else{
      const m=Object.fromEntries(cognitiveIndicators(a.activityId,a.result));
      const obs=observationSummary(a.activityId,a.result);
      const meter=el("meter");meter.min=0;meter.max=100;meter.setAttribute("aria-label","Aciertos sobre ensayos");
      card.append(el("strong",fmt(m["Precisión"]," %")));
      if(finite(m["Precisión"])){meter.value=m["Precisión"];card.append(meter);}
      card.append(el("span",fmt(m["Respuestas correctas"])+" de "+fmt(m.Ensayos)+" aciertos"),el("span","Mediana · "+fmt(m["Mediana de aciertos (ms)"]," ms")),el("span","Omisiones · "+fmt(m.Omisiones)),el("span",id==="interactive-museum"?"Selecciones erróneas · "+fmt(m["Errores de selección"]):id==="classroom"?"Comisiones · "+fmt(m["Errores de comisión"]):"Variabilidad · "+fmt(m["Coeficiente de variación de aciertos"]," %")),el("b","Ver actividad →"));
      card.querySelector("b")!.before(el("small","Tiempos: "+fmt(obs.timed)+" aciertos cronometrados de "+fmt(obs.opportunities)+" oportunidades de responder."));
    }
    cards.append(card);
  }
  cards.after(el("small","Los porcentajes indican aciertos en cada tarea. No miden un porcentaje de atención ni permiten ordenar tareas de distinta dificultad."));
  items.forEach(a=>{
    const box=el("section","","nxBox"),m=Object.fromEntries(cognitiveIndicators(a.activityId,a.result)),museum=a.activityId==="visual-discrimination";
    const obs=observationSummary(a.activityId,a.result);
    box.append(el("h4","Respuestas · "+label(a.scenarioId)));
    const values=[m["Respuestas correctas"],m.Omisiones,m[museum?"Errores de selección":"Errores de comisión"]];
    const total=m.Ensayos;
    values.forEach((n,i)=>bar(box,["Aciertos","Omisiones",museum?"Selecciones incorrectas":"Comisiones"][i]!,n,finite(total)?total:0,fmt(n)+" / "+fmt(total),i));
    box.append(el("p","Omisiones por oportunidad · "+fraction(m.Omisiones,museum?total:m["Ensayos de respuesta"])+(museum?"":" · Comisiones por espera · "+fraction(m["Errores de comisión"],m["Ensayos de espera"]))));
    box.append(el("small","Media de aciertos · "+fmt(m["Tiempo medio de aciertos (ms)"]," ms")+" · Desviación estándar · "+fmt(m["Desviación estándar de aciertos (ms)"]," ms")));
    box.append(el("p",obs.text,"statSupport"));if(obs.caution)box.append(el("p",obs.caution,"statCaution"));
    for(const x of rounds(a,blocks))if(x.r)bar(box,"Ronda "+x.b.blockNumber,x.r.precision,100,fraction(x.r.hits,x.r.total));
    const ts=trials(a);
    const timed=ts.filter(t=>t.isCorrect===true||t.hit===true||t.correct===true&&t.stimulusType==="go").map(t=>t.rtMs??t.reactionTimeMs).filter(finite).filter(v=>v>=0);
    if(timed.length){
      const low=Math.min(...timed),high=Math.max(...timed);
      const bins=high===low?1:Math.min(6,Math.ceil(Math.sqrt(timed.length)));
      const width=(high-low)/bins;
      const histogram=el("details");
      histogram.append(el("summary","Distribución de tiempos de aciertos · "+timed.length+" respuestas"));
      histogram.append(el("p",obs.text));if(obs.caution)histogram.append(el("small",obs.caution));
      for(let j=0;j<bins;j++){
        const count=timed.filter(v=>v>=low+j*width&&(j===bins-1||v<low+(j+1)*width)).length;
        bar(histogram,fmt(low+j*width)+" – "+fmt(low+(j+1)*width," ms"),count,timed.length,fmt(count));
      }
      histogram.append(el("small","Cada intervalo incluye el límite inferior. Solo el último incluye también el límite superior."));
      box.append(histogram);
    }
    for(const level of new Set(ts.map(t=>t.difficulty).filter(v=>typeof v==="string"))){
      const g=ts.filter(t=>t.difficulty===level&&typeof t.isCorrect==="boolean");
      if(g.length)bar(box,"Dificultad · "+difficultyLabel(level),pct(g.filter(t=>t.isCorrect).length,g.length),100,fraction(g.filter(t=>t.isCorrect).length,g.length));
    }
    breakdown.append(box);
  });
  pick();
  const report=el("section","","nxReport");
  const intro=el("p",session.status==="finished"?"Sesión finalizada · Solo actividades con resultado disponible":"Informe provisional · Evaluación en curso","nxStatus");
  report.append(intro);
  function dimension(title:string,help:string,page:number,run=()=>jump(page)){
    const box=el("article","","nxDimension");
    box.append(el("h4",title),el("p",help),action("Explorar detalle",run));
    report.append(box);
    return box;
  }
  const attention=dimension("01 · Atención","Omisiones sobre oportunidades de responder. El tiempo típico es la mediana de respuestas correctas cronometradas.",1,()=>exploreDimension("attention","cpt"));
  const inhibition=dimension("02 · Control inhibitorio","Comisiones sobre ensayos que exigían esperar. Los errores de selección del Museo se describen aparte.",1,()=>exploreDimension("inhibition","go-no-go"));
  const motion=dimension("03 · Actividad motora","El desvío de cabeza se compara con la calibración. La visibilidad limita la interpretación del movimiento.",3);
  const exposure=dimension("04 · Respuesta ante distractores","Precisión por bloque frente a solo tarea en la misma actividad. Una diferencia puede reflejar también el orden o la fatiga.",2);
  function line(box:HTMLElement,name:string,text:string){
    const row=el("div");
    row.append(el("strong",name),el("span",text));
    box.append(row);
  }
  line(motion,"CAM1 · Cabeza",fmt(summary.offTaskOrientationPercentage," %")+" de registros con desvío. No equivale a tiempo de desatención.");
  line(motion,"CAM2 · Cobertura corporal",fraction(summary.dataQuality?.bodyMeasuredSamples,summary.sampleCount));
  const hands=summary.handCoverage;
  line(motion,"CAM2 · Muestras con cada mano visible","Izquierda "+fraction(hands?.left,summary.sampleCount)+" · Derecha "+fraction(hands?.right,summary.sampleCount)+". Una mano oculta no indica quietud.");
  const eyes=recordedBlinks(timeline.events,interruptions);
  line(motion,"CAM1 · Cierres oculares",eyes.total?fmt(eyes.total)+" eventos registrados · "+fmt(eyes.bilateral)+" bilaterales.":"Sin cierres válidos registrados. No se puede confirmar la frecuencia de parpadeo.");
  line(motion,"Inclinación corporal · "+(summary.posture?.source??"origen sin identificar"),fmt(summary.posture?.trunk?.mean,"°")+" · "+fmt(summary.posture?.trunk?.count)+" mediciones válidas");
  const order=Array.from(worlds.keys());
  for(const a of [...items].sort((a,b)=>order.indexOf(a.scenarioId)-order.indexOf(b.scenarioId))){
    const m=Object.fromEntries(cognitiveIndicators(a.activityId,a.result));
    const obs=observationSummary(a.activityId,a.result);
    const museum=a.activityId==="visual-discrimination";
    const name=label(a.scenarioId);
    line(attention,name,fraction(m.Omisiones,museum?m.Ensayos:m["Ensayos de respuesta"])+" sin respuesta · Mediana "+fmt(m["Mediana de aciertos (ms)"]," ms")+" · DE "+fmt(m["Desviación estándar de aciertos (ms)"]," ms"));
    line(attention,"Observaciones de tiempos",fmt(obs.timed)+" aciertos cronometrados de "+fmt(obs.opportunities)+" oportunidades. Media, mediana, desviación estándar y coeficiente de variación (CV) usan estos aciertos. "+obs.caution);
    line(inhibition,name,museum?fraction(m["Errores de selección"],m.Ensayos)+" de selección incorrecta":fraction(m["Errores de comisión"],m["Ensayos de espera"])+" con pulsación indebida");
    const rows=rounds(a,blocks);
    const base=rows.find(x=>condition(x.c)==="Sin distractores"&&starts(x.b)===0)?.r;
    const group=el("section","","nxRoundGroup");
    group.append(el("strong",name));
    if(a.activityId==="cpt")group.append(el("small",a.result.protocolVersion==="cpt-balanced-v2"?"CPT equilibrado · 8 objetivos previstos por bloque de 32":"CPT anterior o sin versión · Revisar oportunidades por bloque"));
    if(!rows.length)group.append(el("p","Sin desglose por bloques."));
    for(const x of rows){
      const n=starts(x.b);
      const delta=blockDifference(x.r?.precision,base?.precision,n,condition(x.c)==="Sin distractores");
      const row=el("div","","nxRound");
      const metric=el("meter");
      metric.min=0;metric.max=100;metric.value=x.r?.precision??0;
      metric.setAttribute("aria-label","Precisión "+name+" "+condition(x.c));
      row.append(el("span",x.b.blockNumber+" · "+condition(x.c)),x.r?metric:el("span","—"),el("span",fraction(x.r?.hits,x.r?.total)),el("small",n+" inicios · "+delta));
      row.append(el("small","Tiempos: "+fmt(x.r?.timed)+" aciertos de "+fmt(x.go)+" oportunidades de responder. "+(x.r?.observations.caution??"")));
      group.append(row);
    }
    exposure.append(group);
  }
  if(!items.length)for(const box of [attention,inhibition,exposure])box.append(el("p","Aún no hay actividades con resultado."));
  line(exposure,"Orientación durante estímulos",fmt(summary.distractorResponseCount)+" eventos · Latencia media "+fmt(summary.meanDistractorOrientationLatencyMs," ms")+". La coincidencia temporal no demuestra causalidad.");
  report.append(el("p","DE indica dispersión de los tiempos de acierto. pp significa puntos porcentuales. El guion indica información no disponible. Informe descriptivo y confidencial. Sin baremos clínicos ni valor diagnóstico. Requiere revisión profesional.","nxStatus"));
  home.insertBefore(report,insights);
  insights.hidden=!root.querySelector(".aiReview");
  move(".aiReview",insights);
  dist.append(comparison(items,blocks,starts));
  motor.append(body(summary,blocks,timeline.samples.filter(s=>s.activityState==="running-block"&&!excluded.has(s.attemptId))));
  events.append(tracks(items,timeline,excluded));
  events.append(root.querySelector(".timelineChart")!.closest(".resultsBand")!);
  const exports=el("div","","nxTools");
  move("[data-export]",exports);tech.append(exports);
  move(".exportScope",exports);
  const search=el("input");search.type="search";search.placeholder="Buscar eventos o actividades";search.setAttribute("aria-label",search.placeholder);
  const list=el("div"),prev=action("Anterior",()=>{page--;render();}),next=action("Siguiente",()=>{page++;render();});
  let page=0;
  function render(){
    const q=search.value.toLowerCase();
    const rows=timeline.events.filter(e=>[eventName(e.type),e.type,label(e.scenarioId??"")].join(" ").toLowerCase().includes(q));
    list.replaceChildren(el("strong",rows.length+" eventos · Página "+(page+1)));
    rows.slice(page*20,page*20+20).forEach(e=>list.append(el("p",fmt(e.elapsedMs," ms")+" · "+label(e.scenarioId??"")+" · "+eventName(e.type))));
    prev.disabled=page===0;next.disabled=page*20+20>=rows.length;
  }
  search.oninput=()=>{page=0;render();};render();
  const log=el("details","","nxBox");log.append(el("summary","Explorar eventos por página"),search,list,prev,next);
  tech.append(log,el("p","La serie recibida no incluye los ángulos individuales de giro horizontal, inclinación vertical y lateral de la cabeza, ni coordenadas o velocidades por punto corporal. Las ausencias se muestran con —. Se conservan los recuentos y las tablas originales."));
  const original=Array.from(root.children).filter(n=>n!==header&&!n.matches("dialog.resultsLibrary"));
  original.forEach(n=>tech.append(n));
  const guide=tech.querySelector(".studyDimensions:not(.handReadings)");
  if(guide){
    const help=el("details","","nxBox");
    help.append(el("summary","Cómo interpretar los indicadores"),guide);
    home.append(help);
  }
  root.append(nav,...pages);
  root.classList.add("nxDashboard");open(0);
  root.querySelector<HTMLButtonElement>("[data-print]")!.onclick=()=>window.print();
}
