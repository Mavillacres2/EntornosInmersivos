import type { AnalysisDebugLandmarks } from "../tracking/BehaviorTrackingManager";
import { isUsableLandmark } from "../features/FeatureMath";
import { ANALYSIS_CONFIG } from "../config/AnalysisConfig";

const regions = ["Rostro", "Ojos", "Hombros", "Caderas", "Rodillas", "Pies", "Mano izquierda", "Mano derecha", "Ambas manos"] as const;
type Region = typeof regions[number];

export class CameraLab {
  counts = new Map<Region, {visible:number; total:number}>();
  blinks = 0;
  turns = 0;
  private center?:number;
  private away = false;

  private count(region:Region, visible:boolean) {
    const value = this.counts.get(region) ?? {visible:0,total:0};
    value.total++;
    if (visible) value.visible++;
    this.counts.set(region,value);
  }

  observe(frame:AnalysisDebugLandmarks) {
    const visible = (pose:AnalysisDebugLandmarks["upperPose"], indices:number[]) =>
      indices.every(i=>isUsableLandmark(pose?.[i],ANALYSIS_CONFIG.mediaPipe.minimumVisibility));
    if (frame.fresh?.face) {
      this.count("Rostro",!!frame.upperFace?.length);
      this.count("Ojos",!!frame.eyesDetected);
      this.blinks += frame.fresh.blinks;
      const yaw = frame.headOrientation?.yaw;
      if (yaw == null) this.away = false;
      else {
        this.center ??= yaw;
        const angle = Math.abs(((yaw-this.center+540)%360)-180);
        if (angle >= ANALYSIS_CONFIG.experimentalThresholds.headTurnDegrees) this.away=true;
        if (this.away && angle < 10) { this.turns++; this.away=false; }
      }
    }
    if (frame.fresh?.shoulders) this.count("Hombros",visible(frame.upperPose,[11,12]));
    if (frame.fresh?.body) {
      this.count("Caderas",visible(frame.fullBodyPose,[23,24]));
      this.count("Rodillas",visible(frame.fullBodyPose,[25,26]));
      this.count("Pies",visible(frame.fullBodyPose,[27,28,31,32]));
    }
    if (frame.fresh?.hands) {
      const left = !!frame.hands?.some(h=>h.side==="left");
      const right = !!frame.hands?.some(h=>h.side==="right");
      this.count("Mano izquierda",left);
      this.count("Mano derecha",right);
      this.count("Ambas manos",left && right);
    }
  }

  render(host:HTMLElement,dual:boolean) {
    const grid=document.createElement("div");
    grid.className="cameraLabGrid";
    for (const name of regions.slice(0,dual ? regions.length : 3)) {
      const value=this.counts.get(name);
      const card=document.createElement("div");
      const ratio=value ? value.visible/value.total : 0;
      card.dataset.level=!value || value.total<4 ? "wait" : ratio>=.85 ? "good" : ratio>=.5 ? "partial" : "poor";
      const title=document.createElement("strong");
      title.textContent=name;
      card.append(title,value ? Math.round(100*ratio)+" % · "+value.visible+"/"+value.total : "Sin lecturas");
      grid.append(card);
    }
    const note=document.createElement("p");
    const missed=regions.slice(0,dual?regions.length:3).filter(name=>{
      const v=this.counts.get(name);
      return !v || v.total<4 || v.visible/v.total<.85;
    });
    note.textContent="Cierres oculares detectados: "+this.blinks+" · Giros con retorno al centro: "+this.turns+". "+
      (missed.length ? "Revise "+missed.join(", ")+". " : "Cobertura estable. ")+
      (dual && missed.some(n=>/mano/i.test(n)) ? "Desplace CAM2 en diagonal hasta ver ambas muñecas por encima del escritorio. " : "")+
      (dual && missed.some(n=>/Caderas|Rodillas|Pies/.test(n)) ? "Aleje CAM2 e incluya los pies sin cortar las caderas. " : "")+
      (missed.some(n=>/Rostro|Ojos|Hombros/.test(n)) ? "Centre CAM1 a la altura de los ojos, ilumine el rostro e incluya ambos hombros." : "");
    host.replaceChildren(grid,note);
  }
}
