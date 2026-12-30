import { describe, expect, it, vi } from "vitest";

import { ActivityContextAdapter } from "../synchronization/ActivityContextAdapter";

describe("ActivityContextAdapter", () => {
  it('rejects late callbacks from an abandoned attempt of the same scenario',()=>{
    const adapter=new ActivityContextAdapter();adapter.startSession('session',0);adapter.setScenario('classroom','go-no-go','old');const old=adapter.createTelemetrySink('classroom','go-no-go');
    adapter.clearActivity();adapter.setScenario('classroom','go-no-go','new');const listener=vi.fn();adapter.onEvent(listener);
    old.onActivityResult({totalTrials:99});old.onStateChange('finished');expect(listener).not.toHaveBeenCalled();expect(adapter.getContext().activityState).toBe('exploring');expect(adapter.getContext().attemptId).toBe('new');
  });
  it("sincroniza escenario, bloque, ensayo y distractor con tiempo de sesion", () => {
    const adapter = new ActivityContextAdapter();
    const listener = vi.fn();

    adapter.startSession("session-1", 1000);
    adapter.setScenario("classroom", "go-no-go");
    adapter.onEvent(listener);
    const telemetry = adapter.createTelemetrySink("classroom", "go-no-go");

    telemetry.onStateChange("running-block");
    telemetry.onBlockStart({ blockNumber: 2, condition: "visual" });
    telemetry.onTrialStart({
      trialNumber: 4,
      globalTrialNumber: 19,
      stimulusId: "go",
      stimulusType: "go"
    });
    telemetry.onDistractor({
      distractorId: "visual-2-4",
      distractorType: "visual",
      startedAt: 1200,
      endedAt: 1500
    });

    const active = adapter.getContext(1300);
    const ended = adapter.getContext(1600);

    expect(active).toMatchObject({
      scenarioId: "classroom",
      activityId: "go-no-go",
      blockNumber: 2,
      trialNumber: 4,
      globalTrialNumber: 19,
      distractorActive: true,
      distractorId: "visual-2-4",
      elapsedSessionTimeMs: 300
    });
    expect(ended.distractorActive).toBe(false);
    expect(listener.mock.calls.map(([event])=>event.type)).toEqual(["trial","distractor"]);

    telemetry.onTrialEnd();
    expect(listener.mock.calls.at(-1)?.[0]).toMatchObject({phase:"TRIAL_ENDED",globalTrialNumber:19,context:{trialNumber:4}});
    expect(adapter.getContext(1700)).toMatchObject({
      trialNumber: null,
      globalTrialNumber: null,
      stimulusId: null,
      stimulusType: null
    });
  });
});

it.each([100,5.9,106.7,50.1,102.8])("conserva los límites de un ensayo de %s ms sin muestras", duration=>{
  const adapter=new ActivityContextAdapter();
  adapter.startSession("id",1000);
  adapter.setScenario("classroom","go-no-go","attempt");
  const listener=vi.fn();
  adapter.onEvent(listener);
  const sink=adapter.createTelemetrySink("classroom","go-no-go");
  sink.onStateChange("running-block");
  sink.onBlockStart({blockNumber:3,condition:"auditory"});
  const clock=vi.spyOn(performance,"now").mockReturnValue(2000+duration);
  try {
    sink.onTrialStart({onsetMs:2000,trialNumber:1,globalTrialNumber:80,stimulusId:"go",stimulusType:"go"});
    sink.onTrialEnd();
    sink.onTrialEnd();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[0]![0].context.elapsedSessionTimeMs).toBe(1000);
    expect(listener.mock.calls[1]![0].context.elapsedSessionTimeMs).toBeCloseTo(1000+duration);
  } finally {clock.mockRestore();}
});
