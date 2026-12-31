import { activityIds } from "../flow/EvaluationFlow";
import { SpecialistDataApi, type SessionDetail } from "../specialist/SpecialistDataApi";
import type { Engine } from "@babylonjs/core";

import { AnalysisApiClient } from "./api/AnalysisApiClient";
import { CameraManager } from "./cameras/CameraManager";
import type {
  PhysicalCameraRole,
  VideoDeviceOption
} from "./cameras/CameraTypes";
import { ANALYSIS_CONFIG } from "./config/AnalysisConfig";
import { MediaPipeManager } from "./mediapipe/MediaPipeManager";
import { ActivityContextAdapter } from "./synchronization/ActivityContextAdapter";
import type { ActivityTelemetrySink } from "./synchronization/ActivityContextAdapter";
import { DataSyncManager } from "./synchronization/DataSyncManager";
import { AnalysisSessionManager } from "./tracking/AnalysisSessionManager";
import { BehaviorTrackingManager } from "./tracking/BehaviorTrackingManager";
import { AnalysisDebugOverlay } from "./ui/AnalysisDebugOverlay";
import { EvaluationSetupView } from "./ui/EvaluationSetupView";

export interface EvaluationFinishResult {
  dataFlushed: boolean;
  sessionFinished: boolean;
}

export class AnalysisApplicationController {
  private restored: string[] = [];
  getCompletedScenarios(): string[] {
    return [...new Set([...this.restored, ...this.dataSyncManager.getCompletedScenarios()])];
  }
  private readonly apiClient = new AnalysisApiClient(ANALYSIS_CONFIG.apiBaseUrl);
  private readonly cameraManager = new CameraManager();
  private readonly mediaPipeManager = new MediaPipeManager(ANALYSIS_CONFIG);
  private readonly activityContext = new ActivityContextAdapter();
  private readonly sessionManager = new AnalysisSessionManager(this.apiClient);
  private readonly dataSyncManager = new DataSyncManager(
    this.activityContext,
    this.apiClient,
    this.sessionManager,
    ANALYSIS_CONFIG
  );
  private readonly trackingManager = new BehaviorTrackingManager(
    ANALYSIS_CONFIG,
    this.cameraManager,
    this.mediaPipeManager,
    this.dataSyncManager,
    this.activityContext
  );
  private inLab = false;
  private readonly setupView: EvaluationSetupView;
  private readonly debugOverlay: AnalysisDebugOverlay | null;
  private onReady: (() => void) | null = null;
  private unsubscribeCameraStatus: (() => void) | null = null;
  private unsubscribeCameraDisconnect: (() => void) | null = null;
  private unsubscribeCameraReconnect: (() => void) | null = null;
  private unsubscribeApiStatus: (() => void) | null = null;
  private unsubscribeActivityCompletion: (() => void) | null = null;
  private activityCompletedHandler: (() => void) | null = null;

  constructor(engine: Engine) {
    this.dataSyncManager.onResultSaved(result => this.trackingManager.photos.save(result.attemptId));
    this.trackingManager.setRenderFpsProvider(() => engine.getFps());
    this.setupView = new EvaluationSetupView({
      createSession: (participantCode) => this.createSession(participantCode),
      requestCameras: () => this.requestCameras(),
      laboratory: async open => {
        if (open) {
          this.inLab=true;
          try { await this.requestCameras(); return; }
          catch (error) { this.cameraManager.stopAll(); this.inLab=false; throw error; }
        }
        this.trackingManager.stopCameraPreview();
        this.cameraManager.stopAll();
        this.mediaPipeManager.resetUpperBodyAnalysis();
        this.mediaPipeManager.resetBodyAnalysis();
        this.inLab=false;
        this.sessionManager.setState("idle");
      },
      selectCamera: (role, deviceId) => this.selectCamera(role, deviceId),
      testCameras: () => this.testCameras(),
      calibrate: () => this.calibrate(),
      continue: () => this.continueToScenarios()
    }, ANALYSIS_CONFIG.debug);
    this.debugOverlay = ANALYSIS_CONFIG.debug
      ? new AnalysisDebugOverlay(
          () => this.getDebugSnapshot(),
          () => this.trackingManager.getDebugLandmarks()
        )
      : null;
  }

  initialize(onReady: () => void): void {
    this.onReady = onReady;
    this.cameraManager.initialize();
    this.setupView.show();
    this.apiClient.startMonitoring();
    this.debugOverlay?.show();
    this.unsubscribeCameraStatus = this.cameraManager.onStatusChange((status) => {
      this.setupView.updateCameraStatus(status);
    });
    this.unsubscribeCameraDisconnect = this.cameraManager.onDisconnect((role) => {
      if (this.inLab) return;
      this.dataSyncManager.recordBehaviorEvent("CAMERA_DISCONNECTED", {
        cameraRole: role,
        message: "La camara se desconecto durante la sesion."
      });
      void this.syncCameraConfiguration();
    });
    this.unsubscribeCameraReconnect = this.cameraManager.onReconnect((role) => {
      if (this.inLab) return;
      this.dataSyncManager.recordBehaviorEvent("CAMERA_RECONNECTED", {
        cameraRole: role,
        message: "La camara se recupero durante la sesion."
      });
      void this.syncCameraConfiguration();
    });
    this.unsubscribeApiStatus = this.apiClient.onConnectionChange((connected) => {
      this.setupView.setBackendConnected(connected);
    });
    this.unsubscribeActivityCompletion = this.activityContext.onEvent((event) => {
      if (event.type === "activity-result") {
        this.trackingManager.pause();
        this.activityCompletedHandler?.();
      }
    });
  }

  onActivityCompleted(handler: () => void): void {
    this.activityCompletedHandler = handler;
  }

  setActiveScenario(scenarioId: string, activityId: string, attemptId?: string): ActivityTelemetrySink {
    this.activityContext.setScenario(scenarioId, activityId, attemptId);
    this.dataSyncManager.recordBehaviorEvent('ACTIVITY_STARTED');
    const sink = this.activityContext.createTelemetrySink(scenarioId, activityId);
    return {
      ...sink,
      onStateChange: state => {
        sink.onStateChange(state);
        const current = this.activityContext.getContext();
        if (current.attemptId !== attemptId || current.scenarioId !== scenarioId || current.activityState !== state) return;
        this.sessionManager.setState(state === "running-block" ? "analyzing" : "ready");
        if (state === "running-block") {
          this.trackingManager.start();
        } else {
          this.trackingManager.pause();
        }
      }
    };
  }

  clearActiveScenario(): void {
    this.trackingManager.pause();
    this.sessionManager.setState("ready");
    this.activityContext.clearActivity();
  }

  getSessionId(): string | null { return this.sessionManager.getSession()?.sessionId ?? null; }
  onResultSaved(listener: Parameters<DataSyncManager['onResultSaved']>[0]): () => void { return this.dataSyncManager.onResultSaved(listener); }
  flushPending(): Promise<boolean> { return this.dataSyncManager.flushFinal(); }
  interruptActivity(reason: string): void {
    const context = this.activityContext.getContext();
    if (context.attemptId) this.trackingManager.photos.discard(context.attemptId);
    this.dataSyncManager.recordBehaviorEvent('ACTIVITY_INTERRUPTED', { reason, activityState:context.activityState ?? 'exploring' });
    this.clearActiveScenario();
    void this.flushPending();
  }

  async finishEvaluation(): Promise<EvaluationFinishResult> {
    this.sessionManager.setState("stopping");
    this.trackingManager.stop();
    const dataFlushed = await this.dataSyncManager.flushFinal();
    const session = this.sessionManager.getSession();
    let sessionFinished = false;

    if (
      dataFlushed &&
      session &&
      (await this.sessionManager.ensureRemoteSession())
    ) {
      sessionFinished = await this.apiClient
        .finishSession(session.sessionId, this.getCompletedScenarios())
        .then(() => true)
        .catch(() => false);
    }

    this.cameraManager.stopAll();
    this.mediaPipeManager.dispose();
    if (dataFlushed && sessionFinished) {
      await this.trackingManager.photos.finish();
      if (this.trackingManager.photos.failed) window.alert("Resultados guardados. Algunas imágenes locales no pudieron guardarse.");
      this.dataSyncManager.clearSentData();
      this.dataSyncManager.dispose();
    }
    this.sessionManager.setState("finished");
    this.debugOverlay?.remove();

    return { dataFlushed, sessionFinished };
  }

  dispose(): void {
    this.apiClient.stopMonitoring();
    void this.trackingManager.photos.finish();
    this.trackingManager.dispose();
    this.dataSyncManager.dispose();
    this.mediaPipeManager.dispose();
    this.cameraManager.dispose();
    this.sessionManager.dispose();
    this.unsubscribeCameraStatus?.();
    this.unsubscribeCameraDisconnect?.();
    this.unsubscribeCameraReconnect?.();
    this.unsubscribeApiStatus?.();
    this.unsubscribeActivityCompletion?.();
    this.setupView.remove();
    this.debugOverlay?.remove();
  }

  getDebugSnapshot(): {
    state: string;
    buffer: { samples: number; events: number };
    backendConnected: boolean;
    context: ReturnType<ActivityContextAdapter["getContext"]>;
    performance: ReturnType<BehaviorTrackingManager["getPerformance"]>;
  } {
    return {
      state: this.sessionManager.getState(),
      buffer: this.dataSyncManager.getBufferSize(),
      backendConnected: this.apiClient.isConnected(),
      context: this.activityContext.getContext(),
      performance: this.trackingManager.getPerformance()
    };
  }

  getPerformanceProbeSnapshot(): {
    analysis: ReturnType<BehaviorTrackingManager["getPerformance"]>;
    cameras: Record<string, unknown>;
    inference: Record<string, unknown>;
  } {
    return {
      analysis: this.trackingManager.getPerformance(),
      cameras: this.cameraManager.getVideoDiagnostics(),
      inference: this.mediaPipeManager.getPerformanceDiagnostics()
    };
  }

  private async createSession(participantCode: string): Promise<void> {
    if (this.inLab) throw new Error("Cierre el laboratorio antes de crear una sesión.");
    const script = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
    if (script) {
      const response = await fetch("/index.html", { cache: "no-store", signal: AbortSignal.timeout(3000) }).catch(() => null);
      const html = response?.ok ? await response.text().catch(() => "") : "";
      if (html.includes("/assets/index-") && !html.includes(new URL(script.src).pathname)) {
        throw new Error("Hay una versión nueva. Recarga la página antes de crear la sesión.");
      }
    }
    const code = participantCode.trim().toUpperCase();
    const api = new SpecialistDataApi();
    let previous: SessionDetail | undefined;
    let page = 1;
    while (true) {
      const list = await api.listSessions({participantCode: code, status: "active", page, pageSize: 50});
      const matches = list.items.filter(item => item.participantCode.toUpperCase() === code);
      if (matches.length > 1 || (previous && matches.length)) throw new Error("Varias sesiones activas con este código. Revise el historial antes de continuar.");
      const match = matches[0];
      if (match) {
        const detail = await api.getSession(match.sessionId);
        if (detail.status !== "active" || detail.participantCode.toUpperCase() !== code ||
            !Number.isFinite(Date.parse(detail.startedAt)) || detail.sessionId !== match.sessionId)
          throw new Error("La sesión cambió. Actualice el historial antes de continuar.");
        previous = detail;
      }
      if (page++ >= list.pagination.totalPages) break;
    }
    const interruptions = previous?.summary?.interruptions;
    const excluded = new Set(Array.isArray(interruptions) ? interruptions.map(row => row?.attemptId).filter(Boolean) : []);
    this.restored = [...new Set((previous?.activityResults ?? [])
      .filter(item => item.activityId && activityIds[item.scenarioId as keyof typeof activityIds] === item.activityId && item.result && !excluded.has(item.attemptId))
      .map(item => item.scenarioId))];
    const photosAllowed = this.setupView.photosAllowed();
    const session = await this.sessionManager.createSession(code, previous);
    if (photosAllowed) await this.trackingManager.photos.enable(session.sessionId);

    this.activityContext.startSession(
      session.sessionId,
      session.startedAtPerformance
    );
    this.sessionManager.setState("configuring-cameras");
    this.setupView.setSessionCreated(session.participantCode, previous ? this.restored.length : undefined);
  }

  private async requestCameras(): Promise<void> {
    this.sessionManager.setState("requesting-permission");
    let devices: VideoDeviceOption[];

    try {
      devices = await this.cameraManager.requestPermission();
    } catch (error) {
      this.sessionManager.setState("error");
      throw error;
    }

    this.sessionManager.setState("configuring-cameras");

    if (devices.length === 0) {
      this.sessionManager.setState("error");
      throw new Error("No se detectaron camaras de video.");
    }

    this.setupView.attachVideo(
      "upper-body",
      this.cameraManager.getVideoElement("upper-body")
    );
    this.setupView.attachVideo(
      "full-body",
      this.cameraManager.getVideoElement("full-body")
    );
    await this.cameraManager.startUpperBodyCamera();

    if (this.cameraManager.getStatus().fullBody.selectedDeviceId) {
      await this.cameraManager.startFullBodyCamera().catch((error: unknown) => {
        console.warn("CAM2 no pudo iniciarse; se continuara con CAM1.", error);
      });
    }

    await this.syncCameraConfiguration();
    await this.initializeDetectors();
    await this.trackingManager.startCameraPreview((landmarks) => {
      this.setupView.updateLandmarks(landmarks);
    });
  }

  private async selectCamera(
    role: PhysicalCameraRole,
    deviceId: string | null
  ): Promise<void> {
    try {
      if (role === "upper-body") {
        this.cameraManager.setUpperBodyCamera(deviceId);
        if (deviceId) {
          await this.cameraManager.startUpperBodyCamera();
        }
      } else {
        this.cameraManager.setFullBodyCamera(deviceId);
        if (deviceId) {
          await this.cameraManager.startFullBodyCamera();
        }
      }

      await this.syncCameraConfiguration();
    } catch (error) {
      this.setupView.updateCameraStatus(this.cameraManager.getStatus());
      throw error;
    }
  }

  private async testCameras(): Promise<void> {
    await this.initializeDetectors();
    const report = await this.trackingManager.checkCameraPosition();

    this.setupView.showQualityReport(report);
  }

  private async initializeDetectors(): Promise<void> {
    this.setupView.setDetectorsLoading(true);
    try {
      await this.mediaPipeManager.initialize();
    } finally {
      this.setupView.setDetectorsLoading(false);
    }
  }

  private async calibrate(): Promise<void> {
    this.sessionManager.setState("calibrating");

    try {
      await this.trackingManager.calibrateHead((progress) => {
        this.setupView.setCalibrationProgress(progress);
      });
      this.sessionManager.setState("ready");
      this.setupView.setCalibrated();
    } catch (error) {
      this.sessionManager.setState("error");
      throw error;
    }
  }

  private async continueToScenarios(): Promise<void> {
    this.sessionManager.setState("ready");
    this.trackingManager.stopCameraPreview();
    this.apiClient.stopMonitoring();
    this.setupView.remove();
    this.dataSyncManager.start();
    this.onReady?.();
  }

  private async syncCameraConfiguration(): Promise<void> {
    if (this.inLab) return;
    const status = this.cameraManager.getStatus();

    await this.sessionManager.updateCameraConfiguration(
      status.upperBody.streamActive,
      status.fullBody.streamActive
    );
  }
}
