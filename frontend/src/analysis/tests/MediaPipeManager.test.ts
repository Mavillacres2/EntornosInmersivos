import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesetResolver } from "@mediapipe/tasks-vision";

import { ANALYSIS_CONFIG, type AnalysisConfig } from "../config/AnalysisConfig";
import { MediaPipeRuntime as MediaPipeManager } from "../mediapipe/MediaPipeRuntime";

afterEach(() => vi.restoreAllMocks());

function initializationTest() {
  const fileset = { wasmLoaderPath: "test.js", wasmBinaryPath: "test.wasm" };
  vi.spyOn(FilesetResolver, "forVisionTasks").mockResolvedValue(fileset);
  const manager = new MediaPipeManager(TEST_CONFIG);
  const internals = manager as unknown as Record<string, {
    initialize: (fileset: unknown, url: string) => Promise<void>;
    close: () => void;
  }>;
  const services = ["faceService", "upperPoseService", "handService", "fullBodyPoseService"]
    .map(name => internals[name]!);
  const initialize = services.map(service => vi.spyOn(service, "initialize").mockResolvedValue());
  const close = services.map(service => vi.spyOn(service, "close"));
  return { manager, fileset, initialize, close };
}

describe("sequential detector initialization", () => {
  it("espera cada detector antes del siguiente, comparte la carga y conserva las URLs", async () => {
    const test = initializationTest();
    const release: Array<() => void> = [];
    test.initialize.forEach((initialize, index) => {
      initialize.mockImplementation(() => new Promise<void>(resolve => { release[index] = resolve; }));
    });
    const first = test.manager.initialize();
    const second = test.manager.initialize();
    const urls = [TEST_CONFIG.mediaPipe.faceModelUrl, TEST_CONFIG.mediaPipe.upperPoseModelUrl,
      ANALYSIS_CONFIG.mediaPipe.handModelUrl,
      TEST_CONFIG.mediaPipe.fullBodyPoseModelUrl];
    for (let index = 0; index < test.initialize.length; index++) {
      await vi.waitFor(() => expect(test.initialize[index]).toHaveBeenCalledExactlyOnceWith(test.fileset, urls[index]));
      test.initialize.slice(index + 1).forEach(initialize => expect(initialize).not.toHaveBeenCalled());
      release[index]!();
    }
    await Promise.all([first, second]);
    await test.manager.initialize();
    test.initialize.forEach(initialize => expect(initialize).toHaveBeenCalledOnce());
    test.manager.dispose();
  });

  it("libera los detectores si falla la carga y permite volver a intentarlo", async () => {
    const test = initializationTest();
    test.initialize[1]!.mockRejectedValueOnce(new Error("Model unavailable"));
    await expect(test.manager.initialize()).rejects.toThrow("Model unavailable");
    expect(test.initialize[2]).not.toHaveBeenCalled();
    expect(test.initialize[3]).not.toHaveBeenCalled();
    test.close.forEach(close => expect(close).toHaveBeenCalledOnce());
    await test.manager.initialize();
    expect(test.initialize[3]).toHaveBeenCalledOnce();
    test.manager.dispose();
  });

  it("no inicia los siguientes detectores si se cancela durante la carga", async () => {
    const test = initializationTest();
    let release!: () => void;
    test.initialize[0]!.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
    const operation = test.manager.initialize();
    const rejected = expect(operation).rejects.toThrow("cancelada");
    await vi.waitFor(() => expect(test.initialize[0]).toHaveBeenCalledOnce());
    test.manager.dispose();
    release();
    await rejected;
    test.initialize.slice(1).forEach(initialize => expect(initialize).not.toHaveBeenCalled());
  });
});

describe("MediaPipeManager performance scheduling", () => {
  it("mide un cierre bilateral entre turnos de hombros con fotogramas nuevos",()=>{
    const manager = new MediaPipeManager(TEST_CONFIG);
    let score=0;
    const internals=manager as unknown as {faceService:object;upperPoseService:object};
    Object.assign(internals.faceService,{landmarker:{detectForVideo:()=>({
      faceLandmarks:[Array.from({length:478},()=>({x:.5,y:.5,z:0}))],
      facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}],
      faceBlendshapes:[{categories:["eyeBlinkLeft","eyeBlinkRight"].map(categoryName=>({categoryName,score}))}]
    })}});
    Object.assign(internals.upperPoseService,{analyze:(_:unknown,t:number)=>({
      landmarks:createLandmarks(),quality:"good",diagnostics:{detectionTimestampMs:t}
    })});
    const video={srcObject:{},videoWidth:640,videoHeight:480,readyState:4,currentTime:0} as HTMLVideoElement;
    const frames=[0,.9,.9,0].map((v,i)=>{
      score=v;video.currentTime=i*.07;
      return manager.analyzeUpperBodyStaggered(video,i*70);
    });
    expect(frames.filter(f=>f.poseUpdated)).toHaveLength(2);
    expect(frames.flatMap(f=>f.blinkEvents??[])).toEqual([{eye:"both",durationMs:140,startTime:70,endTime:210,timestamp:210}]);
    expect(manager.analyzeUpperBodyStaggered(video,280).blinkEvents).toEqual([]);
  });
  it("alterna Face y Pose en CAM1 y conserva landmarks sin repetir eventos", () => {
    const manager = new MediaPipeManager(TEST_CONFIG);
    const analyzeFace = vi.fn(() => ({
      orientation: { yaw: 0, pitch: 0, roll: 0 },
      landmarks: null, blinkEvents: [{ timestamp: 1, startTime: 0, endTime: 1, durationMs: 1, eye: "both" as const }]
    }));
    const analyzePose = vi.fn(() => ({
      landmarks: createLandmarks(),
      quality: "good" as const,
      requiredLandmarksVisible: true,
      diagnostics: {
        detectionAttempted: true,
        poseDetected: true,
        landmarkCount: 33,
        averageVisibility: 0.9,
        detectionTimestampMs: 1,
        error: null
      }
    }));
    const internals = manager as unknown as {
      faceService: { analyze: typeof analyzeFace; resetTracking: () => void };
      upperPoseService: { analyze: typeof analyzePose };
    };

    internals.faceService = { analyze: analyzeFace, resetTracking: vi.fn() };
    internals.upperPoseService = { analyze: analyzePose };

    const video = {
      srcObject: {} as MediaStream, readyState: 2, videoWidth: 640, videoHeight: 480, currentTime: 0
    } as HTMLVideoElement;
    const first = manager.analyzeUpperBodyStaggered(video, 1);
    video.currentTime = 0.1;
    const second = manager.analyzeUpperBodyStaggered(video, 2);
    video.currentTime = 0.2;
    const third = manager.analyzeUpperBodyStaggered(video, 3);

    expect([first.faceUpdated, first.poseUpdated]).toEqual([true, false]);
    expect([second.faceUpdated, second.poseUpdated]).toEqual([false, true]);
    expect([third.faceUpdated, third.poseUpdated]).toEqual([true, false]);
    expect(analyzeFace).toHaveBeenCalledTimes(2);
    expect(analyzePose).toHaveBeenCalledTimes(1);
    expect(second.poseLandmarks).toHaveLength(17);
    expect(second.poseLandmarks?.[23]).toBeUndefined();
    expect(second.blinkEvents).toEqual([]);
    const stale = manager.analyzeUpperBodyStaggered(video, 1000);
    expect(stale.poseLandmarks).toBeNull();
    expect(stale.headOrientation).toBeNull();
  });
});

const TEST_CONFIG: AnalysisConfig = {
  apiBaseUrl: "http://localhost:3001/api",
  debug: false,
  camera: { idealWidth: 640, idealHeight: 480, idealFrameRate: 30 },
  mediaPipe: {
    wasmBaseUrl: "wasm",
    faceModelUrl: "face",
    upperPoseModelUrl: "upper",
    fullBodyPoseModelUrl: "full",
    upperAnalysisFps: 10,
    fullBodyAnalysisFps: 6,
    minimumVisibility: 0.55
  },
  calibrationDurationMs: 100,
  storageSampleFps: 5,
  batchIntervalMs: 1000,
  batchSize: 10,
  maxBufferedSamples: 100,
  maxBufferedEvents: 100,
  experimentalThresholds: {
    orientationDeviationDegrees: 18,
    headTurnDegrees: 25,
    postureChangeNormalized: 0.12,
    largeMovementNormalized: 0.18
  }
};

function createLandmarks() {
  return Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.9
  }));
}
