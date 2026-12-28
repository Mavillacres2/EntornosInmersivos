import { visionImage } from "./VisionVideo";
import type { VisionVideo } from "./VisionVideo";
import { VISION_CONFIG } from "../config/AnalysisConfig";
import { isUsableLandmark } from "../features/FeatureMath";
import { PoseLandmarker } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

import type {
  FeatureQuality,
  LandmarkPoint,
  PoseDetectionDiagnostics
} from "../types/AnalysisTypes";

export interface PoseAnalysisResult {
  landmarks: LandmarkPoint[] | null;
  quality: FeatureQuality;
  requiredLandmarksVisible: boolean;
  diagnostics: PoseDetectionDiagnostics;
}

export const POSE_LANDMARK = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32
} as const;

type VisionFileset = Parameters<typeof PoseLandmarker.createFromOptions>[0];

export class PoseAnalysisService {
  private landmarker: PoseLandmarker | null = null;
  private lastTimestampMs = -Infinity;
  private readonly minimumVisibility: number;
  private readonly requiredIndices: number[];

  constructor(minimumVisibility: number, requiredIndices: number[]) {
    this.minimumVisibility = minimumVisibility;
    this.requiredIndices = requiredIndices;
  }

  async initialize(fileset: VisionFileset, modelUrl: string): Promise<void> {
    this.close();

    try {
      this.landmarker = await this.createLandmarker(fileset, modelUrl, "GPU");
    } catch (gpuError) {
      console.warn("Pose Landmarker no pudo usar GPU; se utilizara CPU.", gpuError);
      this.landmarker = await this.createLandmarker(fileset, modelUrl, "CPU");
    }
  }

  analyze(video: VisionVideo, timestampMs: number): PoseAnalysisResult {
    if (!this.landmarker) {
      return unavailablePose("Pose Landmarker no inicializado.");
    }

    if (
      video.readyState < 2 ||
      video.videoWidth <= 0 ||
      video.videoHeight <= 0
    ) {
      return unavailablePose();
    }

    const monotonicTimestamp = Math.max(timestampMs, this.lastTimestampMs + 0.001);

    this.lastTimestampMs = monotonicTimestamp;

    try {
      const result = this.landmarker.detectForVideo(visionImage(video), monotonicTimestamp);
      const landmarks = result.landmarks[0];

      if (!landmarks || result.landmarks.length !== 1) {
        return unavailablePose(result.landmarks.length > 1 ? "Hay más de una persona en el encuadre. Deje únicamente al participante." : null, true, monotonicTimestamp);
      }

      const visibleCount = this.requiredIndices.filter((index) =>
        this.isVisible(landmarks[index])
      ).length;
      const ratio = visibleCount / this.requiredIndices.length;
      const mappedLandmarks = landmarks.map((landmark) => ({
        x: landmark.x,
        y: landmark.y,
        z: landmark.z,
        visibility: finiteVisibility(landmark.visibility)
      }));

      return {
        landmarks: mappedLandmarks,
        quality: visibleCount === this.requiredIndices.length ? "good" : ratio >= 0.6 ? "fair" : "low",
        requiredLandmarksVisible: visibleCount === this.requiredIndices.length,
        diagnostics: {
          detectionAttempted: true,
          poseDetected: true,
          landmarkCount: mappedLandmarks.length,
          averageVisibility: averageVisibility(mappedLandmarks),
          detectionTimestampMs: monotonicTimestamp,
          error: null
        }
      };
    } catch (error) {
      return unavailablePose(
        error instanceof Error ? error.message : "Fallo detectForVideo.",
        true,
        monotonicTimestamp
      );
    }
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.lastTimestampMs = -Infinity;
  }

  private createLandmarker(
    fileset: VisionFileset,
    modelUrl: string,
    delegate: "GPU" | "CPU"
  ): Promise<PoseLandmarker> {
    return PoseLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelUrl,
        delegate
      },
      runningMode: "VIDEO",
      numPoses: 2,
      minPoseDetectionConfidence: VISION_CONFIG.poseConfidence,
      minPosePresenceConfidence: VISION_CONFIG.poseConfidence,
      minTrackingConfidence: VISION_CONFIG.poseConfidence,
      outputSegmentationMasks: false
    });
  }

  private isVisible(landmark: NormalizedLandmark | undefined): boolean {
    return Boolean(
      landmark && isUsableLandmark({ ...landmark, visibility: finiteVisibility(landmark.visibility) }, this.minimumVisibility)
    );
  }
}

function finiteVisibility(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function unavailablePose(
  error: string | null = null,
  detectionAttempted = false,
  detectionTimestampMs: number | null = null
): PoseAnalysisResult {
  return {
    landmarks: null,
    quality: "unavailable",
    requiredLandmarksVisible: false,
    diagnostics: {
      detectionAttempted,
      poseDetected: false,
      landmarkCount: 0,
      averageVisibility: null,
      detectionTimestampMs,
      error
    }
  };
}

function averageVisibility(landmarks: LandmarkPoint[]): number | null {
  if (landmarks.length === 0) {
    return null;
  }

  return (
    landmarks.reduce((total, landmark) => total + landmark.visibility, 0) /
    landmarks.length
  );
}
