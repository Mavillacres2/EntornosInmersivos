import { expect,it } from "vitest";
import { researchRows } from "./ResearchView";

it("separa sincronización, muestreo y detección facial en un ensayo corto",()=>{
  const session = {participantCode:"test",sessionId:"s",startedAt:"",finishedAt:null,status:"active" as const,
    scenariosCompleted:[],sampleCount:null,summary:null,activityResults:[{scenarioId:"classroom",activityId:"go-no-go",
    completedAt:"",attemptId:"a",result:{totalTrials:1,trials:[{globalTrialNumber:1}]}}]};
  const events = ["TRIAL_STARTED","TRIAL_ENDED"].map((type,i)=>({type,elapsedMs:i*5.9,scenarioId:"classroom",blockNumber:1,
    activityState:"running-block",attemptId:"a",details:{globalTrialNumber:1}}));
  const row = researchRows(session,{samples:[],events})[0]!;
  expect(row.slice(10,12)).toEqual([1,0]);
  expect(researchRows(session,{samples:[],events:[]})[0]!.slice(10,12)).toEqual([null,null]);
  events.push({...events[0]!,type:"TRIAL_FACE_OBSERVED",attemptId:"b"});
  expect(researchRows(session,{samples:[],events})[0]![11]).toBe(0);
});
