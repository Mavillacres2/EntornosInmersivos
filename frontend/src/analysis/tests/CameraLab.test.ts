import { expect, it, vi } from "vitest";
import { CameraLab } from "../ui/CameraLab";
import type { AnalysisDebugLandmarks } from "../tracking/BehaviorTrackingManager";
import { AudioManager } from "../../audio/AudioManager";

it("cuenta detecciones nuevas por mano, cierres y retornos sin duplicar caché",()=>{
  const lab=new CameraLab();
  for (const [index,yaw] of [0,40,0].entries()) {
    lab.observe({fresh:{face:true,shoulders:false,hands:index!==1,body:false,blinks:index===1?1:0},
      headOrientation:{yaw},hands:index===0?[{side:"right"}]:[{side:"left"},{side:"right"}]} as unknown as AnalysisDebugLandmarks);
  }
  expect(lab.blinks).toBe(1);
  expect(lab.turns).toBe(1);
  expect(lab.counts.get("Mano izquierda")).toEqual({visible:1,total:2});
  expect(lab.counts.get("Mano derecha")).toEqual({visible:2,total:2});
  expect(lab.counts.get("Ambas manos")).toEqual({visible:1,total:2});
});

it("mantiene el ambiente fuera de las rondas puntuables",()=>{
  const audio=new AudioManager();
  const start=vi.spyOn(audio,"startAmbientAudio").mockImplementation(()=>{});
  const stop=vi.spyOn(audio,"stopAmbientAudio").mockImplementation(()=>{});
  for(const state of ["practice","practice-feedback","countdown","running-block","resting","running-block","finished"]) audio.setActivityAmbience(state);
  expect(start).toHaveBeenCalledTimes(3);
  expect(stop).toHaveBeenCalledTimes(3);
});
