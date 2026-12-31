import { ROUND_REST_MS } from '../RoundRest';
import {
  Color3,
  DynamicTexture,
  MeshBuilder,
  StandardMaterial,
  Vector3
} from "@babylonjs/core";
import type { Mesh, Observer, PickingInfo, Scene } from "@babylonjs/core";

import type { ActivityTelemetrySink } from "../../analysis/synchronization/ActivityContextAdapter";
import { FaceStimulusGenerator } from "./FaceStimulusGenerator";
import { TrialLogger } from "./TrialLogger";
import { TrialScheduler } from "./TrialScheduler";
import { VisualDiscriminationVisuals } from "./VisualDiscriminationVisuals";
import type {
  FaceFeatures,
  FaceIndex,
  FaceSet,
  ScheduledBlock,
  ScheduledTrial,
  TechnicalTelemetry,
  VisualDiscriminationConfig,
  VisualDiscriminationSessionResult,
  VisualDiscriminationState,
  VisualDiscriminationTrialLog
} from "./VisualDiscriminationTypes";
import { VisualDiscriminationDistractorManager } from "./VisualDiscriminationDistractorManager";
import { VisualDiscriminationMetricsManager } from "./VisualDiscriminationMetricsManager";

interface VisualDiscriminationControllerOptions {
  scene: Scene;
  activityPanelMesh: Mesh;
  config: VisualDiscriminationConfig;
  distractorManager: VisualDiscriminationDistractorManager;
  onFinished?: (result: VisualDiscriminationSessionResult) => void;
  onReturnToMenu?: () => void;
  telemetry?: ActivityTelemetrySink;
}

type TrialCompletionReason = "response" | "timeout";

const FACE_X_POSITIONS = [520, 1024, 1528] as const;

export class VisualDiscriminationController {
  private readonly scene: Scene;
  private readonly activityPanelMesh: Mesh;
  private readonly config: VisualDiscriminationConfig;
  private readonly distractorManager: VisualDiscriminationDistractorManager;
  private readonly onFinished: ((result: VisualDiscriminationSessionResult) => void) | null;
  private readonly onReturnToMenu: (() => void) | null;
  private readonly telemetry: ActivityTelemetrySink | null;
  private readonly scheduler = new TrialScheduler();
  private readonly generator = new FaceStimulusGenerator();
  private readonly metricsManager = new VisualDiscriminationMetricsManager();
  private readonly trialLogger = new TrialLogger();
  private readonly handleKeyDownBound = (event: KeyboardEvent): void => {
    this.handleKeyDown(event);
  };
  private readonly handlePointerDownBound = (): void => {
    this.handlePointerDown();
  };

  private readonly visuals: VisualDiscriminationVisuals;

  private state: VisualDiscriminationState = "instructions";
  private sessionId = "";
  private practiceTrials: ScheduledTrial[] = [];
  private officialBlocks: ScheduledBlock[] = [];
  private currentBlock: ScheduledBlock | null = null;
  private currentTrial: ScheduledTrial | null = null;
  private currentFaceSet: FaceSet | null = null;
  private currentPracticeIndex = 0;
  private currentBlockIndex = 0;
  private currentTrialIndex = 0;
  private stimulusOnsetMs = 0;
  private firstAimOnAnyFaceMs: number | null = null;
  private trialFinished = true;
  private responseEnabled = false;
  private screenTexture: DynamicTexture | null = null;
  private screenMaterial: StandardMaterial | null = null;
  private faceHitBoxes: Mesh[] = [];
  private reticle: HTMLElement | null = null;
  private responseTimeoutId: number | null = null;
  private itiTimeoutId: number | null = null;
  private countdownTimeoutId: number | null = null;
  private inputHandlersRegistered = false;
  private aimObserver: Observer<Scene> | null = null;
  private frameObserver: Observer<Scene> | null = null;
  private readonly frameTimes: number[] = [];

  constructor(options: VisualDiscriminationControllerOptions) {
    this.scene = options.scene;
    this.activityPanelMesh = options.activityPanelMesh;
    this.config = options.config;
    this.distractorManager = options.distractorManager;
    this.onFinished = options.onFinished ?? null;
    this.onReturnToMenu = options.onReturnToMenu ?? null;
    this.telemetry = options.telemetry ?? null;
    this.visuals = new VisualDiscriminationVisuals(this.scene, () => this.ensureScreenTexture(), this.config.itiMinMs, this.config.inputMode);
  }

  showInstructions(): void {
    this.cleanupTimers();
    this.distractorManager.disableAll();
    this.resetRuntimeState();
    this.registerInputHandlers();
    this.ensureReticle();
    this.ensureFrameTelemetry();
    this.telemetry?.onStateChange("instructions");
    this.renderTextScreen("Encuentra la cara diferente", [
      "Mira las tres caras.",
      "Dos son iguales y una es diferente.",
      "Apunta a la cara diferente y haz clic.",
      "Primero vamos a practicar.",
      "Pulsa Enter para practicar. La tecla M te lleva al menú."
    ]);
  }

  dispose(): void {
    this.cleanupTimers();
    this.unregisterInputHandlers();
    this.removeAimObserver();
    this.removeFrameTelemetry();
    this.distractorManager.dispose();
    this.disposeHitBoxes();
    this.visuals.dispose();
    this.disposeScreen();
    this.reticle?.remove();
    this.reticle = null;
  }

  private startPractice(): void {
    this.cleanupTimers();
    this.resetRuntimeState();
    this.distractorManager.prepareAudio();
    this.practiceTrials = this.scheduler.createPracticeTrials(this.config);
    this.state = "practice";
    this.telemetry?.onStateChange(this.state);
    this.renderTextScreen("Práctica", [
      "Selecciona la cara diferente.",
      "Te diré si acertaste.",
      "¡Prepárate!"
    ]);
    this.itiTimeoutId = window.setTimeout(() => {
      this.itiTimeoutId = null;
      this.beginNextPracticeTrial();
    }, 650);
  }

  private beginNextPracticeTrial(): void {
    if (this.state !== "practice") {
      return;
    }

    if (this.currentPracticeIndex >= this.practiceTrials.length) {
      this.finishPractice();
      return;
    }

    const trial = this.practiceTrials[this.currentPracticeIndex];

    this.currentPracticeIndex += 1;
    this.presentTrial(trial);
  }

  private finishPracticeTrial(reason: TrialCompletionReason, selectedIndex: FaceIndex | null): void {
    if (
      this.state !== "practice" ||
      this.trialFinished ||
      !this.currentTrial ||
      !this.currentFaceSet
    ) {
      return;
    }

    const correct = reason === "response" && selectedIndex === this.currentFaceSet.correctIndex;

    this.telemetry?.onTrialEnd();
    this.completeCurrentTrial();
    this.state = "practice-feedback";
    this.telemetry?.onStateChange(this.state);
    this.renderTextScreen("Práctica", [
      correct
        ? "Correcto."
        : "Observa nuevamente: dos caras son iguales y una es diferente.",
      `Reto ${this.currentPracticeIndex} de ${this.config.practiceTrials}.`
    ]);
    this.itiTimeoutId = window.setTimeout(() => {
      this.itiTimeoutId = null;
      this.state = "practice";
      this.telemetry?.onStateChange(this.state);
      this.beginNextPracticeTrial();
    }, 900);
    if (reason === "response" && selectedIndex !== null) this.visuals.select(selectedIndex, true);
  }

  private finishPractice(): void {
    this.state = "countdown";
    this.telemetry?.onStateChange(this.state);
    this.responseEnabled = false;
    this.trialFinished = true;
    this.renderTextScreen("¡Ya sabes jugar!", [
      "¡Ahora te toca!",
      "Busca la cara diferente."
    ]);
    this.countdownTimeoutId = window.setTimeout(() => {
      this.countdownTimeoutId = null;
      this.runCountdown(3);
    }, 800);
  }

  private runCountdown(secondsRemaining: number): void {
    if (this.state !== "countdown") {
      return;
    }

    if (secondsRemaining <= 0) {
      void this.startEvaluation();
      return;
    }

    this.renderTextScreen("¡A jugar!", [
      "Comenzamos en",
      String(secondsRemaining)
    ]);
    this.countdownTimeoutId = window.setTimeout(() => {
      this.countdownTimeoutId = null;
      this.runCountdown(secondsRemaining - 1);
    }, 1000);
  }

  private async startEvaluation(): Promise<void> {
    this.sessionId = `vd-session-${Date.now()}`;
    this.officialBlocks = this.scheduler.createOfficialBlocks(this.config);
    this.metricsManager.startSession(this.sessionId);
    await this.trialLogger.startSession(this.sessionId);
    this.currentBlockIndex = 0;
    this.startBlock(0);
  }

  private startBlock(blockIndex: number): void {
    const block = this.officialBlocks[blockIndex];

    if (!block) {
      void this.finishSession();
      return;
    }

    this.cleanupTimers();
    this.distractorManager.disableAll();
    this.currentBlock = block;
    this.currentBlockIndex = blockIndex;
    this.currentTrialIndex = 0;
    this.state = "running-block";
    this.telemetry?.onStateChange(this.state);
    this.telemetry?.onBlockStart({
      blockNumber: block.blockIndex + 1,
      condition: block.blockType
    });
    this.renderTextScreen(`Ronda ${blockIndex + 1}`, [
      this.config.inputMode === "reticle-click" ? "Haz clic en la cara diferente." : "Elige la cara diferente con 1, 2 o 3."
    ]);
    this.itiTimeoutId = window.setTimeout(() => {
      this.itiTimeoutId = null;
      this.beginNextOfficialTrial();
    }, 700);
  }

  private beginNextOfficialTrial(): void {
    if (this.state !== "running-block" || !this.currentBlock) {
      return;
    }

    if (this.currentTrialIndex >= this.currentBlock.trials.length) {
      this.endCurrentBlock();
      return;
    }

    const trial = this.currentBlock.trials[this.currentTrialIndex];

    this.currentTrialIndex += 1;
    this.presentTrial(trial);
  }

  private presentTrial(trial: ScheduledTrial): void {
    this.cleanupTimers();
    this.disposeHitBoxes();
    this.currentTrial = trial;
    this.currentFaceSet = this.generator.generateFaceSet(
      trial.generatorSeed,
      trial.correctIndex,
      trial.difficulty
    );
    this.trialFinished = false;
    this.responseEnabled = true;
    this.firstAimOnAnyFaceMs = null;
    this.renderFaceTrial(this.currentFaceSet);
    this.createHitBoxes();
    this.stimulusOnsetMs = performance.now();
    this.telemetry?.onTrialStart({
      onsetMs: this.stimulusOnsetMs,
      trialNumber:
        this.state === "running-block"
          ? this.currentTrialIndex
          : this.currentPracticeIndex,
      globalTrialNumber: trial.trialId,
      stimulusId: this.currentFaceSet.id,
      stimulusType: this.currentFaceSet.difficulty
    });
    this.ensureAimObserver();

    if (this.state === "running-block") {
      this.distractorManager.scheduleForTrial(trial, this.stimulusOnsetMs);
    }

    if (this.config.responseWindowMs !== null) {
      this.responseTimeoutId = window.setTimeout(() => {
        this.responseTimeoutId = null;
        this.finishActiveTrial("timeout", null);
      }, this.config.responseWindowMs);
    }
  }

  private finishActiveTrial(
    reason: TrialCompletionReason,
    selectedIndex: FaceIndex | null
  ): void {
    if (this.state === "practice") {
      this.finishPracticeTrial(reason, selectedIndex);
      return;
    }

    if (
      this.state !== "running-block" ||
      this.trialFinished ||
      !this.currentTrial ||
      !this.currentFaceSet
    ) {
      return;
    }

    const now = reason === "response" ? performance.now() : null;
    const isOmission = reason === "timeout";
    const isCorrect = selectedIndex === this.currentFaceSet.correctIndex && !isOmission;
    const distractorEvent = this.distractorManager.getActiveEvent();
    const log: VisualDiscriminationTrialLog = {
      trialId: this.currentTrial.trialId,
      blockId: this.currentTrial.blockId,
      blockIndex: this.currentTrial.blockIndex,
      blockType: this.currentTrial.blockType,
      faceSetId: this.currentFaceSet.id,
      generatorSeed: this.currentFaceSet.seed,
      difficulty: this.currentFaceSet.difficulty,
      changedFeatures: [...this.currentFaceSet.changedFeatures],
      correctIndex: this.currentFaceSet.correctIndex,
      selectedIndex,
      isCorrect,
      isOmission,
      stimulusOnsetMs: this.stimulusOnsetMs,
      responseTimestampMs: now,
      rtMs: now === null ? null : Math.max(0, now - this.stimulusOnsetMs),
      firstAimOnAnyFaceMs: this.firstAimOnAnyFaceMs,
      distractorPlanned: this.currentTrial.shouldTriggerDistractor,
      plannedDistractorOnsetMs: this.currentTrial.plannedDistractorOnsetMs,
      distractorActive: distractorEvent.distractorActive,
      distractorType: distractorEvent.distractorType,
      distractorId: distractorEvent.distractorId,
      distractorOnsetOffsetMs: distractorEvent.actualOnsetOffsetMs,
      distractorDurationMs: distractorEvent.durationMs,
      inputMode: this.config.inputMode,
      timestampIso: new Date().toISOString()
    };

    void this.trialLogger.logTrial(log);
    this.telemetry?.onTrialEnd();
    const remainingMs = distractorEvent.actualOnsetOffsetMs === null ? 0 :
      this.stimulusOnsetMs + distractorEvent.actualOnsetOffsetMs +
      (distractorEvent.durationMs ?? 0) - performance.now();
    this.completeCurrentTrial(remainingMs > 0);
    this.renderBlankTrial();

    this.itiTimeoutId = window.setTimeout(() => {
      this.itiTimeoutId = null;
      this.beginNextOfficialTrial();
    }, Math.max(this.getJitteredIti(), remainingMs));
    if (reason === "response" && selectedIndex !== null) this.visuals.select(selectedIndex, false);
  }

  private endCurrentBlock(): void {
    if (this.state !== "running-block" || !this.currentBlock) {
      return;
    }

    this.cleanupTimers();
    this.completeCurrentTrial();
    this.distractorManager.disableAll();

    const nextBlockIndex = this.currentBlockIndex + 1;

    this.currentBlock = null;
    if (nextBlockIndex >= this.officialBlocks.length) {
      void this.finishSession();
      return;
    }

    this.state = "resting";
    this.telemetry?.onStateChange(this.state);
    const deadline = performance.now() + ROUND_REST_MS;
    const tick = () => {
      this.countdownTimeoutId = null;
      if (this.state !== "resting") return;
      const remaining = deadline - performance.now();
      if (remaining <= 0) return this.startBlock(nextBlockIndex);
      this.renderTextScreen("Descanso breve", [String(Math.ceil(remaining / 1000))]);
      this.countdownTimeoutId = window.setTimeout(tick, Math.min(1000, remaining));
    };
    tick();
  }

  private async finishSession(): Promise<void> {
    if (this.state === "finished") {
      return;
    }

    this.cleanupTimers();
    this.completeCurrentTrial();
    this.distractorManager.disableAll();
    this.state = "finished";
    this.telemetry?.onStateChange(this.state);
    await this.trialLogger.completeSession(this.sessionId);
    const result = this.metricsManager.buildSessionResult(
      this.trialLogger.getTrials(),
      this.buildTelemetry()
    );

    console.log("VISUAL DISCRIMINATION SESSION RESULT", result);
    this.telemetry?.onActivityResult(
      result as unknown as Record<string, unknown>
    );
    this.renderResults();
    this.onFinished?.(result);
  }

  private handlePointerDown(): void {
    if (this.state === "instructions" && this.config.inputMode === "reticle-click") {
      this.startPractice();
      return;
    }
    if (this.config.inputMode !== "reticle-click") {
      return;
    }

    if (
      this.state === "instructions" ||
      this.state === "finished" ||
      this.state === "resting"
    ) {
      return;
    }

    const selectedIndex = this.pickFaceAtReticle();

    if (selectedIndex === null) {
      return;
    }

    this.registerResponse(selectedIndex);
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (event.repeat) {
      return;
    }

    if (event.code === "KeyM") {
      event.preventDefault();
      this.onReturnToMenu?.();
      return;
    }

    if (["Digit1", "Numpad1", "Enter"].includes(event.code) && this.state === "instructions") {
      event.preventDefault();
      this.startPractice();
      return;
    }

    if (event.code === "Digit1" && this.state === "finished") {
      event.preventDefault();
      this.startPractice();
      return;
    }

    if (event.code === "Digit1" && this.state === "resting") {
      event.preventDefault();
      return;
    }

    if (this.config.inputMode !== "keyboard-123") {
      return;
    }

    const selectedIndex = this.keyToFaceIndex(event.code);

    if (selectedIndex === null) {
      return;
    }

    event.preventDefault();
    this.registerResponse(selectedIndex);
  }

  private registerResponse(selectedIndex: FaceIndex): void {
    if (!this.responseEnabled || this.trialFinished || !this.currentFaceSet) {
      return;
    }

    if (this.state === "practice") this.distractorManager.playResponseCue();
    this.finishActiveTrial("response", selectedIndex);
  }

  private pickFaceAtReticle(): FaceIndex | null {
    const engine = this.scene.getEngine();
    const pick = this.scene.pick(
      engine.getRenderWidth() / 2,
      engine.getRenderHeight() / 2,
      (mesh) => this.faceHitBoxes.some((hitBox) => hitBox === mesh)
    );

    return this.indexFromPick(pick);
  }

  private indexFromPick(pick: PickingInfo | null): FaceIndex | null {
    const mesh = pick?.pickedMesh;

    if (!mesh || !this.faceHitBoxes.some((hitBox) => hitBox === mesh)) {
      return null;
    }

    if (typeof mesh.metadata?.faceIndex !== "number") {
      return null;
    }

    return mesh.metadata.faceIndex as FaceIndex;
  }

  private keyToFaceIndex(code: string): FaceIndex | null {
    if (code === "Digit1" || code === "Numpad1") {
      return 0;
    }

    if (code === "Digit2" || code === "Numpad2") {
      return 1;
    }

    if (code === "Digit3" || code === "Numpad3") {
      return 2;
    }

    return null;
  }

  private completeCurrentTrial(keepStartedCue = false): void {
    this.trialFinished = true;
    this.responseEnabled = false;
    this.clearResponseTimeout();
    this.removeAimObserver();
    if (!keepStartedCue) this.distractorManager.cancelTrialDistractor();
    this.disposeHitBoxes();
    this.currentTrial = null;
    this.currentFaceSet = null;
  }

  private renderTextScreen(title: string, lines: string[]): void { this.visuals.text(title, lines, this.state); }

  private renderFaceTrial(faceSet: FaceSet): void {
    this.visuals.stop();
    const texture = this.ensureScreenTexture();
    const context = texture.getContext() as unknown as CanvasRenderingContext2D;
    const width = texture.getSize().width;
    const height = texture.getSize().height;

    this.paintBackground(context, width, height);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#f9fbf5";
    context.font = "800 74px Arial";
    context.fillText("ENCUENTRA LA CARA DIFERENTE", width / 2, 170);
    this.visuals.drawChoiceFrames(context, FACE_X_POSITIONS);

    faceSet.faces.forEach((face, index) => {
      this.drawFace(context, face, FACE_X_POSITIONS[index], 520);
      context.fillStyle = "#dfe9e4";
      context.font = "700 34px Arial";

    });
    this.visuals.captureChoices(context, FACE_X_POSITIONS);
    texture.update();
  }

  private renderBlankTrial(): void {
    this.visuals.stop();
    const texture = this.ensureScreenTexture();
    const context = texture.getContext() as unknown as CanvasRenderingContext2D;
    const width = texture.getSize().width;
    const height = texture.getSize().height;

    this.paintBackground(context, width, height);
    texture.update();
  }

  private renderResults(): void {
    this.renderTextScreen("¡Lo lograste!", ["Terminaste el museo.", "Pulsa M para volver al menú."]);
  }

  private drawFace(
    context: CanvasRenderingContext2D,
    face: FaceFeatures,
    centerX: number,
    centerY: number
  ): void {
    context.save();
    context.translate(centerX, centerY);
    const seed = Math.abs(this.currentFaceSet?.seed ?? 0);
    const tones = [
      ["#fff0d3","#f8ad76","#ec705c"], ["#ffdaa6","#d48151","#d95142"],
      ["#e4a16a","#a45435","#ac3736"], ["#ffe3c8","#ee9771","#e35e65"]
    ];
    const [light, shade, blush] = tones[Math.floor(seed / 7) % tones.length]!;
    const ink = "#372337";
    context.lineJoin = "round";
    context.lineCap = "round";
    context.strokeStyle = ink;
    context.lineWidth = 7;
    const oval = (x:number,y:number,w:number,h:number,color:string,outline=false) => {
      context.fillStyle=color;
      context.beginPath();
      context.ellipse(x,y,w,h,0,0,Math.PI*2);
      context.fill();
      if (outline) context.stroke();
    };
    oval(0,184,105,10,"#55364220");
    for (const x of [-138,138]) {
      oval(x,2,26,34,shade!,true);
      oval(x,5,12,18,blush!);
    }
    const skin = context.createRadialGradient(-25,-38,48,0,0,178);
    skin.addColorStop(0,light!);
    skin.addColorStop(1,shade!);
    context.fillStyle=skin;
    context.beginPath();
    context.moveTo(0,-167);
    context.bezierCurveTo(150,-167,155,-95,144,33);
    context.bezierCurveTo(139,120,76,161,0,161);
    context.bezierCurveTo(-76,161,-139,120,-144,33);
    context.bezierCurveTo(-155,-95,-150,-167,0,-167);
    context.fill();
    context.stroke();
    for (const side of [-1,1]) {
      oval(side*97,28,30,16,blush+"90");
      for (const [x,y] of [[83,23],[98,30],[109,20]] as const) oval(side*x,y,3,3,"#6c302977");
    }
    oval(0,13,14,9,"#93312c58");
    oval(-3,8,6,3,"#fff3dd99");
    this.drawHair(context, face);
    this.drawEyes(context, face);
    this.drawEyebrows(context, face);
    this.drawMouth(context, face);
    context.restore();
  }

  private drawHair(ctx: CanvasRenderingContext2D, face: FaceFeatures): void {
    const colors = [["#9364dc","#432068"],["#25a6ad","#153a5e"],["#ed765c","#883053"],["#a55c42","#49283a"]];
    const [light,dark] = colors[Math.abs(this.currentFaceSet?.seed ?? 0) % colors.length]!;
    const hair = ctx.createLinearGradient(0,-196,0,-63);
    hair.addColorStop(0,light!);
    hair.addColorStop(1,dark!);
    const crown = -186 - face.hair.height * 28;
    ctx.fillStyle=hair;
    ctx.lineWidth=7;
    ctx.beginPath();
    ctx.moveTo(-144,-38);
    ctx.bezierCurveTo(-178,-156,-87,crown,0,crown);
    ctx.bezierCurveTo(100,crown,173,-140,144,-38);
    ctx.quadraticCurveTo(132,-78,125,-132);
    if (face.hair.style === "side") {
      ctx.quadraticCurveTo(75,-128,55,-151);
      ctx.quadraticCurveTo(-15,-116,-125,-132);
    } else if (face.hair.style === "short") {
      for (let x=125;x>-125;x-=62.5) ctx.quadraticCurveTo(x-31.25,-108,x-62.5,-132);
    } else {
      ctx.quadraticCurveTo(0,-139,-125,-132);
    }
    ctx.quadraticCurveTo(-132,-78,-144,-38);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.strokeStyle="#ffffff63";
    ctx.lineWidth=9;
    ctx.beginPath();
    ctx.moveTo(-100,-149);
    ctx.quadraticCurveTo(-72,-172,-38,-171);
    ctx.moveTo(-17,-174);
    ctx.lineTo(-9,-174);
    ctx.stroke();
    ctx.restore();
  }

  private drawEyes(ctx: CanvasRenderingContext2D, face: FaceFeatures): void {
    const spacing = face.eyes.spacing * 90;
    const radius = face.eyes.size * 240;
    const shape = face.eyes.shape;
    const w = radius * (shape === "round" ? 1 : 1.18);
    const h = radius * (shape === "sleepy" ? .57 : shape === "wide" ? .75 : 1);
    for (const x of [-spacing,spacing]) {
      ctx.save();
      ctx.translate(x,-28);
      ctx.beginPath();
      ctx.ellipse(0,0,w,h,0,0,Math.PI*2);
      ctx.fillStyle="#fffaf2";
      ctx.fill();
      ctx.lineWidth=5;
      ctx.stroke();
      ctx.clip();
      const iris = ctx.createLinearGradient(0,-h,0,h);
      iris.addColorStop(0,"#251c38");
      iris.addColorStop(.58,"#392944");
      iris.addColorStop(1,"#a76041");
      ctx.fillStyle=iris;
      ctx.beginPath();
      ctx.arc(0,0,radius*.83,0,2*Math.PI);
      ctx.fill();
      for (const [dx,dy,r,color] of [[0,0,16,"#251c32"],[-9,-8,7,"white"],[10,6,3,"#fff4cc"]] as const) {
        ctx.fillStyle=color;
        ctx.beginPath();
        ctx.arc(dx,dy,r,0,2*Math.PI);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawEyebrows(context: CanvasRenderingContext2D, face: FaceFeatures): void {
    const spacing = face.eyes.spacing * 84;
    const y = -face.eyebrows.height * 120;

    context.strokeStyle = "#372337";
    context.lineWidth = face.eyebrows.thickness * 300;
    [-spacing, spacing].forEach((xPosition, index) => {
      const direction = index === 0 ? -1 : 1;

      context.beginPath();
      context.moveTo(xPosition - 38, y + direction * face.eyebrows.tilt * 48);
      context.quadraticCurveTo(xPosition, y - 7, xPosition + 38, y - direction * face.eyebrows.tilt * 48);
      context.stroke();
    });
  }

  private drawMouth(context: CanvasRenderingContext2D, face: FaceFeatures): void {
    const width = face.mouth.width * 210;
    const curve = face.mouth.curve === "smile" ? 60 : face.mouth.curve === "frown" ? -50 : 0;

    context.strokeStyle = "#372337";
    context.lineWidth = 10;
    context.beginPath();
    context.moveTo(-width / 2, 72);
    context.quadraticCurveTo(0, 72 + curve + face.mouth.openness * 90, width / 2, 72);
    context.stroke();
  }

  private ensureScreenTexture(): DynamicTexture {
    if (this.screenTexture) {
      return this.screenTexture;
    }

    const texture = new DynamicTexture(
      "visualDiscriminationPanelTexture",
      { width: 2048, height: 1024 },
      this.scene,
      false
    );
    const material = new StandardMaterial(
      "visualDiscriminationPanelMaterial",
      this.scene
    );

    material.diffuseTexture = texture;
    material.emissiveColor = new Color3(0.82, 0.92, 0.88);
    material.specularColor = new Color3(0, 0, 0);
    material.backFaceCulling = false;
    this.activityPanelMesh.material = material;
    this.screenTexture = texture;
    this.screenMaterial = material;

    return texture;
  }

  private paintBackground(context: CanvasRenderingContext2D, width: number, height: number): void { this.visuals.background(context, width, height); }

  private createHitBoxes(): void {
    const xPositions = [-1.82, 0, 1.82];

    this.faceHitBoxes = xPositions.map((xPosition, index) => {
      const hitBox = MeshBuilder.CreatePlane(
        `visualDiscriminationFaceHitBox${index + 1}`,
        {
          width: 1.45,
          height: 1.65
        },
        this.scene
      );

      hitBox.position = new Vector3(xPosition, 2.36, 5.48);
      hitBox.isVisible = false;
      hitBox.isPickable = true;
      hitBox.metadata = {
        dynamic: true,
        faceIndex: index
      };

      return hitBox;
    });
  }

  private disposeHitBoxes(): void {
    this.faceHitBoxes.forEach((hitBox) => {
      hitBox.dispose();
    });
    this.faceHitBoxes = [];
  }

  private ensureAimObserver(): void {
    if (this.aimObserver) {
      return;
    }

    this.aimObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (!this.responseEnabled || this.firstAimOnAnyFaceMs !== null) {
        return;
      }

      if (this.pickFaceAtReticle() !== null) {
        this.firstAimOnAnyFaceMs = performance.now() - this.stimulusOnsetMs;
      }
    });
  }

  private removeAimObserver(): void {
    if (!this.aimObserver) {
      return;
    }

    this.scene.onBeforeRenderObservable.remove(this.aimObserver);
    this.aimObserver = null;
  }

  private ensureFrameTelemetry(): void {
    if (this.frameObserver) {
      return;
    }

    this.frameObserver = this.scene.onBeforeRenderObservable.add(() => {
      this.frameTimes.push(this.scene.getEngine().getDeltaTime());

      if (this.frameTimes.length > 600) {
        this.frameTimes.shift();
      }
    });
  }

  private removeFrameTelemetry(): void {
    if (!this.frameObserver) {
      return;
    }

    this.scene.onBeforeRenderObservable.remove(this.frameObserver);
    this.frameObserver = null;
  }

  private ensureReticle(): void {
    if (this.reticle) {
      return;
    }

    const reticle = document.createElement("div");

    reticle.id = "visualDiscriminationReticle";
    reticle.setAttribute("aria-hidden", "true");
    document.body.appendChild(reticle);
    this.reticle = reticle;
  }

  private registerInputHandlers(): void {
    if (this.inputHandlersRegistered) {
      return;
    }

    window.addEventListener("keydown", this.handleKeyDownBound);
    this.scene.getEngine().getRenderingCanvas()?.addEventListener(
      "pointerdown",
      this.handlePointerDownBound
    );
    this.inputHandlersRegistered = true;
  }

  private unregisterInputHandlers(): void {
    if (!this.inputHandlersRegistered) {
      return;
    }

    window.removeEventListener("keydown", this.handleKeyDownBound);
    this.scene.getEngine().getRenderingCanvas()?.removeEventListener(
      "pointerdown",
      this.handlePointerDownBound
    );
    this.inputHandlersRegistered = false;
  }

  private resetRuntimeState(): void {
    this.practiceTrials = [];
    this.officialBlocks = [];
    this.currentBlock = null;
    this.currentTrial = null;
    this.currentFaceSet = null;
    this.currentPracticeIndex = 0;
    this.currentBlockIndex = 0;
    this.currentTrialIndex = 0;
    this.stimulusOnsetMs = 0;
    this.firstAimOnAnyFaceMs = null;
    this.trialFinished = true;
    this.responseEnabled = false;
  }

  private cleanupTimers(): void {
    this.clearResponseTimeout();
    this.clearItiTimeout();
    this.clearCountdownTimeout();
  }

  private clearResponseTimeout(): void {
    if (this.responseTimeoutId === null) {
      return;
    }

    window.clearTimeout(this.responseTimeoutId);
    this.responseTimeoutId = null;
  }

  private clearItiTimeout(): void {
    if (this.itiTimeoutId === null) {
      return;
    }

    window.clearTimeout(this.itiTimeoutId);
    this.itiTimeoutId = null;
  }

  private clearCountdownTimeout(): void {
    if (this.countdownTimeoutId === null) {
      return;
    }

    window.clearTimeout(this.countdownTimeoutId);
    this.countdownTimeoutId = null;
  }

  private getJitteredIti(): number {
    const fraction = Math.random();

    return Math.round(
      this.config.itiMinMs +
        fraction * (this.config.itiMaxMs - this.config.itiMinMs)
    );
  }

  private buildTelemetry(): TechnicalTelemetry {
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      inputMode: this.config.inputMode,
      meanFrameTimeMs: this.mean(this.frameTimes),
      medianFrameTimeMs: this.median(this.frameTimes)
    };
  }

  private mean(values: number[]): number {
    if (values.length === 0) {
      return 0;
    }

    return values.reduce((total, value) => total + value, 0) / values.length;
  }

  private median(values: number[]): number {
    if (values.length === 0) {
      return 0;
    }

    const sorted = [...values].sort((first, second) => first - second);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle];
  }



  private disposeScreen(): void {
    this.screenMaterial?.dispose();
    this.screenTexture?.dispose();
    this.screenMaterial = null;
    this.screenTexture = null;
  }
}
