import { afterEach, describe, expect, it, vi } from "vitest";
import { ANALYSIS_CONFIG } from "../config/AnalysisConfig";
import { MediaPipeRuntime as MediaPipeManager } from "../mediapipe/MediaPipeRuntime";
import { HandAnalysisService } from "../mediapipe/HandAnalysisService";
import { FaceAnalysisService } from "../mediapipe/FaceAnalysisService";
import { PoseAnalysisService } from "../mediapipe/PoseAnalysisService";

const points = (count: number) => Array.from({ length: count }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
const video = () => ({ srcObject: {}, readyState: 2, videoWidth: 640, videoHeight: 480, currentTime: 0 }) as HTMLVideoElement;
afterEach(() => vi.unstubAllGlobals());

describe("servicios de visión", () => {
  it("separa manos con la misma etiqueta solo con muñecas claras", () => {
    const service = new HandAnalysisService();
    const pose = points(33);
    pose[15]!.x = .25;
    pose[16]!.x = .75;
    const landmarks = [points(21),points(21)];
    landmarks[0]![0]!.x = .26;
    landmarks[1]![0]!.x = .74;
    const handedness = landmarks.map(()=>[{categoryName:"Right",score:.95}]);
    Object.assign(service,{model:{detectForVideo:()=>({landmarks,handedness})}});
    expect(service.analyze(video(),10,pose).map(h=>h.side)).toEqual(["left","right"]);
    pose[15]!.visibility = .2;
    expect(service.analyze(video(),20,pose)).toHaveLength(1);
  });
  it("exige todos los puntos de encuadre dentro de la imagen y rechaza varias personas", () => {
    const service = new PoseAnalysisService(0.55, [11, 12, 23, 24, 25, 26, 27, 28, 31, 32]);
    const result = { landmarks: [points(33)] };
    Object.assign(service, { landmarker: { detectForVideo: () => result, close: () => undefined } });
    expect(service.analyze(video(), 0).requiredLandmarksVisible).toBe(true);
    result.landmarks[0]![31]!.y = 1.2;
    expect(service.analyze(video(), 100).requiredLandmarksVisible).toBe(false);
    result.landmarks.push(points(33));
    expect(service.analyze(video(), 200).landmarks).toBeNull();
  });

  it("rechaza rostro cortado o más de un rostro sin elegir otra persona", () => {
    const service = new FaceAnalysisService();
    const result = { faceLandmarks: [points(478)], faceBlendshapes: [], facialTransformationMatrixes: [] };
    Object.assign(service, { landmarker: { detectForVideo: () => result, close: () => undefined } });
    const v = video();
    result.faceLandmarks[0]![10]!.y = -0.1;
    expect(service.analyze(v, 0).landmarks).toBeNull();
    v.currentTime = 0.1;
    result.faceLandmarks[0]![10]!.y = 0.5;
    result.faceLandmarks.push(points(478));
    expect(service.analyze(v, 100).landmarks).toBeNull();
  });
  it("alterna Pose/Hands, no infiere dos veces el mismo frame y caduca resultados", () => {
    const manager = new MediaPipeManager(ANALYSIS_CONFIG);
    const internal = manager as unknown as { fullBodyPoseService: PoseAnalysisService; handService: HandAnalysisService };
    const pose = vi.spyOn(internal.fullBodyPoseService, "analyze").mockImplementation((_video, time) => ({
      landmarks: points(33), quality: "good", requiredLandmarksVisible: true,
      diagnostics: { detectionAttempted: true, poseDetected: true, landmarkCount: 33,
        averageVisibility: 0.9, detectionTimestampMs: time, error: null }
    }));
    const hands = vi.spyOn(internal.handService, "analyze").mockReturnValue([
      { side: "left", handednessConfidence: 0.9, landmarks: points(21) }
    ]);
    const v = video();
    expect(manager.analyzeFullBody(v, 10).poseUpdated).toBe(true);
    expect(manager.analyzeFullBody(v, 20).handsUpdated).toBe(false);
    v.currentTime = 0.1;
    expect(manager.analyzeFullBody(v, 100).hands?.length).toBe(1);
    expect(pose).toHaveBeenCalledTimes(1);
    expect(hands).toHaveBeenCalledTimes(1);
    const stale = manager.analyzeFullBody(v, 1000);
    expect(stale.hands).toEqual([]);
    expect(stale.poseLandmarks).toBeNull();
    v.srcObject = {} as MediaStream; v.currentTime = 0.2;
    const switched = manager.analyzeFullBody(v, 1100);
    expect(switched.hands).toEqual([]);
    expect(switched.poseUpdated).toBe(true);
    manager.dispose();
  });

  it("conserva la palma visible sin usar la punta recortada y rechaza lateralidad incierta", () => {
    const service = new HandAnalysisService();
    const result = { landmarks: [points(21)], handedness: [[{ categoryName: "Left", score: 0.95 }]] };
    Object.assign(service, { model: { detectForVideo: () => result, close: () => undefined } });
    expect(service.analyze(video(), 0)[0]?.landmarks).toHaveLength(21);
    result.landmarks[0][20].x = 1.2;
    expect(service.analyze(video(), 10)[0]?.landmarks[20]?.visibility).toBe(0);
    result.landmarks[0][0].x = -0.01;
    expect(service.analyze(video(), 15)).toEqual([]);
    result.landmarks[0][0].x = 0.5;
    result.landmarks[0][20].x = 0.5;
    result.handedness[0][0].score = 0.4;
    expect(service.analyze(video(), 20)).toEqual([]);
    result.handedness[0][0].score = 0.95;
    expect(service.analyze(video(), 30)[0]?.side).toBe("left");
    service.close();
    expect(service.analyze(video(), 40)).toEqual([]);
  });

  it("limpia rostro y orientación al perder detección, sin repetir inferencia", () => {
    vi.stubGlobal("HTMLMediaElement", { HAVE_CURRENT_DATA: 2 });
    const service = new FaceAnalysisService();
    const result = { faceLandmarks: [points(478)], faceBlendshapes: [],
      facialTransformationMatrixes: [{ data: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] }] };
    const detect = vi.fn(() => result);
    Object.assign(service, { landmarker: { detectForVideo: detect, close: () => undefined } });
    const v = video();
    expect(service.analyze(v, 0).landmarks).toHaveLength(478);
    expect(service.analyze(v, 10).orientation).toBeNull();
    expect(detect).toHaveBeenCalledTimes(1);
    result.faceLandmarks = []; v.currentTime = 0.1;
    expect(service.analyze(v, 100).landmarks).toBeNull();
    service.close();
  });
});
