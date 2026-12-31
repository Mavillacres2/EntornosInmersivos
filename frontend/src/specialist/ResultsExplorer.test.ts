import {expect,it} from "vitest";
import {blockDifference} from "./ResultsExplorer";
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
