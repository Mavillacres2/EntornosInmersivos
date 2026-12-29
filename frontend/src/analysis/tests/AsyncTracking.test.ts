import { afterEach, describe, expect, it, vi } from "vitest";
import { ANALYSIS_CONFIG } from "../config/AnalysisConfig";
import { ActivityContextAdapter } from "../synchronization/ActivityContextAdapter";
import { BehaviorTrackingManager } from "../tracking/BehaviorTrackingManager";
import type { UpperBodyAnalysisFrame } from "../types/AnalysisTypes";

function setup(){
  let nextId=0;const callbacks=new Map<number,FrameRequestCallback>();
  vi.stubGlobal("window",{requestAnimationFrame:(callback:FrameRequestCallback)=>{callbacks.set(++nextId,callback);return nextId;},cancelAnimationFrame:(id:number)=>callbacks.delete(id)});
  const adapter=new ActivityContextAdapter();adapter.startSession("session-1",0);adapter.setScenario("classroom","go-no-go","attempt-1");
  let resolve!:(frame:UpperBodyAnalysisFrame)=>void;
  const pending=new Promise<UpperBodyAnalysisFrame>(done=>{resolve=done;});
  const media={initialize:async()=>{},resetUpperBodyAnalysis:vi.fn(),resetBodyAnalysis:vi.fn(),analyzeUpperBodyStaggered:vi.fn(()=>pending)};
  const sink={start:vi.fn(),recordFeatures:vi.fn(),recordBehaviorEvent:vi.fn()};
  const video={srcObject:{},videoWidth:640,videoHeight:480};
  const manager=new BehaviorTrackingManager(ANALYSIS_CONFIG,{getVideoElement:()=>video} as never,media as never,sink as never,adapter);
  const fire=(timestamp=1000)=>{const [id,callback]=[...callbacks.entries()][0]!;callbacks.delete(id);callback(timestamp);};
  const frame:UpperBodyAnalysisFrame={timestampMs:1000,headOrientation:null,faceLandmarks:null,faceDetected:false,faceUpdated:false,poseLandmarks:null,poseUpdated:false,quality:"unavailable"};
  return {callbacks,adapter,resolve,media,sink,manager,fire,frame,video};
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

describe("asynchronous analysis lifecycle",()=>{
  it("CAM1 descarta fotogramas congelados, registra el fallo y vuelve a medir con video nuevo", async () => {
    const test = setup();
    const video = Object.assign(test.video, { currentTime: 1, readyState: 4, paused: false, play: vi.fn(async () => {}) });
    const pose = Array.from({length: 33}, (_, i) => ({ x: i === 11 ? 0.4 : 0.6, y: 0.5, z: 0, visibility: 1 }));
    Object.assign(test.media, { analyzeFullBody: vi.fn(async () => { throw new Error("CAM2 ausente"); }) });
    test.manager.start();
    const start = performance.now();
    const tick = async (time: number) => {
      test.fire(start + time);
      await vi.waitFor(() => expect(test.callbacks.size).toBe(1));
    };
    test.resolve({ ...test.frame, poseLandmarks: pose, poseUpdated: true, poseQuality: "good" });
    await tick(1000);
    await tick(2000);
    await tick(3000);
    expect(video.play).toHaveBeenCalledOnce();
    expect(test.sink.recordBehaviorEvent).toHaveBeenCalledWith("ANALYSIS_ERROR",
      expect.objectContaining({cameraRole: "upper-body"}), expect.any(Number), expect.any(Object));
    expect(test.media.analyzeUpperBodyStaggered).toHaveBeenCalledOnce();
    expect(test.manager.getPerformance().upperAnalysisFps).toBe(0);
    expect(test.sink.recordFeatures.mock.calls.at(-1)?.[0].trunk.available).toBe(false);
    video.currentTime = 2;
    await tick(4000);
    await tick(5000);
    expect(test.media.analyzeUpperBodyStaggered).toHaveBeenCalledTimes(2);
    expect(test.sink.recordFeatures.mock.calls.at(-1)?.[0].trunk.available).toBe(true);
    test.manager.stop();
  });

  it("deja de guardar mediciones antiguas si el análisis falla después de una detección",async()=>{
    const test=setup();
    const pose=Array.from({length:33},(_,i)=>({x:i===11?0.4:i===12?0.6:0.5,y:0.5,z:0,visibility:1}));
    Object.assign(test.media,{analyzeFullBody:vi.fn(async()=>{throw new Error('worker failed');})});
    test.manager.start();test.fire();
    test.resolve({...test.frame,poseLandmarks:pose,poseUpdated:true,poseQuality:'good'});
    await vi.waitFor(()=>expect(test.callbacks.size).toBe(1));
    expect(test.sink.recordFeatures.mock.calls.at(-1)?.[0].trunk.available).toBe(true);
    test.fire(2000);
    await vi.waitFor(()=>expect(test.callbacks.size).toBe(1));
    expect(test.sink.recordFeatures.mock.calls.at(-1)?.[0].trunk.available).toBe(false);
    expect(test.sink.recordFeatures.mock.calls.at(-1)?.[0].trunk.movementMagnitude).toBeNull();
    test.manager.stop();
  });
  it("comprueba y calibra solo CAM1 sin solicitar inferencias ni datos de CAM2", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("window", {
      requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16),
      cancelAnimationFrame: (id: number) => clearTimeout(id)
    });
    vi.stubGlobal("HTMLMediaElement", { HAVE_CURRENT_DATA: 2 });
    const upper = { readyState: 2, videoWidth: 640, videoHeight: 480, paused: false,
      get currentTime() { return performance.now() / 1000; },
      srcObject: { active: true, getVideoTracks: () => [{ readyState: "live" }] } };
    const full = { readyState: 0, videoWidth: 0, videoHeight: 0, srcObject: null };
    const frame: UpperBodyAnalysisFrame = { timestampMs: 0, headOrientation: { yaw: 10, pitch: 2, roll: -1 },
      faceLandmarks: [], faceDetected: true, faceUpdated: true,
      poseLandmarks: Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 })),
      poseUpdated: true, quality: "good", poseQuality: "good" };
    const media = { initialize: vi.fn(async () => {}), analyzeUpperBody: vi.fn(async () => frame),
      analyzeFullBody: vi.fn(), resetUpperBodyAnalysis: vi.fn(), resetBodyAnalysis: vi.fn() };
    const sink = { recordFeatures: vi.fn(), recordBehaviorEvent: vi.fn() };
    const manager = new BehaviorTrackingManager(ANALYSIS_CONFIG,
      { getVideoElement: (role: string) => role === "upper-body" ? upper : full } as never,
      media as never, sink as never, new ActivityContextAdapter());
    const collapsed = manager.checkCameraPosition();
    await vi.advanceTimersByTimeAsync(1200);
    expect((await collapsed).hipCoverage?.visible).toBe(0);
    media.analyzeUpperBody.mockClear();
    frame.poseLandmarks![11]!.x = 0.35;
    frame.poseLandmarks![12]!.x = 0.65;
    frame.poseLandmarks![23]!.y = 0.8;
    frame.poseLandmarks![24]!.y = 0.8;
    const check = manager.checkCameraPosition();
    await vi.advanceTimersByTimeAsync(1200);
    expect(await check).toMatchObject({ upperBody: { adequate: true, quality: "good" },
      fullBody: { adequate: false, quality: "unavailable" } });
    expect(media.analyzeUpperBody).toHaveBeenCalledTimes(8);
    expect((await check).upperBody.message).toContain("caderas visibles");
    frame.poseLandmarks![23]!.y = 1.2;
    const partial = manager.checkCameraPosition();
    await vi.advanceTimersByTimeAsync(1200);
    expect((await partial).upperBody).toMatchObject({adequate:true,message:expect.stringContaining("medición parcial")});
    frame.poseLandmarks![23]!.y = 0.8;
    const calibration = manager.calibrateHead();
    await vi.advanceTimersByTimeAsync(3100);
    expect(await calibration).toMatchObject({ baselineYaw: 10, baselinePitch: 2, baselineRoll: -1 });
    expect((await calibration).sampleCount).toBeGreaterThanOrEqual(6);
    expect(media.analyzeFullBody).not.toHaveBeenCalled();
    expect(sink.recordFeatures).not.toHaveBeenCalled();
    // A frozen webcam is not a valid framing check, even if its last detection was good.
    Object.defineProperty(upper, "currentTime", { value: upper.currentTime, configurable: true });
    const frozenCheck = manager.checkCameraPosition();
    await vi.advanceTimersByTimeAsync(1200);
    expect(await frozenCheck).toMatchObject({ upperBody: { adequate: false, quality: "low" } });
  });

  it("no acumula fotogramas y conserva el contexto capturado aunque cambie el escenario antes de responder",async()=>{
    const test=setup();test.manager.start();test.fire();
    expect(test.media.analyzeUpperBodyStaggered).toHaveBeenCalledOnce();expect(test.callbacks.size).toBe(0);
    test.adapter.setScenario("space-station","cpt","attempt-2");test.resolve(test.frame);
    await vi.waitFor(()=>expect(test.callbacks.size).toBe(1));
    expect(test.sink.recordFeatures).toHaveBeenCalledWith(expect.any(Object),expect.objectContaining({scenarioId:"classroom",attemptId:"attempt-1",elapsedSessionTimeMs:1000}),expect.any(String));
    test.manager.stop();expect(test.callbacks.size).toBe(0);
  });

  it("descarta una inferencia pendiente al pausar y no crea un segundo bucle al reanudar",async()=>{
    const test=setup();test.manager.start();test.fire();test.manager.pause();test.manager.resume();
    expect(test.callbacks.size).toBe(1);test.resolve(test.frame);
    await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(test.sink.recordFeatures).not.toHaveBeenCalled();expect(test.callbacks.size).toBe(1);test.manager.stop();
  });

  it("el preview detenido no entrega detecciones antiguas ni vuelve a programarse",async()=>{
    const test=setup(),listener=vi.fn();await test.manager.startCameraPreview(listener);test.fire();
    test.manager.stopCameraPreview();test.resolve(test.frame);
    await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();expect(test.callbacks.size).toBe(0);test.manager.stop();
  });
});
