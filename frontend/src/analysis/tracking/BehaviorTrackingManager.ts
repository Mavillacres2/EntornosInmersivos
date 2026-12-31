import { calculateBodyAxis } from "../features/VisionGeometry";
import { isUsableLandmark } from "../features/FeatureMath";
import { HeadCalibrationCollector } from "../features/HeadCalibrationCollector";
import { VISION_CONFIG } from "../config/AnalysisConfig";
import { HandFeatureExtractor } from "../features/HandFeatureExtractor";
import { isVisionCancellation } from "../mediapipe/VisionWorkerProtocol";
import type { ActivityContext, BehaviorEvent, BehaviorEventType } from "../types/BehaviorTypes";
import type { HandDetection, HeadOrientation, VisionMetrics } from "../types/AnalysisTypes";
import type { CameraManager } from "../cameras/CameraManager";
import type { PhysicalCameraRole } from "../cameras/CameraTypes";
import type { AnalysisConfig } from "../config/AnalysisConfig";
import {
  FullBodyFeatureExtractor,
  unavailableFullBodyFeatures
} from "../features/FullBodyFeatureExtractor";
import {
  HeadFeatureExtractor,
  unavailableHeadFeatures
} from "../features/HeadFeatureExtractor";
import {
  MovementFeatureExtractor,
  unavailableMovementFeatures
} from "../features/MovementFeatureExtractor";
import { OrientationFeatureExtractor } from "../features/OrientationFeatureExtractor";
import {
  TrunkFeatureExtractor,
  unavailableTrunkFeatures
} from "../features/TrunkFeatureExtractor";
import type { MediaPipeManager } from "../mediapipe/MediaPipeManager";
import { POSE_LANDMARK } from "../mediapipe/PoseAnalysisService";
import type { DataSyncManager } from "../synchronization/DataSyncManager";
import type {
  ActivityContextAdapter
} from "../synchronization/ActivityContextAdapter";
import type {
  AnalysisPerformanceSnapshot,
  AnalysisSystemState,
  CameraPositionQuality,
  FullBodyAnalysisFrame,
  HeadCalibration,
  LandmarkPoint
} from "../types/AnalysisTypes";
import type {
  FullBodyBehaviorFeatures,
  HeadBehaviorFeatures,
  MovementBehaviorFeatures,
  TrunkBehaviorFeatures
} from "../types/BehaviorTypes";

export interface CameraQualityReport {
  upperBody: CameraPositionQuality;
  hands?: { visible: number; frames: number };
  fullBody: CameraPositionQuality;
}

export interface AnalysisDebugLandmarks {
  fresh?: {face:boolean; shoulders:boolean; body:boolean; hands:boolean; blinks:number};
  hands?: HandDetection[];
  headOrientation?: HeadOrientation | null;
  eyesDetected?: boolean;
  handError?: string | null;
  upperPose: LandmarkPoint[] | null;
  upperFace: LandmarkPoint[] | null;
  fullBodyPose: LandmarkPoint[] | null;
  fullBodyDiagnostics: FullBodyPreviewDiagnostics;
}

export type JointVisibilityState = "visible" | "partial" | "not-visible";
export type FullBodyPreviewQuality = "GOOD" | "PARTIAL" | "POOR";

export interface FullBodyPreviewDiagnostics {
  deviceLabel: string | null;
  readyState: number;
  videoWidth: number;
  videoHeight: number;
  streamActive: boolean;
  videoTrackReadyState: MediaStreamTrackState | "unavailable";
  analysisLoopRunning: boolean;
  detectCallsPerSecond: number;
  poseDetected: boolean;
  landmarkCount: number;
  visibleJointCount: number;
  averageVisibility: number | null;
  lastDetectionTimestamp: number | null;
  error: string | null;
  quality: FullBodyPreviewQuality;
  shouldersVisible: JointVisibilityState;
  hipsVisible: JointVisibilityState;
  kneesVisible: JointVisibilityState;
  anklesVisible: JointVisibilityState;
  feetVisible: JointVisibilityState;
}

export type AnalysisPreviewListener = (
  landmarks: AnalysisDebugLandmarks
) => void;

import { PhotoEvidence, type SourceFrame } from "../PhotoEvidence";

export class BehaviorTrackingManager {
  readonly photos = new PhotoEvidence();
  private headImage?: SourceFrame;
  private trunkImage?: SourceFrame;
  private bodyImage?: SourceFrame;

  private releaseFrames(): void {
    this.headImage = this.trunkImage = this.bodyImage = undefined;
  }
  private latestHands: HandDetection[] = [];
  private latestHeadOrientation: HeadOrientation | null = null;
  private latestVision: VisionMetrics = { face: null, body: null };
  private readonly handExtractor = new HandFeatureExtractor();
  private handError: string | null = null;
  private readonly orientationExtractor: OrientationFeatureExtractor;
  private readonly headExtractor: HeadFeatureExtractor;
  private readonly trunkExtractor: TrunkFeatureExtractor;
  private readonly fullBodyExtractor: FullBodyFeatureExtractor;
  private readonly movementExtractor: MovementFeatureExtractor;
  private state: AnalysisSystemState = "idle";
  private analysisGeneration = 0;
  private animationFrameId: number | null = null;
  private previewAnimationFrameId: number | null = null;
  private previewGeneration = 0;
  private previewActive = false;
  private previewListener: AnalysisPreviewListener | null = null;
  private previewPreferredRole: PhysicalCameraRole = "upper-body";
  private analysisPreferredRole: PhysicalCameraRole = "upper-body";
  private lastPreviewUpperAt = 0;
  private lastPreviewFullBodyAt = 0;
  private lastPreviewErrorAt = 0;
  private lastUpperAnalysisAt = 0;
  private lastFullBodyAnalysisAt = 0;
  private bodyPending: number | null = null;
  private modelFrames = {face:0, shoulders:0, hands:0};
  private modelRates = {faceFps:0, shoulderFps:0, handFps:0};
  private lastStorageSampleAt = 0;
  private lastObservedTrial = "";
  private lastSampledTrial = "";
  private latestHeadAt: number | null = null;
  private latestTrunkAt: number | null = null;
  private latestBodyAt: number | null = null;
  private upperSource: MediaProvider | null = null;
  private bodyTime = -1;
  private bodyProgress = 0;
  private bodyRecovery = -Infinity;
  private bodySource: MediaProvider | null = null;
  private latestHead: HeadBehaviorFeatures = unavailableHeadFeatures();
  private latestTrunk: TrunkBehaviorFeatures = unavailableTrunkFeatures();
  private latestFullBody: FullBodyBehaviorFeatures = unavailableFullBodyFeatures();
  private latestMovement: MovementBehaviorFeatures = unavailableMovementFeatures();
  private latestUpperPoseDebug: LandmarkPoint[] | null = null;
  private latestUpperFaceDebug: LandmarkPoint[] | null = null;
  private latestFullBodyPoseDebug: LandmarkPoint[] | null = null;
  private latestFullBodyDiagnostics: FullBodyPreviewDiagnostics =
    unavailableFullBodyDiagnostics();
  private fullBodyDetectCallsInWindow = 0;
  private fullBodyDiagnosticsWindowStartedAt = 0;
  private fullBodyDetectCallsPerSecond = 0;
  private upperFrameCount = 0;
  private lastUpperVideoTime = -1;
  private lastUpperProgressAt = 0;
  private lastUpperRecoveryAt = -Infinity;
  private fullBodyFrameCount = 0;
  private fpsWindowStartedAt = performance.now();
  private upperAnalysisFps = 0;
  private fullBodyAnalysisFps = 0;
  private lastAnalysisErrorAt = 0;
  private readonly respondedDistractors = new Set<string>();
  private renderFpsProvider: (() => number | null) | null = null;
  private readonly config: AnalysisConfig;
  private readonly cameraManager: CameraManager;
  private readonly mediaPipeManager: MediaPipeManager;
  private readonly dataSyncManager: Pick<DataSyncManager, "start" | "recordFeatures" | "recordBehaviorEvent">;
  private readonly activityContext: ActivityContextAdapter;

  constructor(
    config: AnalysisConfig,
    cameraManager: CameraManager,
    mediaPipeManager: MediaPipeManager,
    dataSyncManager: Pick<DataSyncManager, "start" | "recordFeatures" | "recordBehaviorEvent">,
    activityContext: ActivityContextAdapter
  ) {
    this.config = config;
    this.cameraManager = cameraManager;
    this.mediaPipeManager = mediaPipeManager;
    this.dataSyncManager = dataSyncManager;
    this.activityContext = activityContext;
    this.orientationExtractor = new OrientationFeatureExtractor(
      config.experimentalThresholds.orientationDeviationDegrees
    );
    this.headExtractor = new HeadFeatureExtractor(
      config.experimentalThresholds.headTurnDegrees
    );
    this.trunkExtractor = new TrunkFeatureExtractor(
      config.mediaPipe.minimumVisibility,
      config.experimentalThresholds.postureChangeNormalized
    );
    this.fullBodyExtractor = new FullBodyFeatureExtractor(
      config.mediaPipe.minimumVisibility,
      config.experimentalThresholds.largeMovementNormalized
    );
    this.movementExtractor = new MovementFeatureExtractor(
      config.experimentalThresholds.largeMovementNormalized
    );
  }

  setRenderFpsProvider(provider: () => number | null): void {
    this.renderFpsProvider = provider;
  }

  async startCameraPreview(listener: AnalysisPreviewListener): Promise<void> {
    const generation = this.previewGeneration + 1;

    this.previewGeneration = generation;
    this.previewActive = false;
    this.cancelPreviewAnimationFrame();
    this.previewListener = listener;
    await this.mediaPipeManager.initialize();

    if (generation !== this.previewGeneration || !this.previewListener) {
      return;
    }

    this.previewActive = true;
    this.previewPreferredRole = "upper-body";
    this.lastPreviewUpperAt = 0;
    this.lastPreviewFullBodyAt = 0;
    this.resetFullBodyDiagnosticsWindow();
    this.schedulePreviewFrame();
  }

  stopCameraPreview(): void {
    this.previewGeneration += 1;
    this.previewActive = false;
    this.cancelPreviewAnimationFrame();
    this.previewListener = null;
    this.latestUpperPoseDebug = null;
    this.latestUpperFaceDebug = null;
    this.latestFullBodyPoseDebug = null;
    this.latestFullBodyDiagnostics = unavailableFullBodyDiagnostics();
    this.latestHands = [];
    this.latestHeadOrientation = null;
  }

  async checkCameraPosition(sampleCount = 8): Promise<CameraQualityReport> {
    const resumePreview = this.suspendCameraPreview();

    try {
      await this.mediaPipeManager.initialize();
      const upperVideo = this.cameraManager.getVideoElement("upper-body");
      const fullBodyVideo = this.cameraManager.getVideoElement("full-body");
      let upperAdequateFrames = 0;


      const regions = [
        ["hombros",11,12],["codos",13,14],["muñecas",15,16],["caderas",23,24],
        ["rodillas",25,26],["tobillos",27,28],["pies",31,32]
      ] as const;
      const missed = new Set<string>();
      let fullBodyAdequateFrames = 0;
      let upperAvailableFrames = 0;
      let fullBodyAvailableFrames = 0;
      let handChecks = 0;
      let visibleHands = 0;
      let leftHands = 0;
      let rightHands = 0;
      let leftShoulders = 0;
      let rightShoulders = 0;
      let partialWrists = 0;
      let previousSampleAt = -Infinity;
      let upperVideoTime = -1;
      let fullVideoTime = -1;
      const generation = this.previewGeneration;

      for (let index = 0; index < sampleCount; index += 1) {
        while (performance.now() - previousSampleAt < 1000 / this.config.mediaPipe.upperAnalysisFps) {
          if (generation !== this.previewGeneration) throw new Error("Prueba de cámaras cancelada.");
          await nextAnimationFrame();
        }
        if (generation !== this.previewGeneration) throw new Error("Prueba de cámaras cancelada.");
        previousSampleAt = performance.now();
        if (isVideoReadyForAnalysis(upperVideo) && upperVideo.currentTime !== upperVideoTime) {
          upperVideoTime = upperVideo.currentTime;
          const upper = await this.mediaPipeManager.analyzeUpperBody(
            upperVideo,
            performance.now()
          );
          if (generation !== this.previewGeneration) throw new Error("Prueba de cámaras cancelada.");
          this.latestUpperPoseDebug = upper.poseLandmarks;
          this.latestUpperFaceDebug = upper.faceLandmarks;
          upperAvailableFrames += 1;
          const threshold = this.config.mediaPipe.minimumVisibility;
          if (isUsableLandmark(upper.poseLandmarks?.[11],threshold)) leftShoulders++;
          if (isUsableLandmark(upper.poseLandmarks?.[12],threshold)) rightShoulders++;
          if (
            upper.faceDetected &&
            upper.poseLandmarks &&
            (upper.poseQuality ?? upper.quality) === "good" &&
            upper.quality !== "unavailable"
          ) {
            upperAdequateFrames += 1;

          }
        }

        if (isVideoReadyForAnalysis(fullBodyVideo) && fullBodyVideo.currentTime !== fullVideoTime) {
          fullVideoTime = fullBodyVideo.currentTime;
          const timestamp = performance.now();
          const fullBody = await this.mediaPipeManager.analyzeFullBody(
            fullBodyVideo,
            timestamp
          );
          if (generation !== this.previewGeneration) throw new Error("Prueba de cámaras cancelada.");
          this.latestFullBodyPoseDebug = fullBody.poseLandmarks;
          this.recordFullBodyDiagnostics(fullBody, fullBodyVideo, timestamp);
          if (fullBody.handsUpdated) {
            handChecks++;
            if (fullBody.hands?.some(h=>h.side==="left")) leftHands++;
            if (fullBody.hands?.some(h=>h.side==="right")) rightHands++;
            if ((fullBody.hands?.length ?? 0) > 0) visibleHands++;
          }
          if (fullBody.poseUpdated !== false) {
            fullBodyAvailableFrames += 1;
            if (fullBody.requiredLandmarksVisible) fullBodyAdequateFrames += 1;
            else {
              const missing = regions.filter(([,left,right]) =>
                ![left,right].every(id => isUsableLandmark(fullBody.poseLandmarks?.[id], this.config.mediaPipe.minimumVisibility)));
              if (missing.length === 1 && missing[0]![1] === 15) {
                partialWrists++;
                fullBodyAdequateFrames++;
              } else {
                for (const [name] of missing) missed.add(name);
              }
            }
          }
        }

        await nextAnimationFrame();
      }

      const upperRatio =
        upperAvailableFrames > 0
          ? upperAdequateFrames / upperAvailableFrames
          : 0;
      const fullRatio =
        fullBodyAvailableFrames > 0
          ? fullBodyAdequateFrames / fullBodyAvailableFrames
          : 0;
      const upperAdequate = upperRatio >= 0.85 && upperAvailableFrames >= Math.max(1, Math.ceil(sampleCount / 2));
      const fullAdequate = fullRatio >= 0.85 && fullBodyAvailableFrames >= Math.max(1, Math.floor(sampleCount / 2));

      return {
        hands: { visible: visibleHands, frames: handChecks },
        upperBody: {
          adequate: upperAdequate,
          message:
            upperAdequate
              ? "Rostro y hombros visibles. Puede calibrar."
              : "Compruebe rostro y hombros. " + (upperAvailableFrames
                ? "Hombro izquierdo " + leftShoulders + "/" + upperAvailableFrames + " · derecho " + rightShoulders + "/" + upperAvailableFrames + ". Centre el torso y deje margen a ambos lados."
                : "Sin imágenes nuevas. Revise la cámara."),
          quality: upperAdequate ? qualityFromRatio(upperRatio, true) : upperAvailableFrames > 0 ? "low" : "unavailable"
        },
        fullBody: {
          adequate: fullAdequate,
          message:
            fullAdequate
              ? (partialWrists ? "Postura con muñecas parcialmente ocultas en " : "Cuerpo completo en ") + `${fullBodyAdequateFrames} de ${fullBodyAvailableFrames} lecturas de postura. ` +
                (handChecks ? `Al menos una mano en ${visibleHands} de ${handChecks} lecturas. Izquierda ${leftHands}, derecha ${rightHands}.${leftHands && rightHands ? "" : " Compruebe que las dos muñecas y las palmas se vean sobre la mesa antes de utilizar los controles."}` : "Manos sin verificar.")
              : fullBodyAvailableFrames < Math.max(1, Math.floor(sampleCount / 2))
                ? "CAM2 no entregó suficientes lecturas nuevas. Compruebe el video de DroidCam y repita."
                : `CAM2 detectó el cuerpo completo en ${fullBodyAdequateFrames} de ${fullBodyAvailableFrames} lecturas. Revise ${[...missed].join(", ") || "el encuadre"}. Aleje la cámara y evite que la mesa oculte las piernas.`,
          quality: fullAdequate ? qualityFromRatio(fullRatio, true) : fullBodyAvailableFrames > 0 ? "low" : "unavailable"
        }
      };
    } finally {
      resumePreview();
    }
  }

  async calibrateHead(
    onProgress?: (progress: number) => void
  ): Promise<HeadCalibration> {
    const resumePreview = this.suspendCameraPreview();
    const generation = this.previewGeneration;

    this.state = "calibrating";
    try {
      await this.mediaPipeManager.initialize();
      const video = this.cameraManager.getVideoElement("upper-body");

      if (!isVideoReadyForAnalysis(video)) {
        throw new Error("La camara superior todavia no esta lista.");
      }

      const startedAt = performance.now();
      const collector = new HeadCalibrationCollector();
      const source = video.srcObject;
      let lastVideoTime = -1;
      let attemptedFrames = 0;
      const intervalMs =
        1000 / Math.max(1, this.config.mediaPipe.upperAnalysisFps);
      let lastSampleAt = 0;

      while (performance.now() - startedAt < this.config.calibrationDurationMs) {
        if (generation !== this.previewGeneration) throw new Error("Calibración cancelada.");
        const now = performance.now();

        if (video.srcObject !== source) throw new Error("Cambió la cámara durante la calibración. Compruebe el encuadre y repita.");
        if (now - lastSampleAt >= intervalMs && isVideoReadyForAnalysis(video) && video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          attemptedFrames++;
          const frame = await this.mediaPipeManager.analyzeUpperBody(video, now);
          if (generation !== this.previewGeneration) throw new Error("Calibración cancelada.");

          lastSampleAt = now;
          if (frame.faceDetected && frame.quality === "good") collector.add(frame.headOrientation, now);
        }

        onProgress?.(
          Math.min(
            1,
            (performance.now() - startedAt) /
              this.config.calibrationDurationMs
          )
        );
        await nextAnimationFrame();
      }

      const calibration = collector.finish(this.config.calibrationDurationMs, attemptedFrames);

      this.orientationExtractor.setCalibration(calibration);
      this.headExtractor.reset();
      this.state = "ready";
      onProgress?.(1);
      return calibration;
    } catch (error) {
      this.state = "error";
      throw error;
    } finally {
      resumePreview();
    }
  }

  start(): void {
    if (this.state === "analyzing") {
      return;
    }

    const resuming = this.state === "paused";
    this.analysisGeneration++;
    this.stopCameraPreview();
    this.mediaPipeManager.resetUpperBodyAnalysis(!resuming);
    this.mediaPipeManager.resetBodyAnalysis();
    if (!resuming) this.handExtractor.reset();
    else this.handExtractor.extract([], performance.now());
    this.latestVision = { face: null, body: null };
    this.latestHands = [];
    this.state = "analyzing";
    this.headExtractor.markUnavailable();
    this.trunkExtractor.markUnavailable();
    this.fullBodyExtractor.markUnavailable();
    this.latestHead = unavailableHeadFeatures();
    this.latestTrunk = unavailableTrunkFeatures();
    this.latestFullBody = unavailableFullBodyFeatures();
    this.latestHeadAt = this.latestTrunkAt = this.latestBodyAt = null;
    this.dataSyncManager.start();
    this.lastUpperAnalysisAt = 0;
    this.upperFrameCount = this.upperAnalysisFps = 0;
    this.lastUpperVideoTime = -1;
    this.lastUpperRecoveryAt = -Infinity;
    this.lastUpperProgressAt = performance.now();
    this.lastFullBodyAnalysisAt = 0;
    this.analysisPreferredRole = "upper-body";
    this.modelFrames = {face:0, shoulders:0, hands:0};
    this.modelRates = {faceFps:0, shoulderFps:0, handFps:0};
    this.lastStorageSampleAt = 0;
    this.lastObservedTrial = "";
    this.lastSampledTrial = "";
    this.fpsWindowStartedAt = performance.now();
    this.resetFullBodyDiagnosticsWindow();
    this.scheduleNextFrame();
  }

  pause(): void {
    if (this.state !== "analyzing") {
      return;
    }

    this.orientationExtractor.markUnavailable(performance.now());
    this.releaseFrames();
    this.state = "paused";
    this.analysisGeneration++;
    this.cancelAnimationFrame();
  }

  resume(): void {
    if (this.state === "paused") this.start();
  }

  stop(): void {
    this.releaseFrames();
    this.analysisGeneration++;
    this.stopCameraPreview();
    this.state = "stopping";
    this.cancelAnimationFrame();
    this.state = "finished";
  }

  getState(): AnalysisSystemState {
    return this.state;
  }

  getPerformance(): AnalysisPerformanceSnapshot {
    return {
      ...this.modelRates,
      upperAnalysisFps: this.upperAnalysisFps,
      fullBodyAnalysisFps: this.fullBodyAnalysisFps,
      renderFps: this.renderFpsProvider?.() ?? null
    };
  }

  getDebugLandmarks(): AnalysisDebugLandmarks {
    return {
      hands: this.latestHands,
      headOrientation: this.latestHeadOrientation,
      eyesDetected: this.latestVision.face?.eyes != null,
      handError: this.handError,
      upperPose: this.latestUpperPoseDebug,
      upperFace: this.latestUpperFaceDebug,
      fullBodyPose: this.latestFullBodyPoseDebug,
      fullBodyDiagnostics: this.latestFullBodyDiagnostics
    };
  }

  dispose(): void {
    this.stopCameraPreview();
    this.stop();
    this.orientationExtractor.reset();
    this.headExtractor.reset();
    this.trunkExtractor.reset();
    this.fullBodyExtractor.reset();
    this.movementExtractor.reset();
    this.latestUpperPoseDebug = null;
    this.latestUpperFaceDebug = null;
    this.latestFullBodyPoseDebug = null;
    this.latestFullBodyDiagnostics = unavailableFullBodyDiagnostics();
    this.latestHands = [];
    this.latestHeadOrientation = null;
    this.respondedDistractors.clear();
  }

  private scheduleNextFrame(): void {
    const generation = this.analysisGeneration;
    this.animationFrameId = window.requestAnimationFrame((timestamp) => {
      this.animationFrameId = null;
      void this.processFrame(timestamp, generation).finally(() => {
        if (this.state === "analyzing" && generation === this.analysisGeneration) this.scheduleNextFrame();
      });
    });
  }

  private schedulePreviewFrame(): void {
    if (!this.previewActive) {
      return;
    }

    const generation = this.previewGeneration;
    this.previewAnimationFrameId = window.requestAnimationFrame((timestamp) => {
      this.previewAnimationFrameId = null;
      void this.processPreviewFrame(timestamp, generation).finally(() => {
        if (this.previewActive && generation === this.previewGeneration) this.schedulePreviewFrame();
      });
    });
  }

  private async processPreviewFrame(timestampMs: number, generation: number): Promise<void> {
    const fresh={face:false,shoulders:false,body:false,hands:false,blinks:0};
    try {
      const upperInterval =
        1000 / Math.max(1, 2 * this.config.mediaPipe.upperAnalysisFps);
      const fullBodyInterval =
        1000 / Math.max(1, 2 * this.config.mediaPipe.fullBodyAnalysisFps);
      const upperDue =
        timestampMs - this.lastPreviewUpperAt >= upperInterval;
      const fullBodyDue =
        timestampMs - this.lastPreviewFullBodyAt >= fullBodyInterval;
      const selectedRole = selectAnalysisRole(
        upperDue,
        fullBodyDue,
        this.previewPreferredRole
      );

      if (selectedRole === "upper-body") {
        const video = this.cameraManager.getVideoElement("upper-body");

        this.lastPreviewUpperAt = timestampMs;
        this.previewPreferredRole = "full-body";
        if (video.srcObject) {
          const frame = await this.mediaPipeManager.analyzeUpperBodyStaggered(
            video,
            timestampMs,
            true
          );
          if (!this.previewActive || generation !== this.previewGeneration) return;
          fresh.face=frame.faceUpdated;
          fresh.shoulders=frame.poseUpdated;
          fresh.blinks=frame.blinkEvents?.length ?? 0;
          this.latestUpperPoseDebug = frame.poseLandmarks;
          this.latestUpperFaceDebug = frame.faceLandmarks;
          this.latestHeadOrientation = frame.headOrientation;
          this.latestVision.face = { source: "face-camera", timestampMs, eyes: frame.eyes ?? null };
        } else {
          this.latestUpperPoseDebug = null;
          this.latestUpperFaceDebug = null;
          this.latestVision.face = null;
          this.latestHeadOrientation = null;
        }
      } else if (selectedRole === "full-body") {
        const video = this.cameraManager.getVideoElement("full-body");

        this.lastPreviewFullBodyAt = timestampMs;
        this.previewPreferredRole = "upper-body";
        if (video.srcObject) {
          const frame = await this.mediaPipeManager.analyzeFullBody(video, timestampMs);
          if (!this.previewActive || generation !== this.previewGeneration) return;

          fresh.body=!!frame.poseUpdated;
          fresh.hands=!!frame.handsUpdated;
          this.latestFullBodyPoseDebug = frame.poseLandmarks;
          this.latestHands = frame.hands ?? [];
          this.handError = frame.handError ?? null;
          this.recordFullBodyDiagnostics(frame, video, timestampMs);
        } else {
          this.latestFullBodyPoseDebug = null;
          this.latestHands = [];
          this.latestFullBodyDiagnostics = this.buildFullBodyDiagnostics(
            null,
            video
          );
        }
      }

      if (selectedRole) {
        this.previewListener?.({...this.getDebugLandmarks(),fresh});
      }
    } catch (error) {
      if (isVisionCancellation(error) || !this.previewActive || generation !== this.previewGeneration) return;
      if (timestampMs - this.lastPreviewErrorAt >= 5000) {
        this.lastPreviewErrorAt = timestampMs;
        console.warn("No se pudo actualizar la deteccion de camaras.", error);
      }
    }
  }

  private async processFrame(timestampMs: number, generation: number): Promise<void> {
    const context = this.activityContext.getContext(timestampMs);
    const capturedAt = new Date().toISOString();
    this.expireMeasurements(timestampMs, context);
    try {
      const renderFps = this.renderFpsProvider?.() ?? null;
      const execution = this.mediaPipeManager.getPerformanceDiagnostics?.().execution;
      const performanceFactor = execution === "main-thread-fallback" ? analysisPerformanceFactor(renderFps) : 1;
      const upperInterval =
        1000 / Math.max(1, 2 * this.config.mediaPipe.upperAnalysisFps * performanceFactor);
      const fullBodyInterval =
        1000 /
        Math.max(1, 2 * this.config.mediaPipe.fullBodyAnalysisFps * performanceFactor);
      const upperDue = timestampMs - this.lastUpperAnalysisAt >= upperInterval;
      const fullBodyDue =
        timestampMs - this.lastFullBodyAnalysisAt >= fullBodyInterval;
      const independent = execution === "worker";
      if (independent && fullBodyDue && this.bodyPending !== generation) {
        this.bodyPending = generation;
        void this.processFullBody(timestampMs, generation, context).catch(error => {
          if (!isVisionCancellation(error) && generation === this.analysisGeneration && timestampMs - this.lastAnalysisErrorAt >= 5000) {
            this.lastAnalysisErrorAt = timestampMs;
            this.recordTrackedEvent(context,"ANALYSIS_ERROR",{cameraRole:"full-body",message:"Error de análisis de CAM2"});
          }
        }).finally(() => {
          if (this.bodyPending === generation) this.bodyPending = null;
        });
      }
      const selectedRole = selectAnalysisRole(upperDue, !independent && fullBodyDue, this.analysisPreferredRole);

      if (selectedRole === "upper-body") {
        this.analysisPreferredRole = "full-body";
        await this.processUpperBody(timestampMs, generation, context);
      } else if (selectedRole === "full-body") {
        this.analysisPreferredRole = "upper-body";
        await this.processFullBody(timestampMs, generation, context);
      }

      if (generation !== this.analysisGeneration || this.state !== "analyzing") return;

    } catch (error) {
      if (isVisionCancellation(error) || generation !== this.analysisGeneration || this.state !== "analyzing") return;
      if (timestampMs - this.lastAnalysisErrorAt >= 5000) {
        this.lastAnalysisErrorAt = timestampMs;
        this.dataSyncManager.recordBehaviorEvent("ANALYSIS_ERROR", {
          message: error instanceof Error ? error.message : "Error de analisis"
        }, context.elapsedSessionTimeMs, context);
      }
    }
    if (generation !== this.analysisGeneration || this.state !== "analyzing") return;
    const storageInterval = 1000 / Math.max(1, this.config.storageSampleFps);
    const scheduled = timestampMs - this.lastStorageSampleAt >= storageInterval;
    const trialKey = context.activityState === "running-block" && context.globalTrialNumber != null
      ? JSON.stringify([context.scenarioId,context.attemptId,context.blockNumber,context.globalTrialNumber]) : "";
    const firstObservation = trialKey !== "" && trialKey !== this.lastObservedTrial &&
      this.latestHeadAt === timestampMs && this.latestHead.available;
    if (firstObservation) {
      this.lastObservedTrial = trialKey;
      this.recordTrackedEvent(context, "TRIAL_FACE_OBSERVED", {globalTrialNumber: context.globalTrialNumber!});
    }
    const freshMeasurement = (this.latestHeadAt === timestampMs && this.latestHead.available) ||
      (this.latestTrunkAt === timestampMs && this.latestTrunk.available) ||
      (this.latestBodyAt === timestampMs && this.latestFullBody.available);
    const firstSample = trialKey !== "" && trialKey !== this.lastSampledTrial && freshMeasurement;
    if (scheduled || firstSample) {
      if (trialKey && freshMeasurement) this.lastSampledTrial = trialKey;
      this.lastStorageSampleAt = timestampMs;
      this.expireMeasurements(timestampMs, context);
      this.updateMovement(timestampMs);
      if (this.latestHead.available)
        this.photos.consider(context,"head",this.latestHead.movementMagnitude,this.headImage?.image,this.headImage?.sourceTime);
      if (this.latestTrunk.available)
        this.photos.consider(context,"trunk",this.latestTrunk.movementMagnitude,this.trunkImage?.image,this.trunkImage?.sourceTime);
      if (this.latestFullBody.available)
        this.photos.consider(context,"motor",this.latestFullBody.globalMotorActivity,this.bodyImage?.image,this.bodyImage?.sourceTime);
      this.dataSyncManager.recordFeatures({ head: this.latestHead, trunk: this.latestTrunk,
        fullBody: this.latestFullBody, motorActivity: this.latestMovement,
        performance: this.getPerformance(), vision: this.latestVision }, context, capturedAt);
    }
    this.updateAnalysisFps(timestampMs);
  }

  private async processUpperBody(timestampMs: number, generation: number, context: ActivityContext): Promise<void> {
    const video = this.cameraManager.getVideoElement("upper-body");

    this.lastUpperAnalysisAt = timestampMs;
    if (this.upperSource !== video.srcObject) {
      this.upperSource = video.srcObject;
      this.lastUpperVideoTime = -1;
      this.lastUpperProgressAt = timestampMs;
      this.lastUpperRecoveryAt = -Infinity;
      this.latestHeadAt = this.latestTrunkAt = null;
      this.expireMeasurements(timestampMs, context);
    }
    if (!video.srcObject) {
      this.handleOrientationUnavailable(this.latestHeadAt ?? timestampMs, context);
      this.headExtractor.markUnavailable();
      this.trunkExtractor.markUnavailable();
      this.latestTrunk = unavailableTrunkFeatures();
      this.latestVision.face = null;
      this.latestHead = unavailableHeadFeatures();
      this.latestHeadOrientation = null;
      this.latestUpperPoseDebug = null;
      this.latestUpperFaceDebug = null;
      return;
    }

    const videoTime = video.currentTime;
    if (video.paused || videoTime === this.lastUpperVideoTime || video.readyState < 2) {
      const stalled = timestampMs - this.lastUpperProgressAt >= 2 * VISION_CONFIG.detectionTimeoutMs;
      if ((video.paused || stalled) && timestampMs - this.lastUpperRecoveryAt >= 5000) {
        this.lastUpperRecoveryAt = timestampMs;
        this.recordTrackedEvent(context, "ANALYSIS_ERROR", {
          cameraRole: "upper-body",
          message: video.paused ? "CAM1 pausada. Reanudando video." : "CAM1 sin fotogramas nuevos. Reconectando video."
        });
        if (!video.paused) {
          video.srcObject = this.upperSource;
          this.mediaPipeManager.resetUpperBodyAnalysis(false);
        }
        void video.play().catch(() => {});
      }
      return;
    }
    this.lastUpperVideoTime = videoTime;
    this.lastUpperProgressAt = timestampMs;
    let source: SourceFrame | undefined;
    const frame = await this.mediaPipeManager.analyzeUpperBodyStaggered(
      video, timestampMs, this.config.debug, image => { source = this.photos.frame(image,context); }
    );
    if (generation !== this.analysisGeneration || this.state !== "analyzing") return;
    if (this.config.debug) {
      this.latestUpperPoseDebug = frame.poseLandmarks;
      this.latestUpperFaceDebug = frame.faceLandmarks;
    }
    this.latestHeadOrientation = frame.headOrientation;
    if (frame.faceUpdated) this.latestVision.face = { source: "face-camera", timestampMs, eyes: frame.eyes ?? null };
    if (frame.poseUpdated) {
      this.trunkImage = source;
      this.latestTrunkAt = timestampMs;
      const trunk = this.trunkExtractor.extract(frame.poseLandmarks, timestampMs, frame.poseQuality ?? frame.quality, video.videoWidth / video.videoHeight);
      this.latestTrunk = { ...trunk.features, quality: trunk.features.available ? frame.poseQuality ?? frame.quality : "unavailable" };
      if (trunk.postureChangeDetected) this.recordTrackedEvent(context, "POSTURE_CHANGE");
    }
    for (const blink of frame.blinkEvents ?? []) {
      const blinkContext = { ...context, elapsedSessionTimeMs: this.activityContext.getContext(blink.timestamp).elapsedSessionTimeMs };
      this.dataSyncManager.recordBehaviorEvent("BLINK", {
        eye: blink.eye, durationMs: blink.durationMs,
        startTime: this.activityContext.getContext(blink.startTime).elapsedSessionTimeMs,
        endTime: blinkContext.elapsedSessionTimeMs
      }, blinkContext.elapsedSessionTimeMs, blinkContext);
    }
    if (frame.faceUpdated && frame.eyes) this.modelFrames.face++;
    if (frame.poseUpdated && frame.poseLandmarks) this.modelFrames.shoulders++;
    if (frame.faceUpdated || frame.poseUpdated) this.upperFrameCount += 1;

    if (frame.faceUpdated) {
      this.headImage = source;
      this.latestHeadAt = timestampMs;
      const orientation = frame.headOrientation
        ? this.orientationExtractor.extract(frame.headOrientation, timestampMs)
        : null;

      if (!frame.headOrientation) {
        this.handleOrientationUnavailable(timestampMs, context);
      }
      const head = this.headExtractor.extract(
        frame.headOrientation,
        orientation,
        timestampMs,
        frame.quality
      );

      this.latestHead = head.features;

      if (head.headTurnDetected) {
        this.recordTrackedEvent(context, "HEAD_TURN");
      }

      if (orientation?.offTaskStarted) {
        this.recordTrackedEvent(context, "OFF_TASK_ORIENTATION_START");

        if (
          context.distractorActive &&
          context.distractorStartedAtElapsedMs !== null &&
          context.distractorId !== null
        ) {
          const responseKey = `${context.scenarioId ?? "none"}:${context.distractorId}:${context.distractorStartedAtElapsedMs}`;

          if (!this.respondedDistractors.has(responseKey)) {
            this.respondedDistractors.add(responseKey);
            this.recordTrackedEvent(context,
              "DISTRACTOR_ORIENTATION_RESPONSE",
              {
                distractorId: context.distractorId,
                distractorType: context.distractorType,
                latencyMs:
                  context.elapsedSessionTimeMs -
                  context.distractorStartedAtElapsedMs
              }
            );
          }
        }
      }

      if (orientation?.offTaskEnded) {
        this.recordTrackedEvent(context, "OFF_TASK_ORIENTATION_END", {
          durationMs: orientation.completedEpisodeDurationMs
        });
        this.recordTrackedEvent(context, "RETURN_TO_TASK", {
          latencyMs: orientation.completedEpisodeDurationMs
        });
      }
    }

  }

  private async processFullBody(timestampMs: number, generation: number, context: ActivityContext): Promise<void> {
    const video = this.cameraManager.getVideoElement("full-body");

    this.lastFullBodyAnalysisAt = timestampMs;
    if (this.bodySource !== video.srcObject) {
      this.bodySource = video.srcObject;
      this.bodyTime = -1;
      this.bodyProgress = timestampMs;
      this.bodyRecovery = -Infinity;
      this.latestBodyAt = null;
      this.fullBodyExtractor.markUnavailable();
      this.latestFullBody = unavailableFullBodyFeatures();
      this.latestVision.body = null;
      this.latestHands = [];
      this.handExtractor.extract([], timestampMs);
    }
    if (!video.srcObject) {
      this.fullBodyExtractor.markUnavailable();
      this.latestVision.body = null;
      this.latestHands = [];
      this.handExtractor.extract([], timestampMs);
      this.latestFullBody = unavailableFullBodyFeatures();
      this.latestFullBodyPoseDebug = null;
      this.latestFullBodyDiagnostics = this.buildFullBodyDiagnostics(null, video);
      return;
    }

    if (video.paused || video.readyState < 2 || this.bodyTime === video.currentTime) {
      const stalled = timestampMs - this.bodyProgress >= 2 * VISION_CONFIG.detectionTimeoutMs;
      if ((video.paused || stalled) && timestampMs - this.bodyRecovery >= 5000) {
        this.bodyRecovery = timestampMs;
        this.recordTrackedEvent(context, "ANALYSIS_ERROR", {
          cameraRole: "full-body", message: "CAM2 sin imágenes nuevas. Reanudando video."
        });
        if (!video.paused) video.srcObject = this.bodySource;
        this.mediaPipeManager.resetBodyAnalysis();
        void video.play().catch(() => {});
      }
      return;
    }
    this.bodyTime = video.currentTime;
    this.bodyProgress = timestampMs;
    let source: SourceFrame | undefined;
    const frame = await this.mediaPipeManager.analyzeFullBody(video, timestampMs,
      image => { source = this.photos.frame(image,context); });
    if (generation !== this.analysisGeneration || this.state !== "analyzing") return;
    this.latestHands = frame.hands ?? [];
    this.handError = frame.handError ?? null;
    const axis = calculateBodyAxis(frame.poseLandmarks, this.config.mediaPipe.minimumVisibility,
      video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 1);
    if (frame.handsUpdated && frame.handsTimestampMs === timestampMs) this.modelFrames.hands++;
    const hands = frame.handsUpdated !== false || this.latestHands.length === 0
      ? this.handExtractor.extract(this.latestHands, frame.handsTimestampMs ?? timestampMs)
      : this.latestVision.body?.hands ?? [];
    this.latestVision.body = { source: "body-camera", timestampMs,
      poseTimestampMs: frame.diagnostics.detectionTimestampMs,
      handsTimestampMs: frame.handsTimestampMs ?? null, hands,
      torsoLateralTiltDegrees: axis.torsoLateralTiltDegrees };
    this.recordFullBodyDiagnostics(frame, video, timestampMs);
    if (this.config.debug) {
      this.latestFullBodyPoseDebug = frame.poseLandmarks;
    }
    if (frame.poseUpdated === false) return;
    this.bodyImage = source;
    this.latestBodyAt = timestampMs;
    const fullBody = this.fullBodyExtractor.extract(
      frame.poseLandmarks,
      frame.quality,
      video.videoWidth / video.videoHeight
    );

    this.latestFullBody = fullBody.features;
    this.fullBodyFrameCount += 1;

    if (fullBody.largeMovementDetected) {
      this.recordTrackedEvent(context, "LARGE_BODY_MOVEMENT");
    }
  }

  private recordTrackedEvent(context: ActivityContext, type: BehaviorEventType, details?: BehaviorEvent["details"]): void {
    this.dataSyncManager.recordBehaviorEvent(type, details, context.elapsedSessionTimeMs, context);
  }

  private expireMeasurements(timestampMs: number, context: ActivityContext): void {
    const stale = (time: number | null) => time === null || timestampMs - time > VISION_CONFIG.detectionTimeoutMs;
    if (stale(this.latestHeadAt)) {
      this.headImage = undefined;
      this.handleOrientationUnavailable(this.latestHeadAt ?? timestampMs, context);
      this.headExtractor.markUnavailable();
      this.latestHead = unavailableHeadFeatures();
      this.latestHeadOrientation = null;
      this.latestVision.face = null;
    }
    if (stale(this.latestTrunkAt)) {
      this.trunkImage = undefined;
      this.trunkExtractor.markUnavailable();
      this.latestTrunk = unavailableTrunkFeatures();
    }
    if (stale(this.latestBodyAt)) {
      this.bodyImage = undefined;
      this.fullBodyExtractor.markUnavailable();
      this.latestFullBody = unavailableFullBodyFeatures();
    }
    if (this.latestVision.body) {
      const body = this.latestVision.body;
      if (stale(body.poseTimestampMs)) body.torsoLateralTiltDegrees = null;
      if (stale(body.handsTimestampMs)) {
        body.hands = [];
        this.latestHands = [];
        this.handExtractor.extract([], timestampMs);
      }
    }
  }

  private handleOrientationUnavailable(timestampMs: number, context: ActivityContext): void {
    const completedEpisodeDurationMs =
      this.orientationExtractor.markUnavailable(timestampMs);

    if (completedEpisodeDurationMs === null) {
      return;
    }

    this.recordTrackedEvent(context, "OFF_TASK_ORIENTATION_END", {
      durationMs: completedEpisodeDurationMs,
      message: "Episodio cerrado al perderse la deteccion facial."
    });
  }

  private updateMovement(timestampMs: number): void {
    const movement = this.movementExtractor.extract(
      this.latestTrunk,
      this.latestFullBody,
      timestampMs
    );

    this.latestMovement = movement.features;
  }

  private recordFullBodyDiagnostics(
    frame: FullBodyAnalysisFrame,
    video: HTMLVideoElement,
    timestampMs: number
  ): void {
    if (frame.diagnostics.detectionAttempted) {
      this.fullBodyDetectCallsInWindow += 1;
    }

    if (this.fullBodyDiagnosticsWindowStartedAt <= 0) {
      this.fullBodyDiagnosticsWindowStartedAt = timestampMs;
    }

    const elapsed = timestampMs - this.fullBodyDiagnosticsWindowStartedAt;
    const completedWindow = elapsed >= 1000;

    if (completedWindow) {
      this.fullBodyDetectCallsPerSecond =
        (this.fullBodyDetectCallsInWindow * 1000) / elapsed;
      this.fullBodyDetectCallsInWindow = 0;
      this.fullBodyDiagnosticsWindowStartedAt = timestampMs;
    }

    this.latestFullBodyDiagnostics = this.buildFullBodyDiagnostics(frame, video);

    if (this.config.debug && completedWindow) {
      const diagnostics = this.latestFullBodyDiagnostics;

      console.info("[CAM2]", {
        device: diagnostics.deviceLabel,
        resolution: `${diagnostics.videoWidth}x${diagnostics.videoHeight}`,
        readyState: diagnostics.readyState,
        stream: diagnostics.streamActive ? "active" : "inactive",
        videoTrackReadyState: diagnostics.videoTrackReadyState,
        analysisLoopRunning: diagnostics.analysisLoopRunning,
        detectCallsPerSecond: roundDebugValue(
          diagnostics.detectCallsPerSecond
        ),
        poseDetected: diagnostics.poseDetected,
        landmarkCount: diagnostics.landmarkCount,
        averageVisibility: roundDebugValue(diagnostics.averageVisibility),
        lastDetectionTimestamp: diagnostics.lastDetectionTimestamp,
        shouldersVisible: diagnostics.shouldersVisible,
        hipsVisible: diagnostics.hipsVisible,
        kneesVisible: diagnostics.kneesVisible,
        anklesVisible: diagnostics.anklesVisible,
        feetVisible: diagnostics.feetVisible,
        quality: diagnostics.quality,
        error: diagnostics.error
      });
    }
  }

  private buildFullBodyDiagnostics(
    frame: FullBodyAnalysisFrame | null,
    video: HTMLVideoElement
  ): FullBodyPreviewDiagnostics {
    const status = this.cameraManager.getStatus();
    const selectedDeviceId = status.fullBody.selectedDeviceId;
    const deviceLabel =
      status.devices.find((device) => device.deviceId === selectedDeviceId)
        ?.label ?? null;
    const stream = video.srcObject as MediaStream | null;
    const videoTrack = stream?.getVideoTracks()[0];
    const landmarks = frame?.poseLandmarks ?? null;
    const shouldersVisible = jointVisibilityState(
      landmarks,
      [POSE_LANDMARK.leftShoulder, POSE_LANDMARK.rightShoulder],
      this.config.mediaPipe.minimumVisibility
    );
    const hipsVisible = jointVisibilityState(
      landmarks,
      [POSE_LANDMARK.leftHip, POSE_LANDMARK.rightHip],
      this.config.mediaPipe.minimumVisibility
    );
    const kneesVisible = jointVisibilityState(
      landmarks,
      [POSE_LANDMARK.leftKnee, POSE_LANDMARK.rightKnee],
      this.config.mediaPipe.minimumVisibility
    );
    const anklesVisible = jointVisibilityState(
      landmarks,
      [POSE_LANDMARK.leftAnkle, POSE_LANDMARK.rightAnkle],
      this.config.mediaPipe.minimumVisibility
    );
    const feetVisible = jointVisibilityState(
      landmarks,
      [POSE_LANDMARK.leftFootIndex, POSE_LANDMARK.rightFootIndex],
      this.config.mediaPipe.minimumVisibility
    );
    const visibleJointCount =
      landmarks?.filter(
        (landmark) =>
          Number.isFinite(landmark.visibility) &&
          landmark.visibility >= this.config.mediaPipe.minimumVisibility
      ).length ?? 0;

    return {
      deviceLabel,
      readyState: video.readyState,
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      streamActive: stream?.active ?? false,
      videoTrackReadyState: videoTrack?.readyState ?? "unavailable",
      analysisLoopRunning:
        this.previewActive || this.state === "analyzing",
      detectCallsPerSecond: this.fullBodyDetectCallsPerSecond,
      poseDetected: frame?.diagnostics.poseDetected ?? false,
      landmarkCount: frame?.diagnostics.landmarkCount ?? 0,
      visibleJointCount,
      averageVisibility: frame?.diagnostics.averageVisibility ?? null,
      lastDetectionTimestamp:
        frame?.diagnostics.detectionTimestampMs ?? null,
      error: frame?.diagnostics.error ?? null,
      quality: fullBodyPreviewQuality(
        frame?.diagnostics.poseDetected ?? false,
        visibleJointCount,
        frame?.requiredLandmarksVisible ?? false
      ),
      shouldersVisible,
      hipsVisible,
      kneesVisible,
      anklesVisible,
      feetVisible
    };
  }

  private resetFullBodyDiagnosticsWindow(): void {
    this.fullBodyDetectCallsInWindow = 0;
    this.fullBodyDiagnosticsWindowStartedAt = 0;
    this.fullBodyDetectCallsPerSecond = 0;
  }

  private updateAnalysisFps(timestampMs: number): void {
    const elapsed = timestampMs - this.fpsWindowStartedAt;

    if (elapsed < 1000) {
      return;
    }

    this.modelRates = {
      faceFps: this.modelFrames.face * 1000 / elapsed,
      shoulderFps: this.modelFrames.shoulders * 1000 / elapsed,
      handFps: this.modelFrames.hands * 1000 / elapsed
    };
    this.modelFrames = {face:0, shoulders:0, hands:0};
    this.upperAnalysisFps = (this.upperFrameCount * 1000) / elapsed;
    this.fullBodyAnalysisFps = (this.fullBodyFrameCount * 1000) / elapsed;
    this.upperFrameCount = 0;
    this.fullBodyFrameCount = 0;
    this.fpsWindowStartedAt = timestampMs;
  }

  private cancelAnimationFrame(): void {
    if (this.animationFrameId !== null) {
      window.cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  private cancelPreviewAnimationFrame(): void {
    if (this.previewAnimationFrameId !== null) {
      window.cancelAnimationFrame(this.previewAnimationFrameId);
      this.previewAnimationFrameId = null;
    }
  }

  private suspendCameraPreview(): () => void {
    const shouldResume = this.previewActive && this.previewListener !== null;
    const generation = ++this.previewGeneration;

    if (shouldResume) {
      this.previewActive = false;
      this.cancelPreviewAnimationFrame();
    }

    return () => {
      if (
        !shouldResume ||
        generation !== this.previewGeneration ||
        !this.previewListener ||
        this.state === "analyzing"
      ) {
        return;
      }

      this.previewActive = true;
      this.previewPreferredRole = "upper-body";
      this.lastPreviewUpperAt = 0;
      this.lastPreviewFullBodyAt = 0;
      this.resetFullBodyDiagnosticsWindow();
      this.schedulePreviewFrame();
    };
  }
}

export function selectAnalysisRole(
  upperDue: boolean,
  fullBodyDue: boolean,
  preferredRole: PhysicalCameraRole
): PhysicalCameraRole | null {
  if (upperDue && fullBodyDue) {
    return preferredRole;
  }

  if (upperDue) {
    return "upper-body";
  }

  return fullBodyDue ? "full-body" : null;
}

export function analysisPerformanceFactor(renderFps: number | null): number {
  if (renderFps === null || renderFps >= 50) {
    return 1;
  }

  if (renderFps >= 40) {
    return 0.75;
  }

  if (renderFps >= 28) {
    return 0.5;
  }

  return 0.33;
}

function unavailableFullBodyDiagnostics(): FullBodyPreviewDiagnostics {
  return {
    deviceLabel: null,
    readyState: 0,
    videoWidth: 0,
    videoHeight: 0,
    streamActive: false,
    videoTrackReadyState: "unavailable",
    analysisLoopRunning: false,
    detectCallsPerSecond: 0,
    poseDetected: false,
    landmarkCount: 0,
    visibleJointCount: 0,
    averageVisibility: null,
    lastDetectionTimestamp: null,
    error: null,
    quality: "POOR",
    shouldersVisible: "not-visible",
    hipsVisible: "not-visible",
    kneesVisible: "not-visible",
    anklesVisible: "not-visible",
    feetVisible: "not-visible"
  };
}

function jointVisibilityState(
  landmarks: LandmarkPoint[] | null,
  indices: readonly number[],
  minimumVisibility: number
): JointVisibilityState {
  if (!landmarks) {
    return "not-visible";
  }

  const visibleCount = indices.filter((index) => {
    const landmark = landmarks[index];

    return isUsableLandmark(landmark, minimumVisibility);
  }).length;

  if (visibleCount === indices.length) {
    return "visible";
  }

  return visibleCount > 0 ? "partial" : "not-visible";
}

function fullBodyPreviewQuality(
  poseDetected: boolean,
  visibleJointCount: number,
  requiredLandmarksVisible: boolean
): FullBodyPreviewQuality {
  if (
    poseDetected &&
    requiredLandmarksVisible
  ) {
    return "GOOD";
  }

  return poseDetected && visibleJointCount >= 6 ? "PARTIAL" : "POOR";
}

function roundDebugValue(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100) / 100;
}

function isVideoReadyForAnalysis(video: HTMLVideoElement): boolean {
  return Boolean(
    video.srcObject &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0 &&
      video.videoHeight > 0
  );
}

function qualityFromRatio(
  ratio: number,
  cameraAvailable: boolean
): CameraPositionQuality["quality"] {
  if (!cameraAvailable) {
    return "unavailable";
  }

  if (ratio >= 0.85) {
    return "good";
  }

  return ratio >= 0.6 ? "fair" : "low";
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}
