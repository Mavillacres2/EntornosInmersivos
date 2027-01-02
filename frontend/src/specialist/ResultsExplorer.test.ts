import {expect,it} from "vitest";
import {blockDifference,eventAvailability} from "./ResultsExplorer";
import {distractorStarts} from "./ResultIndicators";

it("distingue cero, falta de referencia y exposición sin confirmar",()=>{
  expect(blockDifference(0,80,1,false)).toBe("80 pp menos");
  expect(blockDifference(80,80,1,false)).toBe("Igual precisión");
  expect(blockDifference(90,80,1,false)).toBe("10 pp más");
  expect(blockDifference(90,undefined,1,false)).toBe("Sin comparación");
  expect(blockDifference(90,80,0,false)).toBe("Exposición sin confirmar");
  expect(blockDifference(90,80,1,true)).toBe("Referencia con estímulos");
});

it("separa inicios de dos intentos en la misma ronda",()=>{
  const block={scenarioId:"classroom",blockNumber:1};
  const count=distractorStarts([{...block,type:"DISTRACTOR_STARTED",elapsedMs:100,attemptId:"a"}],[],true);
  expect(count({...block,attemptId:"b"})).toBe(0);
});

it("cuenta errores históricos por actividad, bloque y condición sin inventar tiempos",()=>{
  const item={scenarioId:"space-station",activityId:"cpt",attemptId:"a",completedAt:"",result:{trials:[
    {globalTrialNumber:1,blockNumber:1,condition:"baseline",omission:true},
    {globalTrialNumber:2,blockNumber:2,condition:"visual",omission:true},
    {globalTrialNumber:3,blockNumber:2,condition:"visual",omission:true}
  ]}};
  expect(eventAvailability([item],[],{lane:"Omisión"})).toContain("3 omisiones");
  const filtered=eventAvailability([item],[],{lane:"Omisión",blockNumber:2,condition:"visual",startMs:500});
  expect(filtered).toContain("2 omisiones");expect(filtered).toContain("no es posible determinar");
  expect(eventAvailability([item],[],{lane:"Omisión",condition:"none"})).toContain("1 omisión");
  expect(eventAvailability([item],[],{lane:"Comisión"})).toContain("No se registraron");
  const end={scenarioId:item.scenarioId,blockNumber:2,elapsedMs:800,type:"TRIAL_ENDED",attemptId:"a",activityState:"running-block",details:{globalTrialNumber:2}};
  expect(eventAvailability([item],[end],{lane:"Omisión",blockNumber:2})).toContain("1 resultado carece de información temporal");
  expect(eventAvailability([item],[end,{...end,details:{globalTrialNumber:3}}],{lane:"Omisión",blockNumber:2})).toBe("");
  expect(eventAvailability([item],[{...end,attemptId:"otro"}],{lane:"Omisión",blockNumber:2})).toContain("Esta sesión no dispone");
});

it("distingue resultados agregados sin desglose y filtros sin resultados",()=>{
  const item={scenarioId:"classroom",activityId:"go-no-go",completedAt:"",result:{omissions:5,totalTrials:20}};
  expect(eventAvailability([item],[],{lane:"Omisión"})).toContain("5 omisiones");
  expect(eventAvailability([item],[],{lane:"Omisión",blockNumber:2})).toContain("únicamente resultados agregados");
  expect(eventAvailability([item],[],{lane:"Distractor"})).toBe("");
  expect(eventAvailability([item],[],{lane:"Omisión",scenarioId:"space-station"})).toBe("");
});
