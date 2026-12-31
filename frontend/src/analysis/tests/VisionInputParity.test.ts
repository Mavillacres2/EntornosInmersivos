import { HandFeatureExtractor } from "../features/HandFeatureExtractor";
import { describe, expect, it } from "vitest";
import { FaceAnalysisService } from "../mediapipe/FaceAnalysisService";
import { PoseAnalysisService } from "../mediapipe/PoseAnalysisService";
import { HandAnalysisService } from "../mediapipe/HandAnalysisService";
import type { CapturedVisionVideo } from "../mediapipe/VisionVideo";

const points=(count:number)=>Array.from({length:count},()=>({x:.5,y:.5,z:0,visibility:.9}));
const inputs=()=>({
  video:{readyState:2,videoWidth:640,videoHeight:480,currentTime:0,srcObject:{}} as HTMLVideoElement,
  captured:{image:{width:640,height:480} as ImageBitmap,readyState:2,videoWidth:640,videoHeight:480,currentTime:0,srcObject:{}} as CapturedVisionVideo
});

describe("metric parity between video and worker frame inputs",()=>{
  it("mantiene la muñeca con dedos recortados sin estimar apertura y rechaza una palma oculta",()=>{
    const service=new HandAnalysisService();
    const hand=points(21);
    hand[8]!.x=1.05;
    Object.assign(service,{model:{detectForVideo:()=>({landmarks:[hand],handedness:[[{categoryName:"Right",score:.93}]]})}});
    const video=inputs().captured;
    const extractor=new HandFeatureExtractor();
    const detected=service.analyze(video,10);
    expect(detected[0]?.landmarks[8]?.visibility).toBe(0);
    expect(extractor.extract(detected,10)[0]?.openness).toBeNull();
    hand[0]!.x=.55;
    expect(extractor.extract(service.analyze(video,110),110)[0]?.speed).toBeCloseTo(.5);
    hand[5]!.y=-.02;
    expect(service.analyze(video,210)).toHaveLength(0);
  });
  it("produce la misma orientación y los mismos parpadeos con resultados idénticos del modelo",()=>{
    let score=0;
    const result=()=>({faceLandmarks:[points(478)],
      facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}],
      faceBlendshapes:[{categories:[{categoryName:"eyeBlinkLeft",score},{categoryName:"eyeBlinkRight",score}]}]});
    const original=new FaceAnalysisService(),worker=new FaceAnalysisService();
    Object.assign(original,{landmarker:{detectForVideo:result}});Object.assign(worker,{landmarker:{detectForVideo:result}});
    const {video,captured}=inputs();let blinkCount=0;
    for(const [index,value] of [0,.9,.9,0,0,0].entries()){
      score=value;video.currentTime=captured.currentTime=index*.05;
      const expected=original.analyze(video,index*50),actual=worker.analyze(captured,index*50);
      expect(actual).toEqual(expected);blinkCount+=actual.blinkEvents?.length??0;
    }
    expect(blinkCount).toBeGreaterThan(0);
  });

  it("conserva las poses, visibilidad, manos y marcas de tiempo al cambiar solo el tipo de entrada",()=>{
    const {video,captured}=inputs();
    const poseResult=()=>({landmarks:[points(33)]});
    const originalPose=new PoseAnalysisService(.55,[11,12]),workerPose=new PoseAnalysisService(.55,[11,12]);
    Object.assign(originalPose,{landmarker:{detectForVideo:poseResult}});Object.assign(workerPose,{landmarker:{detectForVideo:poseResult}});
    expect(workerPose.analyze(captured,123)).toEqual(originalPose.analyze(video,123));
    const handResult=()=>({landmarks:[points(21)],handedness:[[{categoryName:"Left",score:.95}]]});
    const originalHand=new HandAnalysisService(),workerHand=new HandAnalysisService();
    Object.assign(originalHand,{model:{detectForVideo:handResult}});Object.assign(workerHand,{model:{detectForVideo:handResult}});
    expect(workerHand.analyze(captured,123)).toEqual(originalHand.analyze(video,123));
  });
});
