import { Engine, Scene, UniversalCamera } from "@babylonjs/core";
import { MuseumBuilder } from "../src/environment/MuseumBuilder";
import { AudioManager } from "../src/audio/AudioManager";
import { VisualDiscriminationDistractorManager } from "../src/activities/visual-discrimination/VisualDiscriminationDistractorManager";
import { TrialScheduler } from "../src/activities/visual-discrimination/TrialScheduler";
import { DEFAULT_VISUAL_DISCRIMINATION_CONFIG } from "../src/activities/visual-discrimination/VisualDiscriminationConfig";

export async function probeMuseum() {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 450;
  document.body.append(canvas);
  const engine = new Engine(canvas);
  const scene = new Scene(engine);
  const layout = new MuseumBuilder(scene).build();
  const camera = new UniversalCamera("evaluation", layout.evaluationEyePosition, scene);
  camera.setTarget(layout.evaluationLookAt);
  camera.fov = 0.62;
  const audio = new AudioManager();
  await audio.initialize(scene);
  audio.unlock();
  const events: string[] = [];
  const manager = new VisualDiscriminationDistractorManager(scene, {
    anchors: layout.distractorAnchors, audioManager: audio,
    onDistractorEvent: e => events.push(e.type)
  });
  const blocks = new TrialScheduler().createOfficialBlocks(DEFAULT_VISUAL_DISCRIMINATION_CONFIG);
  const schedule = (blockType: "visual" | "auditory" | "combined", ms = 5) => {
    const trial = blocks.find(block => block.blockType === blockType)!.trials[0]!;
    manager.scheduleForTrial({...trial, shouldTriggerDistractor:true, plannedDistractorOnsetMs:ms}, performance.now());
  };
  const delay = (ms:number) => new Promise(resolve => setTimeout(resolve, ms));
  try {
    schedule("visual", 50);
    const pending = manager.getActiveEvent();
    manager.cancelTrialDistractor();
    await delay(80);
    const cancelled = events.length;
    schedule("visual");
    await delay(40);
    const beforeRender = manager.getActiveEvent();
    const render = () => scene.render();
    engine.runRenderLoop(render);
    const waitForStart = async () => {
      const end = performance.now() + 8000;
      while (!manager.getActiveEvent().distractorActive && performance.now() < end) await delay(25);
      return manager.getActiveEvent();
    };
    const visual = await waitForStart();
    schedule("auditory");
    const auditory = await waitForStart();
    schedule("combined");
    const combined = await waitForStart();
    const initialEvents = events.slice();
    const replay = [];
    for (const block of blocks) {
      for (const trial of block.trials.filter(t => t.shouldTriggerDistractor)) {
        manager.scheduleForTrial(trial, performance.now());
        const cue = await waitForStart();
        replay.push([trial.blockType, cue.distractorType, trial.plannedDistractorOnsetMs, cue.actualOnsetOffsetMs]);
      }
    }
    audio.setEnabled(false);
    schedule("auditory");
    await delay(80);
    const muted = manager.getActiveEvent();
    schedule("combined");
    await delay(120);
    const partial = manager.getActiveEvent();
    schedule("auditory", 50);
    manager.dispose();
    await delay(80);
    return { pending, cancelled, beforeRender, visual, auditory, combined, muted, partial, events: initialEvents, replay };
  } finally {
    engine.stopRenderLoop();
    manager.dispose();
    audio.dispose();
    scene.dispose();
    engine.dispose();
    canvas.remove();
  }
}
