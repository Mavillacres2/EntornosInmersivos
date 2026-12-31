import type { AnalysisConfig } from "../config/AnalysisConfig";
import type { FullBodyAnalysisFrame, UpperBodyAnalysisFrame } from "../types/AnalysisTypes";

export type VisionMode = "upper" | "upper-staggered" | "body";
export type VisionCommand =
  | { type: "initialize"; config: AnalysisConfig; role?: "upper" | "body" }
  | { type: "reset-upper"; resetMetrics: boolean }
  | { type: "reset-body" }
  | { type: "analyze"; mode: VisionMode; image: ImageBitmap | null;
      width: number; height: number; currentTime: number; sourceId: number;
      timestampMs: number; includeFaceLandmarks: boolean };

export type VisionRequest = VisionCommand & { id: number };
export type VisionDiagnostics = Record<string, unknown>;
export type VisionResponse =
  | { id: number; type: "ready" }
  | { id: number; type: "frame"; frame: UpperBodyAnalysisFrame | FullBodyAnalysisFrame;
      diagnostics: VisionDiagnostics }
  | { id: number; type: "error"; message: string };

export function cancelledVisionRequest(): DOMException {
  return new DOMException("La captura de detección fue cancelada.", "AbortError");
}

export function isVisionCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
