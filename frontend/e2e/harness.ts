import { BehaviorTrackingManager } from "../src/analysis/tracking/BehaviorTrackingManager";
import { ANALYSIS_CONFIG } from "../src/analysis/config/AnalysisConfig";
import { ActivityContextAdapter } from "../src/analysis/synchronization/ActivityContextAdapter";
import { DataSyncManager } from "../src/analysis/synchronization/DataSyncManager";
import { SpecialistResultsView } from "../src/specialist/SpecialistResultsView";
import { containsMediaPayload } from "../src/analysis/api/AnalysisApiClient";
import sample from "./features.json";
import { MetricsManager } from "../src/metrics/MetricsManager";
import { CPTMetricsManager } from "../src/metrics/CPTMetricsManager";
import { VisualDiscriminationMetricsManager } from "../src/activities/visual-discrimination/VisualDiscriminationMetricsManager";
import { CameraManager } from "../src/analysis/cameras/CameraManager";
import { AnalysisSessionManager } from "../src/analysis/tracking/AnalysisSessionManager";
import { AnalysisApiClient } from "../src/analysis/api/AnalysisApiClient";
import { OrientationFeatureExtractor } from "../src/analysis/features/OrientationFeatureExtractor";
import { FullBodyFeatureExtractor } from "../src/analysis/features/FullBodyFeatureExtractor";
if (!import.meta.env.DEV) throw Error("Test-only harness");
const api = new AnalysisApiClient("http://127.0.0.1:3101/api");
const sessionManager = new AnalysisSessionManager(api);
function cognitive(kind: string) {
  if (kind === "museum") {
    const m = new VisualDiscriminationMetricsManager();
    return m.calculateMetricsForTrials([
      { isCorrect: true, isOmission: false, rtMs: 300 },
      { isCorrect: false, isOmission: false, rtMs: 400 },
      { isCorrect: false, isOmission: true, rtMs: null },
    ] as any);
  }
  const m: any =
    kind === "classroom" ? new MetricsManager() : new CPTMetricsManager();
  m.startSession(
    [
      {
        blockNumber: 1,
        condition: "baseline",
        label: "Synthetic",
        durationMs: 60000,
      },
    ],
    0,
    new Date(0),
  );
  for (let i = 0; i < 4; i++) {
    const target = i < 2;
    m.startTrial({
      trialNumber: i + 1,
      globalTrialNumber: i + 1,
      blockNumber: 1,
      condition: "baseline",
      stimulusType: target ? "go" : "no-go",
      stimulusColor: target ? "green" : "red",
      expectedResponse: target,
      stimulus: target ? "X" : "A",
      isTarget: target,
      stimulusStartedAt: i * 2000,
      elapsedSessionTimeMs: i * 2000,
    });
    if (i === 0 || i === 2) m.registerResponse(300);
    else if (kind !== "classroom") m.registerNoResponse();
    else if (i === 1) m.registerOmission();
    else m.registerCorrectInhibition();
    m.endTrial(i * 2000 + 1000);
  }
  return m.endSession(8000, new Date(8000));
}
class Track extends EventTarget {
  stopped = false;
  stop() {
    this.stopped = true;
  }
  end() {
    this.stopped = true;
    this.dispatchEvent(new Event("ended"));
  }
}
const tracks: Track[] = [];
class Devices extends EventTarget {
  ids = ["cam1", "cam2"];
  denied = false;
  async enumerateDevices() {
    return this.ids.map((id) => ({
      deviceId: id,
      groupId: id,
      kind: "videoinput",
      label: id,
      toJSON: () => ({}),
    }));
  }
  async getUserMedia() {
    if (this.denied) throw new DOMException("denied", "NotAllowedError");
    const track = new Track();
    tracks.push(track);
    return {
      active: true,
      getTracks: () => [track],
      getVideoTracks: () => [track],
    };
  }
}
const devices = new Devices();
const cameras = new CameraManager(
  devices as any,
  () =>
    ({
      autoplay: false,
      muted: false,
      playsInline: false,
      srcObject: null,
      play: async () => {},
      pause: () => {},
      setAttribute: () => {},
    }) as any,
);
const disconnects: string[] = [];
cameras.onDisconnect((role) => disconnects.push(role));
const orientation = new OrientationFeatureExtractor(18);
function features() {
  orientation.setCalibration({
    baselineYaw: 0,
    baselinePitch: 0,
    baselineRoll: 0,
    sampleCount: 20,
    calibratedAt: new Date(0).toISOString(),
  });
  const frontal = orientation.extract({ yaw: 25, pitch: 0, roll: 0 }, 1000);
  const extractor = new FullBodyFeatureExtractor(0.55, 0.5);
  const pose = (shift: number) =>
    Array.from({ length: 33 }, (_, i) => ({
      x: i === 11 ? 0.35 + shift : i === 12 ? 0.65 + shift : 0.5 + shift,
      y: 0.25 + Math.floor(i / 3) * 0.015,
      z: 0,
      visibility: 1,
    }));
  extractor.extract(pose(0), "good");
  const body = extractor.extract(pose(0.03), "good");
  const missing = extractor.extract(null, "unavailable");
  return { frontal, body, missing };
}
Object.assign(window, {
  testHarness: {
    cognitive,
    features,
    sessionManager,
    api,
    cameras,
    devices,
    tracks,
    disconnects,
  },
});
document.querySelector("#output")!.textContent = "ready";

async function calibrate(valid = true) {
  const video = {
    srcObject: {},
    readyState: 4,
    videoWidth: 640,
    videoHeight: 480,
    get currentTime() { return performance.now() / 1000; },
  };
  const media = {
    initialize: async () => {},
    resetUpperBodyAnalysis: () => {},
    resetBodyAnalysis: () => {},
    analyzeUpperBody: async () => ({
      headOrientation: valid ? { yaw: 2, pitch: -1, roll: 0 } : null,
      faceDetected: valid,
      quality: valid ? "good" : "unavailable",
    }),
  };
  const tracker = new BehaviorTrackingManager(
    ANALYSIS_CONFIG,
    { getVideoElement: () => video } as any,
    media as any,
    {} as any,
    new ActivityContextAdapter(),
  );
  try {
    return await tracker.calibrateHead();
  } finally {
    tracker.stop();
  }
}
async function runEvaluation() {
  const session = await sessionManager.createSession("SYNTHETIC_COMPLETE");
  await sessionManager.updateCameraConfiguration(true, true);
  const adapter = new ActivityContextAdapter();
  adapter.startSession(session.sessionId, performance.now());
  const sync = new DataSyncManager(
    adapter,
    api,
    sessionManager,
    ANALYSIS_CONFIG,
  );
  sync.start();
  const contexts = [];
  try {
    for (const [kind, scenario, activity] of [
      ["classroom", "classroom", "go-no-go"],
      ["space", "space-station", "cpt"],
      ["museum", "interactive-museum", "visual-discrimination"],
    ]) {
      adapter.setScenario(scenario, activity, crypto.randomUUID());
      const sink = adapter.createTelemetrySink(scenario, activity);
      sink.onStateChange("running-block");
      sink.onBlockStart({ blockNumber: 1, condition: "baseline" });
      sink.onTrialStart({
        trialNumber: 1,
        globalTrialNumber: 1,
        stimulusId: "SYNTHETIC",
        stimulusType: "controlled",
      });
      const now = performance.now();
      sink.onDistractor({
        distractorId: "synthetic-distractor",
        distractorType: "visual",
        startedAt: now,
        endedAt: now + 1000,
      });
      const context = adapter.getContext(now + 10);
      contexts.push(context);
      sync.recordFeatures(
        {
          head: sample.upperCamera.head,
          trunk: sample.upperCamera.trunk,
          fullBody: sample.fullBodyCamera,
          motorActivity: sample.motorActivity,
          performance: sample.analysisPerformance,
        },
        context,
        new Date().toISOString(),
      );
      sink.onActivityResult(cognitive(kind));
    }
    const flushed = await sync.flushFinal();
    if (!flushed) throw Error("Synthetic evaluation failed to flush");
    const result = await api.finishSession(
      session.sessionId,
      sync.getCompletedScenarios(),
    );
    cameras.stopAll();
    return { sessionId: session.sessionId, flushed, result, contexts };
  } finally {
    sync.dispose();
    sessionManager.dispose();
  }
}
async function openResults(sessionId: string) {
  const r = await fetch("http://127.0.0.1:3101/api/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "especialista", password: "synthetic-e2e-password" }),
  });
  if (!r.ok) throw Error("Synthetic specialist login failed");
  document.body.append(
    new SpecialistResultsView({
      mode: "results",
      openSessionId: sessionId,
    }).create(),
  );
}
Object.assign((window as any).testHarness, {
  calibrate,
  runEvaluation,
  openResults,
  containsMediaPayload,
});

let pendingSync: DataSyncManager | null = null;
async function preparePendingResult() {
  const session = await sessionManager.createSession(
    "SYNTHETIC_BUFFER_RECOVERY",
  );
  const adapter = new ActivityContextAdapter();
  adapter.startSession(session.sessionId, performance.now());
  adapter.setScenario("classroom", "go-no-go", crypto.randomUUID());
  pendingSync = new DataSyncManager(
    adapter,
    api,
    sessionManager,
    ANALYSIS_CONFIG,
  );
  pendingSync.start();
  adapter
    .createTelemetrySink("classroom", "go-no-go")
    .onActivityResult(cognitive("classroom"));
  return session.sessionId;
}
Object.assign((window as any).testHarness, {
  preparePendingResult,
  flushPendingResult: () => pendingSync!.flushFinal(),
  disposePendingResult: () => {
    pendingSync?.dispose();
    pendingSync = null;
    sessionManager.dispose();
  },
});
