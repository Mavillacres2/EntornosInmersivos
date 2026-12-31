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
import { TrialScheduler } from "../visual-discrimination/TrialScheduler";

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
function cpt(probability:number,fullSession=false){
  const s=scene(),metrics=new CPTMetricsManager(),sink=telemetry();
  const config={...DEFAULT_CPT_SESSION_CONFIG,targetProbability:probability,blocks:(fullSession?DEFAULT_CPT_SESSION_CONFIG.blocks:[DEFAULT_CPT_SESSION_CONFIG.blocks[0]]).map(block=>({...block}))};
  const distractors={disableAll:vi.fn(),prepareAudio:vi.fn(),setCondition:vi.fn(),playResponseCue:vi.fn(),dispose:vi.fn()};
  const activity=new CPTActivity({scene:s,cptScreenMesh:MeshBuilder.CreatePlane('screen',{},s),metricsManager:metrics,
    distractorManager:distractors as unknown as CPTDistractorManager,config,telemetry:sink});
  activities.push(activity);metrics.startSession(config.blocks);
  return {h:activity as unknown as CPTHarness,metrics,config,sink,distractors};
}

describe('CPT keeps cognitive timing and results with the new mail presentation',()=>{
  it("equilibra 32 letras y 8 objetivos por minuto sin depender de la rapidez",()=>{
    const {h,metrics,sink}=cpt(.25,true);
    h.startBlock(0);
    for (let i=0;i<2700;i++) {
      vi.advanceTimersByTime(100);
      if (h.currentStimulus==="X" && i<1400) h.registerStudentResponse();
    }
    const trials=metrics.getSessionResults()!.trials;
    expect(trials).toHaveLength(128);
    for (let block=1;block<=4;block++) {
      const rows=trials.filter(t=>t.blockNumber===block);
      expect(rows).toHaveLength(32);
      expect(rows.filter(t=>t.isTarget)).toHaveLength(8);
      expect(rows.map(t=>t.stimulus).join("")).not.toContain("XX");
      expect(rows.map(t=>t.stimulus).join("")).not.toMatch(/[^X]{7}/);
    }
    expect(sink.onActivityResult).toHaveBeenCalledWith(expect.objectContaining({protocolVersion:"cpt-balanced-v2"}));
  });
  it('keeps four 60 second deadlines when the final stimulus is answered, with 10 second rests and unchanged practice',()=>{
    const {h,config,sink,metrics}=cpt(1,true);
    expect(config.practiceTrials).toBe(8);expect(config.restDurationMs).toBe(10000);
    expect(config.stimulusDurationMs).toBe(1000);expect(config.interStimulusIntervalMs).toBe(800);
    expect(config.blocks.map(block=>block.durationMs)).toEqual([60000,60000,60000,60000]);
    h.startBlock(0);
    for(let block=0;block<4;block++){
      vi.advanceTimersByTime(59999);expect(h.state).toBe('running-block');
      expect(h.currentStimulus).toBe(config.targetLetter);h.registerStudentResponse();
      vi.advanceTimersByTime(1);expect(h.state).toBe(block===3?'finished':'resting');
      if(block<3){vi.advanceTimersByTime(9999);expect(h.state).toBe('resting');vi.advanceTimersByTime(1);expect(h.state).toBe('running-block');}
    }
    expect(metrics.getSessionResults()!.totalDurationMs).toBe(240000+3*10000);
    expect(sink.onActivityResult).toHaveBeenCalledOnce();
  });
  it('completes the final 1000 ms response window when it crosses the configured block deadline',()=>{
    const {h,metrics,config,sink}=cpt(1);h.startBlock(0);
    vi.advanceTimersByTime(config.blocks[0].durationMs);
    expect(h.state).toBe('running-block');expect(sink.onActivityResult).not.toHaveBeenCalled();
    vi.advanceTimersByTime(899);expect(h.state).toBe('running-block');
    vi.advanceTimersByTime(1);expect(h.state).toBe('finished');
    const result=metrics.getSessionResults()!,last=result.trials.at(-1)!;
    expect(last.stimulusStartedAt).toBe(59900);expect(last.stimulusEndedAt).toBe(60900);
    expect(last.stimulusEndedAt-last.stimulusStartedAt).toBe(config.stimulusDurationMs);
    expect(last.omission).toBe(true);expect(last.reactionTimeMs).toBeNull();
    expect(result.totalDurationMs).toBe(60900);expect(sink.onActivityResult).toHaveBeenCalledOnce();
  });
  it.each([1,0])('records hits/commissions before the animation, probability=%s',probability=>{
    const {h,metrics,config,sink,distractors}=cpt(probability);h.startBlock(0);vi.advanceTimersByTime(500+137);
    const send=vi.spyOn(h.visuals,'sendLetter').mockImplementation(()=>{
      expect(metrics.getSessionResults()!.totalTrials).toBe(1);
      expect(sink.onTrialEnd).toHaveBeenCalledOnce();
    });
    h.registerStudentResponse();h.registerStudentResponse();
    const result=metrics.getSessionResults()!,trial=result.trials[0];
    expect(distractors.playResponseCue).not.toHaveBeenCalled();
    expect(trial.hit).toBe(probability===1);expect(trial.commissionError).toBe(probability===0);
    expect(trial.reactionTimeMs).toBe(probability===1?137:null);
    expect(trial.stimulusStartedAt).toBe(500);expect(trial.stimulusEndedAt).toBe(637);
    expect(send).toHaveBeenCalledOnce();expect(result.totalTrials).toBe(1);
    vi.advanceTimersByTime(config.interStimulusIntervalMs-1);expect(sink.onTrialStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
  });
  it.each([1,0])('keeps omissions and correct rejections on the configured 1000 ms deadline, probability=%s',probability=>{
    const {h,metrics,config,sink}=cpt(probability);h.startBlock(0);
    vi.advanceTimersByTime(500+config.stimulusDurationMs-1);
    expect(metrics.getSessionResults()!.totalTrials).toBe(0);vi.advanceTimersByTime(1);
    const trial=metrics.getSessionResults()!.trials[0];
    expect(trial.omission).toBe(probability===1);expect(trial.correctRejection).toBe(probability===0);
    expect(trial.stimulusEndedAt-trial.stimulusStartedAt).toBe(config.stimulusDurationMs);
    h.registerStudentResponse();
    expect(metrics.getSessionResults()!.totalTrials).toBe(1);expect(sink.onTrialEnd).toHaveBeenCalledOnce();
    expect(h.visuals.sendLetter).not.toHaveBeenCalled();
    vi.advanceTimersByTime(config.interStimulusIntervalMs-1);expect(sink.onTrialStart).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
  });
  it.each([1,0])('accepts a response after 700 ms while the 1000 ms window is still open, probability=%s',probability=>{
    const {h,metrics,sink}=cpt(probability);h.startBlock(0);vi.advanceTimersByTime(500+900);
    expect(metrics.getSessionResults()!.totalTrials).toBe(0);
    h.registerStudentResponse();h.registerStudentResponse();
    const result=metrics.getSessionResults()!,trial=result.trials[0];
    expect(result.totalTrials).toBe(1);expect(trial.hit).toBe(probability===1);
    expect(trial.commissionError).toBe(probability===0);expect(trial.omission).toBe(false);
    expect(trial.reactionTimeMs).toBe(probability===1?900:null);
    expect(trial.stimulusEndedAt-trial.stimulusStartedAt).toBe(900);
    expect(sink.onTrialEnd).toHaveBeenCalledOnce();expect(h.visuals.sendLetter).toHaveBeenCalledOnce();
  });
  it('does not include practice responses in cognitive results',()=>{
    const {h,metrics,config}=cpt(1);h.startPractice();
    vi.advanceTimersByTime(config.interStimulusIntervalMs-1);expect(h.currentStimulus).toBeNull();
    vi.advanceTimersByTime(1);expect(h.currentStimulus).toBe(config.targetLetter);
    vi.advanceTimersByTime(900);h.registerStudentResponse();h.registerStudentResponse();
    expect(h.visuals.sendLetter).toHaveBeenCalledOnce();expect(metrics.getSessionResults()!.totalTrials).toBe(0);
    expect(h.currentStimulus).toBeNull();
    vi.advanceTimersByTime(config.interStimulusIntervalMs-1);expect(h.currentStimulus).toBeNull();
    vi.advanceTimersByTime(1);expect(h.currentStimulus).toBe(config.targetLetter);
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
  currentTrial: {trialId:number}|null;
  responseTimeoutId:number|null;responseEnabled:boolean;
  handleKeyDown(event:KeyboardEvent):void;dispose():void;
}
function faces(fullSession=false){
  const s=scene(),sink=telemetry();
  const config=fullSession?{...DEFAULT_VISUAL_DISCRIMINATION_CONFIG}:{...DEFAULT_VISUAL_DISCRIMINATION_CONFIG,blockTypes:['none' as const],trialsPerBlock:2};
  const distractors={disableAll:vi.fn(),prepareAudio:vi.fn(),scheduleForTrial:vi.fn(),cancelTrialDistractor:vi.fn(),playResponseCue:vi.fn(),dispose:vi.fn(),
    getActiveEvent:()=>({distractorActive:false,distractorType:'none',distractorId:null,actualOnsetOffsetMs:null,durationMs:null})};
  const activity=new VisualDiscriminationController({scene:s,activityPanelMesh:MeshBuilder.CreatePlane('screen',{},s),config,
    distractorManager:distractors as unknown as VisualDiscriminationDistractorManager,telemetry:sink});
  Object.assign(activity,{renderFaceTrial:vi.fn(),renderTextScreen:vi.fn(),renderBlankTrial:vi.fn()});
  activities.push(activity);return {h:activity as unknown as FaceHarness,sink,config,distractors};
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
  it("keeps a rapid response without reporting the pending cue as started", async () => {
    const {h,config,distractors}=faces();
    config.blockTypes=["visual"];
    config.distractorProbability=1;
    await h.startEvaluation();
    vi.advanceTimersByTime(700+100);
    h.registerResponse(0);
    const trial=h.trialLogger.getTrials()[0];
    expect(trial).toMatchObject({rtMs:100,distractorPlanned:true,distractorActive:false,distractorId:null});
    expect(distractors.playResponseCue).not.toHaveBeenCalled();
    expect(trial.plannedDistractorOnsetMs).toBeGreaterThan(100);
    expect(distractors.cancelTrialDistractor).toHaveBeenCalled();
  });

  it("does not carry a started cue into the next trial or change reaction time", async () => {
    const {h,config,distractors,sink}=faces();
    config.blockTypes=["visual"];
    config.distractorProbability=1;
    config.distractorOnsetMinMs=config.distractorOnsetMaxMs=200;
    Object.assign(distractors,{getActiveEvent:()=>({distractorActive:true,distractorType:"visual",
      distractorId:"sideScreenGlow",actualOnsetOffsetMs:200,durationMs:900})});
    await h.startEvaluation();
    vi.advanceTimersByTime(700+250);
    h.registerResponse(0);
    expect(h.trialLogger.getTrials()[0]).toMatchObject({rtMs:250,distractorActive:true,distractorOnsetOffsetMs:200});
    vi.advanceTimersByTime(849);
    expect(sink.onTrialStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
  });

  it('waits indefinitely during evaluation and records a single late response with its full RT',async()=>{
    const {h,config,sink}=faces();await h.startEvaluation();vi.advanceTimersByTime(700);
    expect(config.responseWindowMs).toBeNull();expect(h.responseTimeoutId).toBeNull();
    const trial=h.currentTrial,faceSet=h.currentFaceSet;
    vi.advanceTimersByTime(60000);
    expect(h.currentTrial).toBe(trial);expect(h.currentFaceSet).toBe(faceSet);
    expect(h.responseEnabled).toBe(true);expect(h.state).toBe('running-block');
    expect(sink.onTrialStart).toHaveBeenCalledOnce();expect(sink.onTrialEnd).not.toHaveBeenCalled();
    expect(h.trialLogger.getTrials()).toHaveLength(0);expect(h.visuals.select).not.toHaveBeenCalled();
    h.registerResponse(faceSet!.correctIndex);h.registerResponse(faceSet!.correctIndex);
    const logs=h.trialLogger.getTrials();expect(logs).toHaveLength(1);
    expect(logs[0].rtMs).toBe(60000);expect(logs[0].isOmission).toBe(false);expect(logs[0].isCorrect).toBe(true);
    vi.advanceTimersByTime(300);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
  });
  it('also waits without omissions in practice, retaining feedback and cancellation',()=>{
    const {h,sink}=faces();h.startPractice();vi.advanceTimersByTime(650);
    const trial=h.currentTrial;vi.advanceTimersByTime(60000);
    expect(h.currentTrial).toBe(trial);expect(h.state).toBe('practice');expect(h.responseTimeoutId).toBeNull();
    expect(sink.onTrialStart).toHaveBeenCalledOnce();expect(sink.onTrialEnd).not.toHaveBeenCalled();
    h.registerResponse(h.currentFaceSet!.correctIndex);h.registerResponse(0);
    expect(h.state).toBe('practice-feedback');expect(sink.onTrialEnd).toHaveBeenCalledOnce();
    expect(h.trialLogger.getTrials()).toHaveLength(0);
    vi.advanceTimersByTime(900);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
    h.dispose();vi.advanceTimersByTime(60000);expect(sink.onTrialStart).toHaveBeenCalledTimes(2);
    expect(h.faceHitBoxes).toHaveLength(0);
  });
  it('balances 48 evaluated trials and retains the ten practice trials',()=>{
    const scheduler=new TrialScheduler(),config=DEFAULT_VISUAL_DISCRIMINATION_CONFIG;
    expect(scheduler.createPracticeTrials(config)).toHaveLength(10);
    const blocks=scheduler.createOfficialBlocks(config);expect(blocks).toHaveLength(4);
    for(const block of blocks){expect(block.trials).toHaveLength(12);for(const index of [0,1,2])expect(block.trials.filter(t=>t.correctIndex===index)).toHaveLength(4);}
    const trials=blocks.flatMap(block=>block.trials);expect(trials).toHaveLength(48);
    for(const difficulty of ['easy','medium','hard'])expect(trials.filter(t=>t.difficulty===difficulty)).toHaveLength(16);
  });
  it('finishes all 48 evaluated trials after ten practice trials, keeping rests and emitting one result',async()=>{
    vi.spyOn(console,'log').mockImplementation(()=>{});
    const {h,sink}=faces(true);h.startPractice();vi.advanceTimersByTime(650);
    for(let i=0;i<10;i++){
      expect(h.state).toBe('practice');vi.advanceTimersByTime(5000);
      h.registerResponse(h.currentFaceSet!.correctIndex);h.registerResponse(0);
      vi.advanceTimersByTime(900);
    }
    expect(h.trialLogger.getTrials()).toHaveLength(0);expect(h.state).toBe('countdown');
    await vi.advanceTimersByTimeAsync(800+3000+700);
    for(let block=0;block<4;block++){
      for(let trial=0;trial<12;trial++){
        expect(h.state).toBe('running-block');expect(h.currentFaceSet).not.toBeNull();
        vi.advanceTimersByTime(5000);
        const correct=h.currentFaceSet!.correctIndex;
        h.registerResponse(trial%2===0?correct:((correct+1)%3) as FaceIndex);h.registerResponse(correct);
        await vi.advanceTimersByTimeAsync(300);
      }
      if(block<3){expect(h.state).toBe('resting');h.handleKeyDown({code:'Digit1',repeat:false,preventDefault:()=>{}} as KeyboardEvent);vi.advanceTimersByTime(9999);expect(h.state).toBe('resting');vi.advanceTimersByTime(701);}
    }
    expect(h.state).toBe('finished');expect(sink.onActivityResult).toHaveBeenCalledOnce();
    const result=sink.onActivityResult.mock.calls[0][0];
    expect(result.trials).toHaveLength(48);expect(result.global.hits).toBe(24);expect(result.global.errors).toBe(24);
    expect(result.global.omissions).toBe(0);expect(result.global.accuracy).toBe(50);expect(result.global.meanRtMs).toBe(5000);
    expect(result.trials.every((trial:{rtMs:number,isOmission:boolean})=>trial.rtMs===5000&&!trial.isOmission)).toBe(true);
    expect(result.byCondition.every((block:{totalTrials:number})=>block.totalTrials===12)).toBe(true);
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
