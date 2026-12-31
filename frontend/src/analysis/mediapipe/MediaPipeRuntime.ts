import type { VisionVideo } from "./VisionVideo";
import { FilesetResolver } from "@mediapipe/tasks-vision";

import { ANALYSIS_CONFIG, VISION_CONFIG } from "../config/AnalysisConfig";
import { HandAnalysisService } from "./HandAnalysisService";
import type { HandDetection } from "../types/AnalysisTypes";
import type { AnalysisConfig } from "../config/AnalysisConfig";
import type {
  FullBodyAnalysisFrame,
  UpperBodyAnalysisFrame
} from "../types/AnalysisTypes";
import {
  FaceAnalysisService,
  type FaceAnalysisFrame
} from "./FaceAnalysisService";
import {
  POSE_LANDMARK,
  PoseAnalysisService,
  type PoseAnalysisResult
} from "./PoseAnalysisService";

const FULL_BODY_INDICES = [
  POSE_LANDMARK.leftShoulder,
  POSE_LANDMARK.rightShoulder,
  POSE_LANDMARK.leftElbow,
  POSE_LANDMARK.rightElbow,
  POSE_LANDMARK.leftWrist,
  POSE_LANDMARK.rightWrist,
  POSE_LANDMARK.leftHip,
  POSE_LANDMARK.rightHip,
  POSE_LANDMARK.leftKnee,
  POSE_LANDMARK.rightKnee,
  POSE_LANDMARK.leftAnkle,
  POSE_LANDMARK.rightAnkle,
  POSE_LANDMARK.leftFootIndex,
  POSE_LANDMARK.rightFootIndex
];

export class MediaPipeRuntime {
  private readonly faceService = new FaceAnalysisService();
  private readonly handService = new HandAnalysisService();
  private readonly upperPoseService: PoseAnalysisService;
  private cachedUpperPose: PoseAnalysisResult = unavailablePoseFrame();
  private nextUpperAnalysis: "face" | "pose" = "face";
  private faceTimestamp: number | null = null;
  private lastUpperVideoTime = -1;
  private nextBodyAnalysis: "pose" | "hands" = "pose";
  private cachedBodyPose: PoseAnalysisResult = unavailablePoseFrame();
  private cachedHands: HandDetection[] = [];
  private handsTimestamp: number | null = null;
  private bodyVideoSource: object | null = null;
  private lastBodyVideoTime = -1;
  private readonly fullBodyPoseService: PoseAnalysisService;
  private initializationPromise: Promise<void> | null = null;
  private initialized = false;
  private generation = 0;
  private upperVideoSource: object | null = null;
  private cachedUpperFace: FaceAnalysisFrame = unavailableFaceFrame();
  private readonly config: AnalysisConfig;
  private readonly timings = {
    face: new TimingAccumulator(),
    upperPose: new TimingAccumulator(),
    hands: new TimingAccumulator(),
    fullBodyPose: new TimingAccumulator()
  };

  constructor(config: AnalysisConfig) {
    this.config = config;
    this.upperPoseService = new PoseAnalysisService(config.mediaPipe.minimumVisibility,
      [POSE_LANDMARK.leftShoulder, POSE_LANDMARK.rightShoulder]);
    this.fullBodyPoseService = new PoseAnalysisService(
      config.mediaPipe.minimumVisibility,
      FULL_BODY_INDICES
    );
  }

  async initialize(role?: "upper" | "body"): Promise<void> {
    if (this.initialized) {
      return;
    }

    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    const generation = this.generation;
    this.initializationPromise = this.initializeModels(generation, role);

    try {
      await this.initializationPromise;
      if (generation !== this.generation) throw new Error("Inicializaci?n de visi?n cancelada.");
      this.initialized = true;
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      this.initializationPromise = null;
    }
  }

  analyzeUpperBody(
    video: VisionVideo,
    timestampMs: number,
    includeFaceLandmarks = this.config.debug
  ): UpperBodyAnalysisFrame {
    this.ensureUpperVideoSource(video);
    if (video.currentTime === this.lastUpperVideoTime) return this.buildUpperBodyFrame(timestampMs, false, false);
    this.lastUpperVideoTime = video.currentTime;
    this.cachedUpperFace = this.measure("face", () =>
      this.faceService.analyze(video, timestampMs, includeFaceLandmarks));
    this.faceTimestamp = timestampMs;
    this.cachedUpperPose = this.measure("upperPose", () => this.upperPoseService.analyze(video, timestampMs));
    return this.buildUpperBodyFrame(timestampMs, true, true);
  }

  analyzeUpperBodyStaggered(video: VisionVideo, timestampMs: number,
    includeFaceLandmarks = this.config.debug): UpperBodyAnalysisFrame {
    this.ensureUpperVideoSource(video);
    let faceUpdated = false, poseUpdated = false;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      this.resetUpperBodyAnalysis(false);
      return this.buildUpperBodyFrame(timestampMs, true, true);
    }
    if (video.currentTime !== this.lastUpperVideoTime) {
      this.lastUpperVideoTime = video.currentTime;
      if (this.nextUpperAnalysis === "face") {
        this.cachedUpperFace = this.measure("face", () => this.faceService.analyze(video, timestampMs, includeFaceLandmarks));
        this.faceTimestamp = timestampMs;
        this.nextUpperAnalysis = "pose";
        faceUpdated = true;
      } else {
        if (this.faceTimestamp === null || timestampMs - this.faceTimestamp >= VISION_CONFIG.faceRefreshMs) {
          this.cachedUpperFace = this.measure("face", () => this.faceService.analyze(video, timestampMs, includeFaceLandmarks));
          this.faceTimestamp = timestampMs;
          faceUpdated = true;
        }
        this.cachedUpperPose = this.measure("upperPose", () => this.upperPoseService.analyze(video, timestampMs));
        this.nextUpperAnalysis = "face";
        poseUpdated = true;
      }
    }
    if (this.faceTimestamp !== null && timestampMs - this.faceTimestamp > VISION_CONFIG.detectionTimeoutMs) {
      this.cachedUpperFace = unavailableFaceFrame();
      this.faceTimestamp = null;
      this.faceService.resetTracking(false);
      faceUpdated = true;
    }
    const poseTime = this.cachedUpperPose.diagnostics.detectionTimestampMs;
    if (poseTime !== null && timestampMs - poseTime > VISION_CONFIG.detectionTimeoutMs) {
      this.cachedUpperPose = unavailablePoseFrame();
      poseUpdated = true;
    }
    return this.buildUpperBodyFrame(timestampMs, faceUpdated, poseUpdated);
  }

  resetUpperBodyAnalysis(resetMetrics = true): void {
    this.upperVideoSource = null;
    this.cachedUpperFace = unavailableFaceFrame();
    this.cachedUpperPose = unavailablePoseFrame();
    this.nextUpperAnalysis = "face";
    this.faceTimestamp = null;
    this.lastUpperVideoTime = -1;
    this.faceService.resetTracking(resetMetrics);
  }

  private buildUpperBodyFrame(timestampMs: number, faceUpdated: boolean, poseUpdated: boolean): UpperBodyAnalysisFrame {
    const face = this.cachedUpperFace;
    return { timestampMs, headOrientation: face.orientation, faceLandmarks: face.landmarks,
      faceDetected: face.landmarks !== null, faceUpdated, poseLandmarks: this.cachedUpperPose.landmarks?.slice(0, 17) ?? null,
      poseUpdated, quality: face.landmarks ? "good" : this.cachedUpperPose.quality,
      poseQuality: this.cachedUpperPose.quality,
      eyes: face.eyes ?? null, blinkEvents: faceUpdated ? face.blinkEvents ?? [] : [] };
  }

  resetBodyAnalysis(): void {
    this.bodyVideoSource = null;
    this.lastBodyVideoTime = -1;
    this.nextBodyAnalysis = "pose";
    this.cachedBodyPose = unavailablePoseFrame();
    this.cachedHands = [];
    this.handsTimestamp = null;
  }

  analyzeFullBody(video: VisionVideo, timestampMs: number): FullBodyAnalysisFrame {
    if (video.srcObject !== this.bodyVideoSource) {
      this.resetBodyAnalysis();
      this.bodyVideoSource = video.srcObject;
    }
    let poseUpdated = false, handsUpdated = false;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      this.resetBodyAnalysis();
      poseUpdated = handsUpdated = true;
    } else if (video.currentTime !== this.lastBodyVideoTime) {
      this.lastBodyVideoTime = video.currentTime;
      if (this.nextBodyAnalysis === "pose") {
        this.cachedBodyPose = this.measure("fullBodyPose", () => this.fullBodyPoseService.analyze(video, timestampMs));
        this.nextBodyAnalysis = "hands";
        poseUpdated = true;
      } else {
        const detectedAt = this.cachedBodyPose.diagnostics.detectionTimestampMs;
        const pose = detectedAt !== null && timestampMs >= detectedAt && timestampMs - detectedAt <= 250
          ? this.cachedBodyPose.landmarks : null;
        this.cachedHands = this.measure("hands", () => this.handService.analyze(video, timestampMs, pose));
        this.handsTimestamp = timestampMs;
        this.nextBodyAnalysis = "pose";
        handsUpdated = true;
      }
    }
    const poseTime = this.cachedBodyPose.diagnostics.detectionTimestampMs;
    if (poseTime !== null && timestampMs - poseTime > VISION_CONFIG.detectionTimeoutMs) {
      this.cachedBodyPose = unavailablePoseFrame();
      poseUpdated = true;
    }
    if (this.handsTimestamp !== null && timestampMs - this.handsTimestamp > VISION_CONFIG.detectionTimeoutMs) {
      this.cachedHands = [];
      this.handsTimestamp = null;
      handsUpdated = true;
    }
    const pose = this.cachedBodyPose;
    return { timestampMs, poseLandmarks: pose.landmarks, quality: pose.quality,
      requiredLandmarksVisible: pose.requiredLandmarksVisible,
      diagnostics: { ...pose.diagnostics, detectionAttempted: poseUpdated && pose.diagnostics.detectionAttempted },
      poseUpdated, handsUpdated, hands: this.cachedHands, handsTimestampMs: this.handsTimestamp,
      handError: this.handService.error };
  }

  dispose(): void {
    this.generation += 1;
    this.faceService.close();
    this.upperPoseService.close();
    this.handService.close();
    this.resetBodyAnalysis();
    this.fullBodyPoseService.close();
    this.resetUpperBodyAnalysis();
    this.initialized = false;
  }

  getPerformanceDiagnostics(): Record<string, unknown> {
    return {
      face: this.timings.face.snapshot(),
      upperPose: this.timings.upperPose.snapshot(),
      hands: this.timings.hands.snapshot(),
      fullBodyPose: this.timings.fullBodyPose.snapshot()
    };
  }

  private measure<T>(
    key: keyof MediaPipeRuntime["timings"],
    operation: () => T
  ): T {
    const startedAt = performance.now();

    try {
      return operation();
    } finally {
      this.timings[key].record(performance.now() - startedAt);
    }
  }

  private ensureUpperVideoSource(video: VisionVideo): void {
    if (this.upperVideoSource === video.srcObject) {
      return;
    }

    this.resetUpperBodyAnalysis(false);
    this.upperVideoSource = video.srcObject;
  }

  private async initializeModels(generation: number, role?: "upper" | "body"): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(
      this.config.mediaPipe.wasmBaseUrl
    );

    // Initialize one WASM/GPU task at a time; inference and model options stay unchanged.
    const detectors = [
      [this.faceService, this.config.mediaPipe.faceModelUrl],
      [this.upperPoseService, this.config.mediaPipe.upperPoseModelUrl],
      [this.handService, this.config.mediaPipe.handModelUrl ?? ANALYSIS_CONFIG.mediaPipe.handModelUrl!],
      [this.fullBodyPoseService, this.config.mediaPipe.fullBodyPoseModelUrl]
    ] as const;
    const selected = role === "upper" ? detectors.slice(0,2) : role === "body" ? detectors.slice(2) : detectors;
    for (const [detector, modelUrl] of selected) {
      if (generation !== this.generation) throw new Error("Inicialización de visión cancelada.");
      await detector.initialize(fileset, modelUrl);
    }
  }
}

class TimingAccumulator {
  private count = 0;
  private totalMs = 0;
  private maxMs = 0;
  private windowCount = 0;
  private windowStartedAt = performance.now();

  record(durationMs: number): void {
    this.count += 1;
    this.windowCount += 1;
    this.totalMs += durationMs;
    this.maxMs = Math.max(this.maxMs, durationMs);
  }

  snapshot(): Record<string, number> {
    const now = performance.now();
    const elapsedMs = Math.max(1, now - this.windowStartedAt);
    const snapshot = {
      calls: this.count,
      averageMs: roundTiming(this.count > 0 ? this.totalMs / this.count : 0),
      maxMs: roundTiming(this.maxMs),
      callsPerSecond: roundTiming((this.windowCount * 1000) / elapsedMs)
    };

    if (elapsedMs >= 1000) {
      this.windowCount = 0;
      this.windowStartedAt = now;
    }

    return snapshot;
  }
}

function roundTiming(value: number): number {
  return Math.round(value * 100) / 100;
}

function unavailableFaceFrame(): FaceAnalysisFrame {
  return {
    orientation: null,
    landmarks: null
  };
}

function unavailablePoseFrame(): PoseAnalysisResult {
  return {
    landmarks: null,
    quality: "unavailable",
    requiredLandmarksVisible: false,
    diagnostics: {
      detectionAttempted: false,
      poseDetected: false,
      landmarkCount: 0,
      averageVisibility: null,
      detectionTimestampMs: null,
      error: null
    }
  };
}
