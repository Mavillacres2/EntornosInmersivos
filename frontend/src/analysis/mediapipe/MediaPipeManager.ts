import type { AnalysisConfig } from "../config/AnalysisConfig";
import type { FullBodyAnalysisFrame, UpperBodyAnalysisFrame } from "../types/AnalysisTypes";
import type { MediaPipeRuntime } from "./MediaPipeRuntime";
import { VisionWorkerClient } from "./VisionWorkerClient";
import { cancelledVisionRequest } from "./VisionWorkerProtocol";
import type { VisionDiagnostics, VisionMode } from "./VisionWorkerProtocol";

type ObserveFrame = (image: ImageBitmap | HTMLVideoElement) => void;

interface WorkerDependencies {
  workerFactory?: () => Worker;
  captureFrame?: (video: HTMLVideoElement) => Promise<ImageBitmap>;
}

/** Captures full-resolution frames; only the worker runs MediaPipe in supported browsers. */
export class MediaPipeManager {
  private readonly config: AnalysisConfig;
  private readonly dependencies: WorkerDependencies;
  private bodyClient: VisionWorkerClient | null = null;
  private client: VisionWorkerClient | null = null;
  private fallback: MediaPipeRuntime | null = null;
  private initialized = false;
  private initializationPromise: Promise<void> | null = null;
  private generation = 0;
  private upperGeneration = 0;
  private bodyGeneration = 0;
  private nextSourceId = 1;
  private readonly sources = {
    upper: { value: null as MediaProvider | null, id: 0 },
    body: { value: null as MediaProvider | null, id: 0 }
  };
  private diagnostics: VisionDiagnostics = {};

  constructor(config: AnalysisConfig, dependencies: WorkerDependencies = {}) {
    this.config = config;
    this.dependencies = dependencies;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initializationPromise) return this.initializationPromise;
    const generation = this.generation;
    const operation = this.initializeTransport(generation);
    this.initializationPromise = operation;
    try {
      await operation;
      if (generation !== this.generation) throw cancelledVisionRequest();
      this.initialized = true;
    } catch (error) {
      if (generation === this.generation) this.dispose();
      throw error;
    } finally {
      if (this.initializationPromise === operation) this.initializationPromise = null;
    }
  }

  analyzeUpperBody(video: HTMLVideoElement, timestampMs: number, includeFaceLandmarks = this.config.debug): Promise<UpperBodyAnalysisFrame> {
    return this.analyze("upper", video, timestampMs, includeFaceLandmarks) as Promise<UpperBodyAnalysisFrame>;
  }

  analyzeUpperBodyStaggered(video: HTMLVideoElement, timestampMs: number, includeFaceLandmarks = this.config.debug, observe?: ObserveFrame): Promise<UpperBodyAnalysisFrame> {
    return this.analyze("upper-staggered", video, timestampMs, includeFaceLandmarks, observe) as Promise<UpperBodyAnalysisFrame>;
  }

  analyzeFullBody(video: HTMLVideoElement, timestampMs: number, observe?: ObserveFrame): Promise<FullBodyAnalysisFrame> {
    return this.analyze("body", video, timestampMs, false, observe) as Promise<FullBodyAnalysisFrame>;
  }

  resetUpperBodyAnalysis(resetMetrics = true): void {
    this.upperGeneration++;
    this.sources.upper.value = null;
    this.sources.upper.id = 0;
    this.fallback?.resetUpperBodyAnalysis(resetMetrics);
    void this.client?.request({ type: "reset-upper", resetMetrics }).catch(() => {});
  }

  resetBodyAnalysis(): void {
    this.bodyGeneration++;
    this.sources.body.value = null;
    this.sources.body.id = 0;
    this.fallback?.resetBodyAnalysis();
    void this.bodyClient?.request({ type: "reset-body" }).catch(() => {});
  }

  dispose(): void {
    this.generation++;
    this.upperGeneration++;
    this.bodyGeneration++;
    this.bodyClient?.dispose(); this.bodyClient = null;
    this.client?.dispose(); this.client = null;
    this.fallback?.dispose(); this.fallback = null;
    this.initialized = false;
    this.initializationPromise = null;
    this.sources.upper = { value: null, id: 0 };
    this.sources.body = { value: null, id: 0 };
    this.diagnostics = {};
  }

  getPerformanceDiagnostics(): VisionDiagnostics {
    return { ...(this.fallback?.getPerformanceDiagnostics() ?? this.diagnostics),
      execution: this.fallback ? "main-thread-fallback" : "worker" };
  }

  private async initializeTransport(generation: number): Promise<void> {
    const supportsWorker = this.dependencies.workerFactory ||
      (typeof Worker !== "undefined" && typeof createImageBitmap === "function" && typeof OffscreenCanvas !== "undefined");
    if (!supportsWorker) {
      // Compatibility only: use the exact same services and model options, never a lighter model.
      console.warn("Este navegador no permite detección en Worker; se usará el modo compatible.");
      const { MediaPipeRuntime } = await import("./MediaPipeRuntime");
      if (generation !== this.generation) throw cancelledVisionRequest();
      const runtime = new MediaPipeRuntime(this.config);
      this.fallback = runtime;
      await runtime.initialize();
      if (generation !== this.generation) { runtime.dispose(); throw cancelledVisionRequest(); }
      return;
    }
    const factory = this.dependencies.workerFactory ?? (() => new Worker(
      new URL("./MediaPipe.worker.js", import.meta.url), { type: "classic", name: "vision-analysis" }
    ));
    const client = new VisionWorkerClient(factory());
    this.client = client;
    const body = new VisionWorkerClient(factory());
    this.bodyClient = body;
    await Promise.all([
      client.request({ type: "initialize", config: this.config, role: "upper" }),
      body.request({ type: "initialize", config: this.config, role: "body" })
    ]);
  }

  private async analyze(mode: VisionMode, video: HTMLVideoElement, timestampMs: number, includeFaceLandmarks: boolean, observe?: ObserveFrame): Promise<UpperBodyAnalysisFrame | FullBodyAnalysisFrame> {
    const generation = this.generation;
    const role = mode === "body" ? "body" : "upper";
    const epoch = role === "upper" ? this.upperGeneration : this.bodyGeneration;
    const originalSource = video.srcObject;
    const current = () => generation === this.generation &&
      epoch === (role === "upper" ? this.upperGeneration : this.bodyGeneration) && video.srcObject === originalSource;
    await this.initialize();
    if (!current()) throw cancelledVisionRequest();
    if (this.fallback) {
      observe?.(video);
      return mode === "body" ? this.fallback.analyzeFullBody(video, timestampMs)
        : mode === "upper" ? this.fallback.analyzeUpperBody(video, timestampMs, includeFaceLandmarks)
          : this.fallback.analyzeUpperBodyStaggered(video, timestampMs, includeFaceLandmarks);
    }
    const client = role === "body" ? this.bodyClient : this.client;
    if (!client) throw cancelledVisionRequest();
    const source = this.sources[role];
    if (source.value !== originalSource) {
      source.value = originalSource;
      source.id = originalSource ? this.nextSourceId++ : 0;
    }
    // Snapshot metadata together with the full-size pixels, before yielding to createImageBitmap.
    const currentTime = video.currentTime, width = video.videoWidth, height = video.videoHeight;
    let image: ImageBitmap | null = null;
    try {
      if (video.readyState >= 2 && width > 0 && height > 0) {
        image = await (this.dependencies.captureFrame ?? (input => createImageBitmap(input)))(video);
      }
      if (!current() || client !== (role === "body" ? this.bodyClient : this.client)) throw cancelledVisionRequest();
      if (image) observe?.(image);
      const response = await client.request({ type: "analyze", mode, image, width, height,
        currentTime, sourceId: source.id, timestampMs, includeFaceLandmarks }, image ? [image] : []);
      if (!current() || client !== (role === "body" ? this.bodyClient : this.client)) throw cancelledVisionRequest();
      if (response.type !== "frame") throw new Error("Respuesta de detección inesperada.");
      const {face,upperPose,hands,fullBodyPose} = response.diagnostics;
      Object.assign(this.diagnostics, role === "upper" ? {face,upperPose} : {hands,fullBodyPose});
      return response.frame;
    } finally {
      // close() is harmless after transfer; it also covers cancellation and postMessage failures.
      image?.close();
    }
  }
}
