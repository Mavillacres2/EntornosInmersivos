import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NullEngine, Scene, Vector3 } from "@babylonjs/core";
import { DistractorManager } from "../../distractors/DistractorManager";
import { CPTDistractorManager } from "../../distractors/CPTDistractorManager";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout,removeEventListener:vi.fn(),addEventListener:vi.fn() });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

for (const world of ["aula","espacio"]) {
  it.each(["baseline","visual","auditory","combined"] as const)(world + " respeta el canal %s", condition => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const events: string[] = [];
    const sound = vi.fn(() => true);
    const gesture = vi.fn(() => ({startedAt:0,endedAt:1300,characterId:"student02"}));
    const panel = vi.fn(() => 950);
    const common = {
      audioManager:{unlock:vi.fn(),prepareStationSounds:vi.fn(),canStartCue:()=>true,resetTaskAudio:vi.fn(),tryStartCue:sound},
      onDistractorEvent:(event:{type:string})=>events.push(event.type)
    };
    const anchor = {position: Vector3.Zero()};
    const manager = world === "aula"
      ? new DistractorManager(scene, {...common, characterManager:{setCondition:vi.fn(),playAction:gesture}} as never)
      : new CPTDistractorManager(scene, {...common, anchors:{leftPanelDistractorAnchor:anchor,rightPanelDistractorAnchor:anchor,windowDistractorAnchor:anchor,corridorDistractorAnchor:anchor,doorDistractorAnchor:anchor},
          visualEffects:{setCondition:vi.fn(),blinkSidePanel:panel,playSatellitePass:panel,moveRobot:panel,openDoor:panel,playAsteroidPass:panel}} as never);
    try {
      manager.setCondition(condition,1);
      vi.advanceTimersByTime(1550);
      expect([...new Set(events)]).toEqual(condition === "baseline" ? [] : [condition]);
      expect(sound.mock.calls.length).toBe(condition === "combined" || condition === "auditory" ? 1 : 0);
      expect(gesture.mock.calls.length + panel.mock.calls.length).toBe(condition === "combined" || condition === "visual" ? 1 : 0);
      vi.advanceTimersByTime((world === "aula" ? 45000 : 60000) - 1550);
      const expected = world === "aula" ? 9 : 12;
      expect(events).toEqual(condition === "baseline" ? [] : Array(expected).fill(condition));
      expect(sound.mock.calls.length).toBe(["combined","auditory"].includes(condition) ? expected : 0);
      manager.setCondition("baseline",2);
      const count = events.length;
      vi.advanceTimersByTime(10000);
      expect(events.length).toBe(count);
    } finally { manager.dispose(); engine.dispose(); }
  });
}