import { Engine, Matrix, Vector3 } from "@babylonjs/core";
import { EvaluationJourney } from "../src/flow/EvaluationJourney";
import { ClassroomScene } from "../src/scenes/ClassroomScene";
import { SpaceStationScene } from "../src/scenes/SpaceStationScene";
import { VisualDiscriminationScene } from "../src/scenes/VisualDiscriminationScene";
import { CHECKPOINT_POSITIONS } from "../src/environment/ActivityCheckpoint";
import "../src/style.css";
if (!import.meta.env.DEV) throw Error("Test only");
const canvas = document.querySelector<HTMLCanvasElement>("canvas")!;
const engine = new Engine(canvas, true);
window.addEventListener("resize", () => engine.resize());
let scene: any = null,
  scenario: any = null;
let generation = 0;
const events: any[] = [];
const analysis: any = {
  getSessionId: () => crypto.randomUUID(),
  setActiveScenario: (id: string) => ({
    onStateChange: (state: string) => events.push({ id, state }),
    onBlockStart: () => {},
    onTrialStart: () => {},
    onTrialEnd: () => {},
    onDistractor: () => {},
    onActivityResult: () => {
      throw Error("This test must not fabricate completed blocks");
    },
  }),
  clearActiveScenario: () => {},
  interruptActivity: (reason: string) => events.push({ reason }),
  onResultSaved: () => () => {},
  flushPending: async () => true,
  finishEvaluation: async () => {
    throw Error("Not part of checkpoint test");
  },
};
const journey = new EvaluationJourney(
  engine,
  canvas,
  analysis,
  (id, sink, onExit) => {
    generation++;
    scenario =
      id === "classroom"
        ? new ClassroomScene(engine, canvas, onExit, sink)
        : id === "space-station"
          ? new SpaceStationScene(engine, canvas, onExit, sink)
          : new VisualDiscriminationScene(engine, canvas, onExit, sink);
    return scenario;
  },
  (s) => {
    scene = s;
  },
  () => {},
);
const id = new URLSearchParams(location.search).get("scenario") ?? "classroom";
journey.start();
engine.runRenderLoop(() => scene?.render());
Object.assign(window, {
  sceneTest: {
    presentation: () => {
      const panel = scene?.getMeshByName(id === "classroom" ? "activityBoardPanel" : "cptScreenDisplay");
      if (!panel) return null;
      panel.computeWorldMatrix(true);
      const width = engine.getRenderWidth(), height = engine.getRenderHeight();
      const viewport = scene.activeCamera.viewport.toGlobal(width, height);
      const points = panel.getBoundingInfo().boundingBox.vectorsWorld.map((point: Vector3) =>
        Vector3.Project(point, Matrix.Identity(), scene.getTransformMatrix(), viewport));
      return { left: Math.min(...points.map((p: Vector3) => p.x)) / width,
        right: Math.max(...points.map((p: Vector3) => p.x)) / width,
        top: Math.min(...points.map((p: Vector3) => p.y)) / height,
        bottom: Math.max(...points.map((p: Vector3) => p.y)) / height,
        unlit: panel.material.disableLighting,
        texture: panel.material.emissiveTexture?.getSize() };
    },
    sampleTrial: () => {
      const task = scenario?.activity;
      if (!task) throw Error("Activity not ready");
      task.metricsManager.startSession(task.config.blocks);
      task.startBlock(0);
    },
    snapshot: () => ({
      generation,
      renderedFrames: scene?.getFrameId() ?? 0,
      active: scenario?.evaluationStarted,
      ready: Boolean(scenario?.activity ?? scenario?.controller),
      events,
      scenes: engine.scenes.length,
      checkpoint: Boolean(scenario?.checkpoint),
      state: journey.flow.state,
    }),
    move: (inside: boolean) => {
      const theme =
        id === "classroom"
          ? "classroom"
          : id === "space-station"
            ? "space"
            : "museum";
      const p = CHECKPOINT_POSITIONS[theme];
      scene.activeCamera.position.set(p[0] + (inside ? 0 : 2), 1.65, p[2]);
      return scene.getFrameId();
    },
  },
});
window.addEventListener("beforeunload", () => {
  journey.dispose();
  engine.dispose();
});
