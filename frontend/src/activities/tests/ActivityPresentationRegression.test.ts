import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeshBuilder, NullEngine, Scene } from "@babylonjs/core";
import { CanvasResponseAnimation } from "../ActivityVisuals";
import { CPTActivity } from "../CPTActivity";
import { DEFAULT_CPT_SESSION_CONFIG } from "../CPTTypes";
import { CPTMetricsManager } from "../../metrics/CPTMetricsManager";
import type { CPTDistractorManager } from "../../distractors/CPTDistractorManager";
import { VisualDiscriminationController } from "../visual-discrimination/VisualDiscriminationController";
import { DEFAULT_VISUAL_DISCRIMINATION_CONFIG } from "../visual-discrimination/VisualDiscriminationConfig";
import type { VisualDiscriminationDistractorManager } from "../visual-discrimination/VisualDiscriminationDistractorManager";
import type { FaceIndex, FaceSet } from "../visual-discrimination/VisualDiscriminationTypes";
import type { TrialLogger } from "../visual-discrimination/TrialLogger";
import type { CPTVisuals } from "../CPTVisuals";
import type { VisualDiscriminationVisuals } from "../visual-discrimination/VisualDiscriminationVisuals";

vi.mock("../CPTVisuals",()=>({CPTVisuals:class {
  text=vi.fn();countdown=vi.fn();letter=vi.fn();blank=vi.fn();sendLetter=vi.fn();stop=vi.fn();dispose=vi.fn();
}}));
vi.mock("../visual-discrimination/VisualDiscriminationVisuals",()=>({VisualDiscriminationVisuals:class {
  text=vi.fn();background=vi.fn();drawChoiceFrames=vi.fn();captureChoices=vi.fn();select=vi.fn();stop=vi.fn();dispose=vi.fn();
}}));

const engines: NullEngine[]=[],activities: Array<{dispose():void}>=[];
beforeEach(()=>{
  vi.useFakeTimers({toFake:["setTimeout","clearTimeout","Date","performance"]});
  vi.stubGlobal('window',{setTimeout:(fn:()=>void,ms:number)=>setTimeout(fn,ms),clearTimeout:(id:ReturnType<typeof setTimeout>)=>clearTimeout(id),
    addEventListener:vi.fn(),removeEventListener:vi.fn(),matchMedia:()=>({matches:false}),innerWidth:1280,innerHeight:800,devicePixelRatio:1});
  vi.stubGlobal('document',{getElementById:()=>null,addEventListener:vi.fn(),removeEventListener:vi.fn()});
  vi.spyOn(Math,'random').mockReturnValue(0);
});
afterEach(()=>{
  activities.splice(0).forEach(activity=>activity.dispose());engines.splice(0).forEach(engine=>engine.dispose());
  vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();
});
function scene(){const engine=new NullEngine();engines.push(engine);return new Scene(engine);}
function telemetry(){return {onStateChange:vi.fn(),onBlockStart:vi.fn(),onTrialStart:vi.fn(),onTrialEnd:vi.fn(),onDistractor:vi.fn(),onActivityResult:vi.fn()};}

interface CPTHarness {state:string;visuals:CPTVisuals;currentStimulus:string|null;startBlock(index:number):void;startPractice():void;registerStudentResponse():void;}
function cpt(probability:number){
  const s=scene(),metrics=new CPTMetricsManager(),sink=telemetry();
  const config={...DEFAULT_CPT_SESSION_CONFIG,targetProbability:probability,blocks:[{...DEFAULT_CPT_SESSION_CONFIG.blocks[0]}]};
  const distractors={disableAll:vi.fn(),prepareAudio:vi.fn(),setCondition:vi.fn(),playResponseCue:vi.fn(),dispose:vi.fn()};
  const activity=new CPTActivity({scene:s,cptScreenMesh:MeshBuilder.CreatePlane('screen',{},s),metricsManager:metrics,
    distractorManager:distractors as unknown as CPTDistractorManager,config,telemetry:sink});
  activities.push(activity);metrics.startSession(config.blocks);
  return {h:activity as unknown as CPTHarness,metrics,config,sink};
}

describe('CPT keeps cognitive timing and results with the new mail presentation',()=>{
  it.each([1,0])('records hits/commissions before the animation, probability=%s',probability=>{
    const {h,metrics,config,sink}=cpt(probability);h.startBlock(0);vi.advanceTimersByTime(500+137);
    const send=vi.spyOn(h.visuals,'sendLetter').mockImplementation(()=>{
      expect(metrics.getSessionResults()!.totalTrials).toBe(1);
      expect(sink.onTrialEnd).toHaveBeenCalledOnce();
    });
    h.registerStudentResponse();h.registerStudentResponse();
    const result=metrics.getSessionResults()!,trial=result.trials[0];
    expect(trial.hit).toBe(probability===1);expect(trial.commissionError).toBe(probability===0);
    expect(trial.reactionTimeMs).toBe(probability===1?137:null);
    expect(trial.stimulusStartedAt).toBe(500);expect(trial.stimulusEndedAt).toBe(637);
    expect(send).toHaveBeenCalledOnce();expect(result.totalTrials).toBe(1);
    vi.advanceTimersByTime(config.interStimulusIntervalMs-1);expect(sink.onTrialStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
  });
  it.each([1,0])('keeps omissions and correct rejections on the original 700 ms deadline, probability=%s',probability=>{
    const {h,metrics}=cpt(probability);h.startBlock(0);vi.advanceTimersByTime(1199);
    expect(metrics.getSessionResults()!.totalTrials).toBe(0);vi.advanceTimersByTime(1);
    const trial=metrics.getSessionResults()!.trials[0];
    expect(trial.omission).toBe(probability===1);expect(trial.correctRejection).toBe(probability===0);
    expect(trial.stimulusEndedAt-trial.stimulusStartedAt).toBe(700);expect(h.visuals.sendLetter).not.toHaveBeenCalled();
  });
  it('does not include practice responses in cognitive results',()=>{
    const {h,metrics}=cpt(1);h.startPractice();vi.advanceTimersByTime(930);h.registerStudentResponse();
    expect(h.visuals.sendLetter).toHaveBeenCalledOnce();expect(metrics.getSessionResults()!.totalTrials).toBe(0);
  });
  it('finishes a block at the original deadline even after a response',()=>{
    const {h,config,sink}=cpt(1);config.blocks[0].durationMs=700;
    h.startBlock(0);vi.advanceTimersByTime(650);h.registerStudentResponse();vi.advanceTimersByTime(50);
    expect(h.state).toBe('finished');expect(sink.onActivityResult).toHaveBeenCalledOnce();
  });
});

interface FaceHarness {
  state:string;currentFaceSet:FaceSet|null;visuals:VisualDiscriminationVisuals;trialLogger:TrialLogger;
  faceHitBoxes:unknown[];itiTimeoutId:number|null;
  startEvaluation():Promise<void>;startPractice():void;registerResponse(index:FaceIndex):void;
}
function faces(){
  const s=scene(),sink=telemetry();
  const config={...DEFAULT_VISUAL_DISCRIMINATION_CONFIG,blockTypes:['none' as const],trialsPerBlock:2};
  const distractors={disableAll:vi.fn(),prepareAudio:vi.fn(),scheduleForTrial:vi.fn(),cancelTrialDistractor:vi.fn(),playResponseCue:vi.fn(),dispose:vi.fn(),
    getActiveEvent:()=>({distractorActive:false,distractorType:'none',distractorId:null,actualOnsetOffsetMs:null,durationMs:null})};
  const activity=new VisualDiscriminationController({scene:s,activityPanelMesh:MeshBuilder.CreatePlane('screen',{},s),config,
    distractorManager:distractors as unknown as VisualDiscriminationDistractorManager,telemetry:sink});
  Object.assign(activity,{renderFaceTrial:vi.fn(),renderTextScreen:vi.fn(),renderBlankTrial:vi.fn()});
  activities.push(activity);return {h:activity as unknown as FaceHarness,sink,config};
}
describe('portrait selection keeps the original choice, hit boxes and trial log',()=>{
  it.each([true,false])('keeps actual accuracy and RT, correct selection=%s',async correct=>{
    const {h,sink}=faces();await h.startEvaluation();vi.advanceTimersByTime(700+137);
    const selected=(correct?h.currentFaceSet!.correctIndex:(h.currentFaceSet!.correctIndex+1)%3) as FaceIndex;
    const originalFaceSet=h.currentFaceSet!;
    expect(h.faceHitBoxes).toHaveLength(3);
    vi.spyOn(h.visuals,'select').mockImplementation((index,practice)=>{
      expect(index).toBe(selected);expect(practice).toBe(false);
      expect(h.trialLogger.getTrials()).toHaveLength(1);expect(h.faceHitBoxes).toHaveLength(0);
      expect(h.itiTimeoutId).not.toBeNull();
    });
    h.registerResponse(selected);h.registerResponse(selected);
    const log=h.trialLogger.getTrials()[0];
    expect(log.selectedIndex).toBe(selected);expect(log.isCorrect).toBe(correct);expect(log.rtMs).toBe(137);
    expect(log.isOmission).toBe(false);expect(log.stimulusOnsetMs).toBe(700);expect(log.responseTimestampMs).toBe(837);
    expect(log.faceSetId).toBe(originalFaceSet.id);expect(log.generatorSeed).toBe(originalFaceSet.seed);
    expect(log.changedFeatures).toEqual(originalFaceSet.changedFeatures);expect(h.visuals.select).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(299);expect(sink.onTrialStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
  });
  it('keeps the original response window and omission record without animating a choice',async()=>{
    const {h,config}=faces();await h.startEvaluation();vi.advanceTimersByTime(700+config.responseWindowMs-1);
    expect(h.trialLogger.getTrials()).toHaveLength(0);vi.advanceTimersByTime(1);
    const log=h.trialLogger.getTrials()[0];expect(log.isOmission).toBe(true);expect(log.selectedIndex).toBeNull();
    expect(log.rtMs).toBeNull();expect(h.visuals.select).not.toHaveBeenCalled();
  });
  it('preserves the 900 ms practice feedback and excludes practice from the official log',()=>{
    const {h}=faces();h.startPractice();vi.advanceTimersByTime(650+137);
    h.registerResponse(h.currentFaceSet!.correctIndex);
    expect(h.state).toBe('practice-feedback');expect(h.trialLogger.getTrials()).toHaveLength(0);
    expect(h.visuals.select).toHaveBeenCalledWith(expect.any(Number),true);
    vi.advanceTimersByTime(899);expect(h.state).toBe('practice-feedback');vi.advanceTimersByTime(1);expect(h.state).toBe('practice');
  });
});

describe('response animation cannot extend the next stimulus or survive cleanup',()=>{
  it.each([false,true])('finishes inside even a short inter-trial interval, reduced motion=%s',reduced=>{
    window.matchMedia=vi.fn().mockReturnValue({matches:reduced});
    const s=scene(),animation=new CanvasResponseAnimation(s),frame=vi.fn(),end=vi.fn();
    animation.start(300,520,frame,end);vi.advanceTimersByTime(251);s.onBeforeRenderObservable.notifyObservers(s);
    expect(end).toHaveBeenCalledOnce();expect(s.onBeforeRenderObservable.hasObservers()).toBe(false);
    expect(frame.mock.calls[0][1]).toBe(reduced);
  });
  it('stops and restores presentation once on interruption without creating timers of its own',()=>{
    const s=scene(),animation=new CanvasResponseAnimation(s),end=vi.fn(),frame=vi.fn();
    const before=vi.getTimerCount();animation.start(800,520,frame,end);expect(vi.getTimerCount()).toBe(before);
    animation.stop();animation.stop();expect(end).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(0);expect(s.onBeforeRenderObservable.hasObservers()).toBe(false);
  });
});
