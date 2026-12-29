import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  Vector3
} from "@babylonjs/core";
import type { Mesh, Observer, Scene, TransformNode } from "@babylonjs/core";

import type { AudioManager } from "../../audio/AudioManager";
import type {
  BlockType,
  DistractorTrialEvent,
  ScheduledTrial
} from "./VisualDiscriminationTypes";

export interface MuseumDistractorAnchors {
  leftExhibitAnchor: TransformNode;
  rightExhibitAnchor: TransformNode;
  backVisitorAnchor: TransformNode;
  robotPathAnchor: TransformNode;
}

interface VisualDiscriminationDistractorOptions {
  anchors: MuseumDistractorAnchors;
  audioManager?: AudioManager;
  onDistractorEvent?: (event: VisualDiscriminationDistractorEvent) => void;
}

export interface VisualDiscriminationDistractorEvent {
  distractorId: string;
  type: Exclude<BlockType, "none">;
  startedAt: number;
  endedAt: number;
}

interface ActiveVisual {
  id: string;
  mesh: Mesh;
  material: StandardMaterial;
  startedAt: number;
  durationMs: number;
  startPosition: Vector3;
  endPosition: Vector3;
}

export class VisualDiscriminationDistractorManager {
  private readonly scene: Scene;
  private readonly anchors: MuseumDistractorAnchors;
  private readonly audioManager: AudioManager | null;
  private readonly onDistractorEvent:
    | ((event: VisualDiscriminationDistractorEvent) => void)
    | null;
  private readonly activeVisuals: ActiveVisual[] = [];
  private visualObserver: Observer<Scene> | null = null;
  private onsetTimeoutId: number | null = null;
  private activeEvent: DistractorTrialEvent | null = null;

  constructor(scene: Scene, options: VisualDiscriminationDistractorOptions) {
    this.scene = scene;
    this.anchors = options.anchors;
    this.audioManager = options.audioManager ?? null;
    this.onDistractorEvent = options.onDistractorEvent ?? null;
  }

  prepareAudio(): void {
    this.audioManager?.unlock();
  }

  playResponseCue(): void {
    this.audioManager?.playResponseCue("pointer");
  }

  scheduleForTrial(
    trial: ScheduledTrial,
    stimulusOnsetMs: number
  ): DistractorTrialEvent {
    this.cancelTrialDistractor();

    if (
      trial.blockType === "none" ||
      !trial.shouldTriggerDistractor ||
      trial.plannedDistractorOnsetMs === null
    ) {
      this.activeEvent = {
        distractorActive: false,
        distractorType: "none",
        distractorId: null,
        plannedOnsetOffsetMs: null,
        actualOnsetOffsetMs: null,
        durationMs: null
      };
      return this.activeEvent;
    }

    this.activeEvent = {
      distractorActive: false,
      distractorType: "none",
      distractorId: null,
      plannedOnsetOffsetMs: trial.plannedDistractorOnsetMs,
      actualOnsetOffsetMs: null,
      durationMs: null
    };
    this.onsetTimeoutId = window.setTimeout(() => {
      this.onsetTimeoutId = null;
      if (trial.blockType !== "none") {
        this.triggerDistractor(trial.blockType, stimulusOnsetMs);
      }
    }, Math.max(0, stimulusOnsetMs + trial.plannedDistractorOnsetMs - performance.now()));

    return this.activeEvent;
  }

  getActiveEvent(): DistractorTrialEvent {
    return this.activeEvent
      ? { ...this.activeEvent }
      : {
          distractorActive: false,
          distractorType: "none",
          distractorId: null,
          plannedOnsetOffsetMs: null,
          actualOnsetOffsetMs: null,
          durationMs: null
        };
  }

  cancelTrialDistractor(): void {
    this.audioManager?.resetTaskAudio();
    this.clearOnsetTimeout();
    this.clearVisuals();
    this.activeEvent = null;
  }

  disableAll(): void {
    this.cancelTrialDistractor();
  }

  dispose(): void {
    this.disableAll();

    if (this.visualObserver) {
      this.scene.onBeforeRenderObservable.remove(this.visualObserver);
      this.visualObserver = null;
    }
  }

  private triggerDistractor(type: Exclude<BlockType, "none">, stimulusOnsetMs: number): void {
    const event = this.activeEvent;
    if (!event) return;
    if (type === "auditory") {
      if (this.audioManager?.tryStartCue({id:"distantConversation", position:this.anchors.backVisitorAnchor.position, volume:0.55})) {
        this.updateActiveEvent("distantConversation", "auditory", stimulusOnsetMs, 660);
      }
      return;
    }

    const combined = type === "combined";
    if (combined && !this.audioManager?.canStartCue()) return;
    const id = combined ? "softRobotPass" : "sideScreenGlow";
    const center = combined ? this.anchors.robotPathAnchor.position : this.anchors.leftExhibitAnchor.position;
    const offset = new Vector3(combined ? 1.2 : 0.9, 0, 0);
    const durationMs = combined ? 1200 : 900;
    const visual = this.spawnMovingCue(id, center.subtract(offset), center.add(offset),
      combined ? new Color3(0.62, 0.68, 0.58) : new Color3(0.28, 0.66, 0.72),
      durationMs, combined ? 0.3 : 0.24);
    visual.mesh.onAfterRenderObservable.addOnce(() => {
      if (event !== this.activeEvent) return;
      visual.startedAt = performance.now();
      if (combined && !this.audioManager?.tryStartCue({id:"robotMotor", position:center, volume:0.5})) {
        this.clearVisuals();
        return;
      }
      this.updateActiveEvent(id, combined ? "combined" : "visual", stimulusOnsetMs, durationMs);
    });
  }

  private spawnMovingCue(
    id: string,
    startPosition: Vector3,
    endPosition: Vector3,
    color: Color3,
    durationMs: number,
    scale: number
  ): ActiveVisual {
    const material = new StandardMaterial(`${id}MuseumDistractorMaterial`, this.scene);
    const mesh = MeshBuilder.CreateSphere(
      `${id}MuseumDistractor`,
      {
        diameter: 1,
        segments: 16
      },
      this.scene
    );

    material.diffuseColor = color;
    material.emissiveColor = color.scale(0.25);
    material.specularColor = new Color3(0.05, 0.06, 0.06);
    material.alpha = 0.88;
    mesh.position.copyFrom(startPosition);
    mesh.scaling.setAll(scale);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.metadata = {
      dynamic: true,
      role: "visual-discrimination-distractor"
    };
    const visual: ActiveVisual = {
      id,
      mesh,
      material,
      startedAt: Infinity,
      durationMs,
      startPosition,
      endPosition
    };
    this.activeVisuals.push(visual);
    this.ensureVisualObserver();
    return visual;
  }

  private ensureVisualObserver(): void {
    if (this.visualObserver) {
      return;
    }

    this.visualObserver = this.scene.onBeforeRenderObservable.add(() => {
      this.updateVisuals();
    });
  }

  private updateVisuals(): void {
    const now = performance.now();

    for (let index = this.activeVisuals.length - 1; index >= 0; index -= 1) {
      const visual = this.activeVisuals[index];
      if (!Number.isFinite(visual.startedAt)) continue;
      const progress = Math.min(1, (now - visual.startedAt) / visual.durationMs);

      if (progress >= 1) {
        visual.material.dispose();
        visual.mesh.dispose();
        this.activeVisuals.splice(index, 1);
        continue;
      }

      const fade = Math.sin(progress * Math.PI);

      visual.material.alpha = 0.18 + fade * 0.7;
      visual.mesh.position.copyFrom(
        Vector3.Lerp(visual.startPosition, visual.endPosition, this.easeInOut(progress))
      );
      visual.mesh.rotation.y += this.scene.getEngine().getDeltaTime() * 0.001;
    }
  }

  private updateActiveEvent(
    distractorId: string,
    type: Exclude<BlockType, "none">,
    stimulusOnsetMs: number,
    durationMs: number
  ): void {
    if (!this.activeEvent) {
      return;
    }

    const startedAt = performance.now();
    this.activeEvent.distractorActive = true;
    this.activeEvent.distractorType = type;
    this.activeEvent.distractorId = distractorId;
    this.activeEvent.actualOnsetOffsetMs = startedAt - stimulusOnsetMs;
    this.activeEvent.durationMs = durationMs;

    this.onDistractorEvent?.({
      distractorId,
      type,
      startedAt,
      endedAt: startedAt + durationMs
    });
  }

  private clearOnsetTimeout(): void {
    if (this.onsetTimeoutId === null) {
      return;
    }

    window.clearTimeout(this.onsetTimeoutId);
    this.onsetTimeoutId = null;
  }

  private clearVisuals(): void {
    this.activeVisuals.forEach((visual) => {
      visual.material.dispose();
      visual.mesh.dispose();
    });
    this.activeVisuals.length = 0;
  }

  private easeInOut(progress: number): number {
    return -(Math.cos(Math.PI * progress) - 1) / 2;
  }
}
