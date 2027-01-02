import { expect, it } from "vitest";
import { trialLinkage, recordedBlinks, performanceByRound, cognitiveIndicators, distractorStarts, observationSummary, difficultyLabel } from "./ResultIndicators";

it("explica los tiempos sobre aciertos válidos y conserva oportunidades sin respuesta",()=>{
  const trials=[400,500,600,null].map(reactionTimeMs=>({isTarget:true,hit:reactionTimeMs!==null,correctRejection:false,reactionTimeMs}));
  const info=observationSummary("cpt",{trials});
  expect(info).toMatchObject({total:4,opportunities:4,waiting:0,timed:3});
  expect(info.text).toContain("3 respuestas correctas cronometradas de 4 objetivos");
  expect(info.caution).toContain("Pocas observaciones");
  expect(observationSummary("cpt",{hits:4,averageReactionTimeMs:500}).timed).toBeNull();
  expect(observationSummary("cpt",{trials:[]}).text).not.toContain("NaN");
});

it("no presenta porcentajes imposibles y traduce la dificultad sin cambiar identificadores",()=>{
  expect(Object.fromEntries(cognitiveIndicators("cpt",{hits:4,correctRejections:0,totalTrials:3}))["Precisión"]).toBeNull();
  expect(difficultyLabel("easy")).toBe("Fácil");
  expect(difficultyLabel("medium")).toBe("Intermedio");
  expect(difficultyLabel("hard")).toBe("Difícil");
});

it("incluye los rechazos del CPT sin asignarles tiempo", () => {
  const values = Object.fromEntries(cognitiveIndicators("cpt", {
    hits: 31, correctRejections: 105, totalTrials: 142, omissions: 4, commissionErrors: 2,
    trials: [{hit:true, reactionTimeMs: 500}, {correctRejection:true, reactionTimeMs: null}]
  }));
  expect(values["Respuestas correctas"]).toBe(136);
  expect(values["Precisión"]).toBeCloseTo(95.77);
  expect(values["Tiempo medio de aciertos (ms)"]).toBe(500);
});

it("separa comisiones y tiempos de aciertos Go de las inhibiciones", () => {
  const values = Object.fromEntries(cognitiveIndicators("go-no-go", {
    totalCorrectResponses: 3, totalTrials: 4, averageReactionTimeMs: 300,
    trials: [{correct:true, stimulusType:"go", reactionTimeMs:300},
      {correct:true, stimulusType:"go", reactionTimeMs:500},
      {correct:false, reactionTimeMs:100}, {correct:true, reactionTimeMs:null}]
  }));
  expect(values["Tiempo medio de aciertos (ms)"]).toBe(400);
  expect(values["Media de todas las respuestas (ms)"]).toBe(300);
  expect(values["Desviación estándar de aciertos (ms)"]).toBe(100);
  expect(values["Mediana de aciertos (ms)"]).toBe(400);
});

it("presenta errores de selección, precisión y aciertos cronometrados del museo", () => {
  const values = Object.fromEntries(cognitiveIndicators("visual-discrimination", {
    global: { totalTrials:48, hits:19, errors:29, netScore:-10 },
    byCondition:[{condition:"visual",hits:3,totalTrials:12}],
    trials:[{isCorrect:true,rtMs:200},{isCorrect:false,rtMs:100}]
  }));
  expect(values["Precisión"]).toBeCloseTo(39.58);
  expect(values["Errores de selección"]).toBe(29);
  expect(values["Precisión · Visual"]).toBe(25);
  expect(values["Aciertos cronometrados"]).toBe(1);
});

it("distingue la programación histórica y la actual de los inicios del museo", () => {
  const indicators = Object.fromEntries(cognitiveIndicators("visual-discrimination", { trials: [
    { distractorActive:true, distractorId:null, distractorOnsetOffsetMs:null },
    { distractorPlanned:true, distractorActive:false },
    { distractorPlanned:true, distractorActive:true, distractorId:"softRobotPass",
      distractorOnsetOffsetMs:321, blockType:"combined", distractorType:"visual" },
    { distractorActive:false }
  ] }));
  expect(indicators["Distractores programados"]).toBe(3);
  expect(indicators["Inicios registrados"]).toBe(1);
  expect(indicators["Programados sin inicio"]).toBe(2);
  expect(indicators["Combinados solo visuales"]).toBe(1);
});

it("distingue un cero de una medición ausente", () => {
  const values = Object.fromEntries(cognitiveIndicators("cpt", {hits:0, totalTrials:0, averageReactionTimeMs:0}));
  expect(values["Precisión"]).toBeNull();
  expect(values["Respuestas correctas"]).toBeNull();
  expect(values["Tiempo medio de aciertos (ms)"]).toBeNull();
  expect(values["Aciertos en objetivos"]).toBe(0);
});

it("excluye práctica, intentos interrumpidos y respuestas del conteo de inicios", () => {
  const block = {scenarioId:"classroom",blockNumber:2};
  const event = {...block,elapsedMs:5,type:"DISTRACTOR_STARTED",activityState:"running-block"};
  const count = distractorStarts([event,{...event,attemptId:"old"},{...event,activityState:"practice"},
    {...event,type:"DISTRACTOR_ORIENTATION_RESPONSE"}], [{attemptId:"old"}],true);
  expect(count(block)).toBe(1);
  expect(count({...block,blockNumber:3})).toBe(0);
});


it("separa la exposición, conserva las demoras y no inventa aciertos", () => {
  const trials = [100,100,100,100,100,100,100,900].map((rtMs,i) => ({
    isCorrect:true,rtMs,distractorPlanned:i<3,distractorId:i<2?"cue":null,distractorOnsetOffsetMs:i<2?50:null
  }));
  const v = Object.fromEntries(cognitiveIndicators("visual-discrimination",{trials}));
  expect(v["Con inicio · aciertos"]).toBe(2);
  expect(v["Sin inicio · ensayos"]).toBe(6);
  expect(v["Aciertos prolongados"]).toBe(1);
  expect(v["Tiempo medio de aciertos (ms)"]).toBe(200);
  const short = Object.fromEntries(cognitiveIndicators("visual-discrimination",{trials:trials.slice(0,2)}));
  expect(short["Sin inicio · precisión"]).toBeNull();
  expect(short["Aciertos prolongados"]).toBeUndefined();
});

it("separa el inicio audiovisual de la ronda combinada y excluye otras rondas",()=>{
  const trials = [true,false,false].map((isCorrect,i)=>({
    blockType:"combined",isCorrect,distractorPlanned:true,distractorActive:i<2,
    distractorType:i<2?"combined":"none",distractorId:i<2?"robot":null,distractorOnsetOffsetMs:i<2?130:null
  }));
  const values=Object.fromEntries(cognitiveIndicators("visual-discrimination",{
    trials:[...trials,{...trials[0],blockType:"visual",distractorType:"visual"}]
  }));
  expect(values["Combinada · con inicio audiovisual"]).toBe(2);
  expect(values["Combinada · aciertos con inicio audiovisual"]).toBe(1);
  expect(values["Combinada · sin inicio"]).toBe(1);
  expect(values["Combinada · aciertos sin inicio"]).toBe(0);
});

it("calcula CV poblacional solo con tiempos válidos de aciertos y separa las rondas", () => {
  const result = {trials:[300,500,100].map((reactionTimeMs,i)=>({
    blockNumber: i === 2 ? 2 : 1, condition:"visual", correct:true, stimulusType:"go",
    commissionError:false, omission:false, reactionTimeMs
  }))};
  expect(performanceByRound("go-no-go",result,1,"visual")).toMatchObject({cv:25,median:400,hits:2,total:2});
  expect(performanceByRound("go-no-go",result,2,"visual")?.cv).toBeNull();
  expect(performanceByRound("go-no-go",result,1,"combined")).toBeNull();
});

it("distingue selección, omisión y espera sin inventar tiempos", () => {
  const museum = {trials:[true,false].map(isOmission=>({blockIndex:0,blockType:"none",isCorrect:false,isOmission}))};
  expect(performanceByRound("visual-discrimination",museum,1,"none")).toMatchObject({errors:1,omissions:1,cv:null});
  const cpt = {trials:[{blockNumber:2,condition:"visual",hit:false,correctRejection:true,reactionTimeMs:300}]};
  expect(performanceByRound("cpt",cpt,2,"visual")).toMatchObject({hits:1,median:null,cv:null,errors:null});
});

it("excluye cierres de práctica e intentos interrumpidos y cuenta un bilateral una sola vez", () => {
  const e = {type:"BLINK",scenarioId:"classroom",blockNumber:1,activityState:"running-block",elapsedMs:100,details:{eye:"both",durationMs:150}};
  expect(recordedBlinks([e,{...e,activityState:"practice"},{...e,attemptId:"x"},{...e,details:{eye:"left"}}],[{attemptId:"x"}]))
    .toEqual({total:2,bilateral:1,timed:1,mean:150});
});

it("vincula por intento sin completar faltantes con muestras de otro intento", () => {
  const key = {activityId:"cpt",scenarioId:"space-station",attemptId:"a"};
  const item = {...key,completedAt:"",result:{trials:[1,2,3].map(globalTrialNumber=>({globalTrialNumber}))}};
  const groups = [{...key,linked:[1,3],withHead:[1]},{...key,attemptId:"b",linked:[2],withHead:[2]}];
  expect(trialLinkage(item,groups,[])).toEqual({total:3,linked:2,withHead:1,missing:[2]});
  expect(trialLinkage(item,groups,[{attemptId:"a"}])).toBeNull();
  expect(trialLinkage(item,[],[])).toBeNull();
});
