import type { AnalysisConfig } from "../config/AnalysisConfig";
import { MediaPipeRuntime } from "./MediaPipeRuntime";
import type { CapturedVisionVideo } from "./VisionVideo";
import type { VisionRequest, VisionResponse } from "./VisionWorkerProtocol";

/** Runs the original services and scheduling state entirely inside one worker. */
export class VisionWorkerHandler {
  private runtime: MediaPipeRuntime | null = null;
  private readonly makeRuntime: (config: AnalysisConfig) => MediaPipeRuntime;
  private readonly sources = new Map<"upper" | "body", { id: number; identity: object }>();

  constructor(makeRuntime = (config: AnalysisConfig) => new MediaPipeRuntime(config)) {
    this.makeRuntime = makeRuntime;
  }

  async handle(request: VisionRequest): Promise<VisionResponse> {
    try {
      if (request.type === "initialize") {
        this.runtime?.dispose();
        this.sources.clear();
        this.runtime = this.makeRuntime(request.config);
        await this.runtime.initialize(request.role);
      } else {
        const runtime = this.runtime;
        if (!runtime) throw new Error("La detección del Worker no está inicializada.");
        if (request.type === "reset-upper") runtime.resetUpperBodyAnalysis(request.resetMetrics);
        else if (request.type === "reset-body") runtime.resetBodyAnalysis();
        else {
          const role = request.mode === "body" ? "body" : "upper";
          let source = this.sources.get(role);
          if (!source || source.id !== request.sourceId) {
            source = { id: request.sourceId, identity: {} };
            this.sources.set(role, source);
          }
          const video: CapturedVisionVideo = {
            image: request.image, videoWidth: request.width, videoHeight: request.height,
            readyState: request.image ? 2 : 0, currentTime: request.currentTime,
            srcObject: request.sourceId === 0 ? null : source.identity
          };
          const frame = request.mode === "body"
            ? runtime.analyzeFullBody(video, request.timestampMs)
            : request.mode === "upper"
              ? runtime.analyzeUpperBody(video, request.timestampMs, request.includeFaceLandmarks)
              : runtime.analyzeUpperBodyStaggered(video, request.timestampMs, request.includeFaceLandmarks);
          if (request.mode === "upper-staggered" && !request.includeFaceLandmarks && "faceLandmarks" in frame) frame.faceLandmarks = null;
          return { id: request.id, type: "frame", frame, diagnostics: runtime.getPerformanceDiagnostics() };
        }
      }
      return { id: request.id, type: "ready" };
    } catch (error) {
      return { id: request.id, type: "error", message: error instanceof Error ? error.message : String(error) };
    } finally {
      if (request.type === "analyze") request.image?.close();
    }
  }
}
