import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeshBuilder, NullEngine, Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { Mesh } from "@babylonjs/core";
import { GoNoGoActivity } from "../GoNoGoActivity";
import { GoNoGoVisuals } from "../GoNoGoVisuals";
import { DEFAULT_GO_NO_GO_SESSION_CONFIG } from "../GoNoGoTypes";
import type { ActivityState } from "../GoNoGoTypes";
import { MetricsManager } from "../../metrics/MetricsManager";
import type { DistractorManager } from "../../distractors/DistractorManager";

const engines: NullEngine[] = [];
const activities: GoNoGoActivity[] = [];
interface ActivityHarness {
  state: ActivityState;
  stimulus: Mesh | null;
  visuals: GoNoGoVisuals;
  startBlock(index: number): void;
  startPractice(): void;
  registerStudentResponse(input: "keyboard"): void;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  vi.stubGlobal("window", {
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    matchMedia: () => ({ matches: false })
  });
  vi.stubGlobal("document", { getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => {
  activities.splice(0).forEach(activity => activity.dispose());
  engines.splice(0).forEach(engine => engine.dispose());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createScene(): Scene {
  const engine = new NullEngine();
  engines.push(engine);
  return new Scene(engine);
}

function createActivity(goProbability: number, fullSession = false) {
  const scene = createScene();
  const metrics = new MetricsManager();
  const config = { ...DEFAULT_GO_NO_GO_SESSION_CONFIG, goProbability,
    blocks: (fullSession ? DEFAULT_GO_NO_GO_SESSION_CONFIG.blocks : [DEFAULT_GO_NO_GO_SESSION_CONFIG.blocks[0]]).map(block => ({ ...block })) };
  const distractors = { disableAll: vi.fn(), prepareAudio: vi.fn(), setCondition: vi.fn(),
    playStimulusCue: vi.fn(), playResponseCue: vi.fn(), dispose: vi.fn() };
  const telemetry = { onStateChange: vi.fn(), onBlockStart: vi.fn(), onTrialStart: vi.fn(),
    onTrialEnd: vi.fn(), onDistractor: vi.fn(), onActivityResult: vi.fn() };
  const activity = new GoNoGoActivity({ scene, stimulusAnchor: new TransformNode("anchor", scene),
    metricsManager: metrics, distractorManager: distractors as unknown as DistractorManager, config, telemetry });
  const harness = activity as unknown as ActivityHarness;
  // Exercise the real trial/metrics code without requiring a browser canvas in these tests.
  Object.assign(activity, { renderPanel: () => harness.visuals.setPhase(harness.state) });
  activities.push(activity);
  metrics.startSession(config.blocks);
  return { activity, harness, scene, metrics, config, telemetry, distractors };
}

describe("Go/No-Go presentation preserves the existing protocol", () => {
  it.each([1, 0])("records one response and the original RT before animating, goProbability=%s", goProbability => {
    const { harness, metrics, config, telemetry, distractors } = createActivity(goProbability);
    const collect = vi.spyOn(harness.visuals, "collect");
    harness.startBlock(0);
    const target = harness.stimulus!;
    expect(target.position.equals(Vector3.Zero())).toBe(true);
    expect(target.getBoundingInfo().boundingBox.extendSize.x * 2).toBeCloseTo(.82);
    vi.advanceTimersByTime(137);
    harness.registerStudentResponse("keyboard");
    harness.registerStudentResponse("keyboard");
    const result = metrics.getSessionResults()!;
    expect(result.totalTrials).toBe(1);
    expect(distractors.playStimulusCue).not.toHaveBeenCalled();
    expect(distractors.playResponseCue).not.toHaveBeenCalled();
    expect(result.trials[0].reactionTimeMs).toBe(137);
    expect(result.trials[0].stimulusEndedAt - result.trials[0].stimulusStartedAt).toBe(137);
    expect(result.trials[0].commissionError).toBe(goProbability === 0);
    expect(result.trials[0].correct).toBe(goProbability === 1);
    expect(collect).toHaveBeenCalledOnce();
    expect(telemetry.onTrialEnd).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(config.interStimulusIntervalMs - 1);
    expect(telemetry.onTrialStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(telemetry.onTrialStart).toHaveBeenCalledTimes(2);
    expect(harness.stimulus).not.toBeNull();
  });

  it.each([1, 0])("keeps omissions/inhibitions and the timeout unchanged without a collection, goProbability=%s", goProbability => {
    const { harness, metrics, config } = createActivity(goProbability);
    const collect = vi.spyOn(harness.visuals, "collect");
    harness.startBlock(0);
    vi.advanceTimersByTime(config.stimulusDurationMs - 1);
    expect(metrics.getSessionResults()!.totalTrials).toBe(0);
    vi.advanceTimersByTime(1);
    const trial = metrics.getSessionResults()!.trials[0];
    expect(trial.omission).toBe(goProbability === 1);
    expect(trial.correctInhibition).toBe(goProbability === 0);
    expect(trial.reactionTimeMs).toBeNull();
    expect(trial.stimulusEndedAt - trial.stimulusStartedAt).toBe(config.stimulusDurationMs);
    expect(collect).not.toHaveBeenCalled();
  });

  it("keeps practice responses out of cognitive results", () => {
    const { harness, metrics, config } = createActivity(1);
    const collect = vi.spyOn(harness.visuals, "collect");
    harness.startPractice();
    vi.advanceTimersByTime(config.interStimulusIntervalMs + 90);
    harness.registerStudentResponse("keyboard");
    expect(collect).toHaveBeenCalledOnce();
    expect(metrics.getSessionResults()!.totalTrials).toBe(0);
    expect(harness.state).toBe("practice");
  });

  it("still finishes a block on its original deadline while a response animation is active", () => {
    const { harness, config, telemetry } = createActivity(1);
    // The second trial starts at 2000 ms with its complete 1200 ms window available.
    config.blocks[0].durationMs = 3300;
    harness.startBlock(0);
    vi.advanceTimersByTime(3150);
    harness.registerStudentResponse("keyboard");
    vi.advanceTimersByTime(150);
    expect(harness.state).toBe("finished");
    expect(telemetry.onActivityResult).toHaveBeenCalledOnce();
  });

  it('runs four exact 45 second blocks with 10 second rests and unchanged response windows', () => {
    const { harness, config, telemetry, metrics } = createActivity(1, true);
    expect(config.practiceTrials).toBe(8);
    expect(config.blocks.map(block => block.durationMs)).toEqual([45000,45000,45000,45000]);
    expect(config.restDurationMs).toBe(10000);
    expect(config.stimulusDurationMs).toBe(1200);
    expect(config.interStimulusIntervalMs).toBe(800);
    harness.startBlock(0);
    for(let block=0;block<4;block++) {
      vi.advanceTimersByTime(44999); expect(harness.state).toBe('running-block');
      vi.advanceTimersByTime(1); expect(harness.state).toBe(block===3?'finished':'resting');
      if(block<3) {
        vi.advanceTimersByTime(9999); expect(harness.state).toBe('resting');
        vi.advanceTimersByTime(1); expect(harness.state).toBe('running-block');
      }
    }
    expect(telemetry.onBlockStart).toHaveBeenCalledTimes(4);
    expect(telemetry.onActivityResult).toHaveBeenCalledOnce();
    const result=metrics.getSessionResults()!;
    expect(result.totalDurationMs).toBe(180000+3*10000);
    expect(result.trials.every(trial=>trial.stimulusEndedAt-trial.stimulusStartedAt===1200)).toBe(true);
  });
});

describe("light capsule lifecycle", () => {
  it.each([false, true])("ends inside the existing inter-trial interval, reducedMotion=%s", reduced => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: reduced });
    const scene = createScene();
    const anchor = new TransformNode("anchor", scene);
    const visuals = new GoNoGoVisuals(scene, anchor, 800);
    visuals.setPhase("running-block");
    const target = MeshBuilder.CreateSphere("target", { diameter: .82 }, scene);
    target.parent = anchor;
    target.material = new StandardMaterial("targetMaterial", scene);
    const meshesBefore = scene.meshes.length, materialsBefore = scene.materials.length;
    const observersBefore = scene.onBeforeRenderObservable.observers.length;
    visuals.collect("go");
    vi.advanceTimersByTime(100);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    const echo = scene.getMeshByName("goNoGoResponseEcho")!;
    expect(echo.position.equals(Vector3.Zero())).toBe(reduced);
    expect(target.position.equals(Vector3.Zero())).toBe(true);
    vi.advanceTimersByTime(500);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    vi.advanceTimersByTime(0);
    expect(scene.getMeshByName("goNoGoResponseEcho")!.isEnabled()).toBe(false);
    expect(scene.meshes.length).toBe(meshesBefore);
    expect(scene.materials.length).toBe(materialsBefore);
    expect(scene.onBeforeRenderObservable.observers.length).toBe(observersBefore);
    visuals.dispose();
    expect(scene.meshes).toEqual([target]);
  });

  it("cancels an unfinished effect on the next stimulus or when leaving the activity", () => {
    const scene = createScene();
    const anchor = new TransformNode("anchor", scene);
    const visuals = new GoNoGoVisuals(scene, anchor, 800);
    const target = MeshBuilder.CreateSphere("target", {}, scene);
    target.parent = anchor;
    const observerCount = scene.onBeforeRenderObservable.observers.length;
    for (let attempt = 0; attempt < 5; attempt++) {
      visuals.collect("go");
      visuals.prepareStimulus();
      vi.advanceTimersByTime(0);
      expect(scene.getMeshByName("goNoGoResponseEcho")!.isEnabled()).toBe(false);
      expect(scene.onBeforeRenderObservable.observers.length).toBe(observerCount);
    }
    visuals.collect("no-go");
    visuals.dispose();
    vi.advanceTimersByTime(0);
    expect(scene.meshes).toEqual([target]);
    expect(scene.onBeforeRenderObservable.observers.length).toBe(observerCount);
  });
});
