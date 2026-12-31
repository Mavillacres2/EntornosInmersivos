import assert from "node:assert/strict";
import test from "node:test";

import { buildSessionSummary } from "../services/SummaryService.js";
import {
  behaviorEventSchema,
  behaviorSampleSchema
} from "../validation/schemas.js";

const sessionId = "00000000-0000-4000-8000-000000000001";

test("unavailable measurements never contribute stale values and coverage is explicit", () => {
  const good = createSample("01", 100, 2, true);
  good.measurementVersion = "camera-quality-v2";
  assert.equal(behaviorSampleSchema.parse(good).measurementVersion, "camera-quality-v2");
  const lost = createSample("02", 200, 99, false);
  lost.upperCamera.head.available = false;
  lost.upperCamera.trunk.available = false;
  lost.fullBodyCamera.available = false;
  const summary = buildSessionSummary(sessionId, [good, lost], []);
  assert.equal(summary.evaluationOnly.headMovementMean, 2);
  assert.equal(summary.evaluationOnly.trunkMovementMean, 2);
  assert.equal(summary.evaluationOnly.globalMotorActivityMean, 2);
  assert.equal(summary.evaluationOnly.offTaskOrientationPercentage, 0);
  assert.deepEqual(summary.evaluationOnly.dataQuality, { storedSamples: 2, headMeasuredSamples: 1, trunkMeasuredSamples: 1, bodyMeasuredSamples: 1 });
  assert.deepEqual(summary.evaluationOnly.measurementVersions, ["camera-quality-v2", "legacy"]);
});

test("session summary aggregates movement, orientation and distractor response", () => {
  const samples = [createSample("01", 100, 1, true), createSample("02", 200, 3, false)];
  const events = [
    createEvent("01", 120, "OFF_TASK_ORIENTATION_START"),
    createEvent("02", 620, "OFF_TASK_ORIENTATION_END", { durationMs: 500 }),
    createEvent("03", 620, "RETURN_TO_TASK", { latencyMs: 500 }),
    createEvent("04", 350, "DISTRACTOR_ORIENTATION_RESPONSE", {
      latencyMs: 150
    })
  ];
  const summary = buildSessionSummary(sessionId, samples, events);

  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.headMovementMean, 2);
  assert.equal(summary.trunkMovementMean, 2);
  assert.equal(summary.globalMotorActivityMean, 2);
  assert.equal(summary.offTaskOrientationPercentage, 50);
  assert.equal(summary.offTaskEpisodeCount, 1);
  assert.equal(summary.offTaskTotalTimeMs, 500);
  assert.equal(summary.meanOffTaskDurationMs, 500);
  assert.equal(summary.distractorResponseCount, 1);
  assert.equal(summary.meanDistractorOrientationLatencyMs, 150);
  assert.equal((summary.byBlock as unknown[]).length, 1);
});

test('evaluation scope excludes welcome, practice and all samples from interrupted attempts',()=>{
  const attempt='00000000-0000-4000-8000-000000000099';
  const interrupted={...createSample('01',100,50,false),attemptId:attempt};
  const practice={...createSample('02',200,20,false),activityState:'practice'};
  const evaluated=createSample('03',300,2,true);
  const event={...createEvent('04',400,'RETURN_TO_TASK'),type:'ACTIVITY_INTERRUPTED' as const,attemptId:attempt,details:{reason:'exit-requested',activityState:'running-block'}};
  const summary=buildSessionSummary(sessionId,[interrupted,practice,evaluated],[event]);
  assert.equal(summary.sampleCount,3);assert.equal(summary.evaluationOnly.sampleCount,1);assert.equal(summary.evaluationOnly.headMovementMean,2);assert.equal(summary.integrity.interruptedAttempts,1);assert.equal(summary.integrity.excludedInterruptedSamples,1);
});

test('scoped episode durations never borrow a start from practice or another block',()=>{
  const start={...createEvent('01',100,'OFF_TASK_ORIENTATION_START'),activityState:'practice'};
  const end={...createEvent('02',620,'OFF_TASK_ORIENTATION_END',{durationMs:520}),activityState:'running-block'};
  const returned={...createEvent('03',620,'RETURN_TO_TASK',{latencyMs:520}),activityState:'running-block'};
  const unclosed={...createEvent('04',700,'OFF_TASK_ORIENTATION_START'),activityState:'running-block'};
  const summary=buildSessionSummary(sessionId,[createSample('05',900,1,true)],[start,end,returned,unclosed]);
  assert.equal(summary.evaluationOnly.offTaskTotalTimeMs,0);assert.equal(summary.evaluationOnly.meanReturnToTaskLatencyMs,null);assert.equal(summary.integrity.excludedBoundaryEvents,3);
  assert.equal(summary.offTaskTotalTimeMs,720);
});

function createSample(
  suffix: string,
  elapsedMs: number,
  movement: number,
  onTaskOrientation: boolean
) {
  return behaviorSampleSchema.parse({
    sampleId: `00000000-0000-4000-8000-0000000000${suffix}`,
    sessionId,
    elapsedMs,
    capturedAt: new Date(elapsedMs).toISOString(),
    scenarioId: "classroom",
    activityId: "go-no-go",
    activityState: "running-block",
    blockNumber: 1,
    condition: "none",
    trialNumber: 1,
    globalTrialNumber: 1,
    stimulus: { id: "go", type: "go" },
    distractor: {
      active: false,
      id: null,
      type: null,
      startedAtElapsedMs: null,
      endedAtElapsedMs: null
    },
    upperCamera: {
      head: {
        yaw: 0,
        pitch: 0,
        roll: 0,
        movementMagnitude: movement,
        movementVelocity: movement,
        movementVariability: 0,
        headTurnCount: 0,
        orientationDeviation: onTaskOrientation ? 2 : 22,
        offTaskEpisodeCount: onTaskOrientation ? 0 : 1,
        totalOffTaskTimeMs: onTaskOrientation ? 0 : 100,
        meanOffTaskDurationMs: onTaskOrientation ? null : 100,
        maxOffTaskDurationMs: onTaskOrientation ? null : 100,
        returnToTaskLatencyMs: null,
        onTaskOrientation,
        available: true,
        quality: "good"
      },
      trunk: {
        leanX: 0,
        leanY: 0,
        movementMagnitude: movement,
        movementVelocity: movement,
        movementVariability: 0,
        postureChangeCount: 0,
        lateralMovement: 0,
        forwardBackwardMovement: 0,
        upperBodyStability: 1,
        available: true,
        quality: "good"
      },
      available: true,
      quality: "good"
    },
    fullBodyCamera: {
      upperBodyMovement: movement,
      leftArmMovement: movement,
      rightArmMovement: movement,
      pelvisMovement: movement,
      leftLegMovement: movement,
      rightLegMovement: movement,
      leftKneeMovement: movement,
      rightKneeMovement: movement,
      leftFootMovement: movement,
      rightFootMovement: movement,
      lowerBodyMovement: movement,
      globalMotorActivity: movement,
      movementVariability: 0,
      largeMovementEpisodeCount: 0,
      available: true,
      quality: "good"
    },
    motorActivity: {
      magnitude: movement,
      velocity: movement,
      frequency: 0,
      variability: 0,
      episodeCount: 0,
      taskRelevantMovement: null,
      taskIrrelevantMovement: null,
      available: true
    },
    analysisPerformance: {
      upperAnalysisFps: 12,
      fullBodyAnalysisFps: 10,
      renderFps: 60
    }
  });
}

function createEvent(
  suffix: string,
  elapsedMs: number,
  type:
    | "OFF_TASK_ORIENTATION_START"
    | "OFF_TASK_ORIENTATION_END"
    | "RETURN_TO_TASK"
    | "DISTRACTOR_ORIENTATION_RESPONSE",
  details?: { durationMs?: number; latencyMs?: number }
) {
  return behaviorEventSchema.parse({
    eventId: `10000000-0000-4000-8000-0000000000${suffix}`,
    sessionId,
    elapsedMs,
    occurredAt: new Date(elapsedMs).toISOString(),
    type,
    scenarioId: "classroom",
    activityId: "go-no-go",
    blockNumber: 1,
    condition: "none",
    trialNumber: 1,
    details
  });
}


test("separa movimiento, inclinación y disponibilidad al medir el tronco", () => {
  const sample = createSample("01",100,2,true);
  Object.assign(sample.upperCamera.trunk,{leanX:null,leanY:null,quality:"low",shoulderTiltDeg:8,trunkTiltDeg:null});
  const summary = buildSessionSummary(sessionId,[sample],[]).evaluationOnly;
  sample.measurementVersion = "camera-quality-v3";
  assert.equal(behaviorSampleSchema.parse(sample).upperCamera.trunk.shoulderTiltDeg,8);
  assert.equal(behaviorSampleSchema.safeParse({...sample, upperCamera:{...sample.upperCamera,
    trunk:{...sample.upperCamera.trunk,trunkTiltDeg:91}}}).success,false);
  assert.deepEqual(summary.posture.shoulders,{count:1,mean:8});
  assert.deepEqual(summary.posture.trunk,{count:0,mean:null});
  assert.equal(summary.upperBodyQuality.trunkAvailable,1);
  assert.equal(summary.upperBodyQuality.lowTrunk,1);
  assert.equal(summary.upperBodyQuality.trunkLean,0);
  assert.equal(summary.dataQuality.trunkMeasuredSamples,1);
});

test("CAM2 determina el ángulo y una sola mano conserva su cobertura", () => {
  const sample = createSample("01",100,2,true);
  sample.trunkSource = "body-camera";
  sample.upperCamera.trunk.trunkTiltDeg = 52;
  sample.fullBodyCamera.available = true;
  sample.vision = {face:null, body:{source:"body-camera",timestampMs:100,poseTimestampMs:100,
    handsTimestampMs:100,torsoLateralTiltDegrees:-7,hands:[{side:"right",handednessConfidence:.95,
      position:{x:.5,y:.5},speed:null,travelDistance:0,openness:null}]}};
  const result = buildSessionSummary(sessionId,[sample],[]).evaluationOnly;
  assert.deepEqual(result.posture.trunk,{count:1,mean:7});
  assert.deepEqual(result.handCoverage,{left:0,right:1,single:1,both:0});
  sample.vision.body!.torsoLateralTiltDegrees = null;
  assert.equal(buildSessionSummary(sessionId,[sample],[]).evaluationOnly.posture.trunk.mean,null);
});

import { reduceTimeline, handCoverage, peakChecks } from "../repositories/Timeline.js";

test("la gráfica conserva extremos, pausa y final incluso con datos nulos", () => {
  const rows = Array.from({length:2982}, (_,i)=>({
    elapsedMs:i*200+(i>1000?80000:0),
    upperCamera:{head:{movementMagnitude:i===231?100:i===234?0:2},
      trunk:{movementMagnitude:i===233?70:i===232?0:1}},
    fullBodyCamera:{globalMotorActivity:i===235?98:i===237?0:i%2?null:3}
  }));
  for (const limit of [50,600,2000]) {
    const points = reduceTimeline(rows,limit);
    assert.ok(points.length<=limit);
    assert.equal(points[0],rows[0]);
    assert.equal(points.at(-1),rows.at(-1));
    for (const i of [231,232,233,234,235,237]) assert.ok(points.includes(rows[i]!));
    assert.ok(points.every((p,i)=>!i || p.elapsedMs>points[i-1]!.elapsedMs));
  }
});

test("manos por intento excluyen práctica y distinguen velocidad cero y ausencia", () => {
  const sample = {scenarioId:"classroom",attemptId:"a",activityState:"running-block"};
  const measured = {...sample,vision:{body:{handsTimestampMs:0,hands:[{side:"right",speed:0}]}}};
  const groups = handCoverage([sample,measured,{...measured,activityState:"practice"},
    {...sample,vision:{body:{handsTimestampMs:50,hands:[]}}}]);
  assert.deepEqual(groups,[{...{scenarioId:"classroom",attemptId:"a"},total:3,checked:2,
    left:0,right:1,both:0,leftSpeed:0,rightSpeed:1}]);
});

test("picos por intento conservan empates y excluyen práctica", () => {
  const row = (elapsedMs:number, movementMagnitude:number, attemptId="a", activityState="running-block") =>
    ({elapsedMs,attemptId,activityState,upperCamera:{head:{movementMagnitude}}});
  assert.deepEqual(peakChecks([row(1,9,"a","practice"),row(2,1),row(3,2),row(4,2),row(5,1,"b")]),[
    {attempt:"a",signal:"head",value:2,times:[3,4]},
    {attempt:"b",signal:"head",value:1,times:[5]}
  ]);
});
