import type { Document } from "mongodb";

import type {
  BehaviorEventDto,
  BehaviorSampleDto
} from "../validation/schemas.js";

interface AggregateSummary {
  sampleCount: number;
  headMovementMean: number | null;
  headMovementVariability: number | null;
  trunkMovementMean: number | null;
  trunkMovementVariability: number | null;
  globalMotorActivityMean: number | null;
  globalMotorActivityVariability: number | null;
  offTaskOrientationPercentage: number | null;
  offTaskEpisodeCount: number;
  offTaskTotalTimeMs: number;
  meanOffTaskDurationMs: number | null;
  maxOffTaskDurationMs: number | null;
  meanReturnToTaskLatencyMs: number | null;
  distractorResponseCount: number;
  meanDistractorOrientationLatencyMs: number | null;
  leftLegMovementMean: number | null;
  rightLegMovementMean: number | null;
}

export function buildSessionSummary(
  sessionId: string,
  samples: BehaviorSampleDto[],
  events: BehaviorEventDto[]
): Document {
  const interrupted = events.filter(event=>event.type==='ACTIVITY_INTERRUPTED');
  const invalidAttempts = new Set(interrupted.flatMap(event=>event.attemptId?[event.attemptId]:[]));
  const evaluationSamples = samples.filter(sample=>sample.activityState==='running-block'&&(!sample.attemptId||!invalidAttempts.has(sample.attemptId)));
  const candidates = events.filter(event=>event.scenarioId!==null&&(event.activityState===undefined||event.activityState==='running-block')&&(!event.attemptId||!invalidAttempts.has(event.attemptId)));
  const evaluationEvents = completeOrientationEpisodes(candidates);
  return {
    ...buildScopedSummary(sessionId,samples,events),
    evaluationOnly:buildScopedSummary(sessionId,evaluationSamples,evaluationEvents),
    integrity:{capturedSamples:samples.length,evaluationSamples:evaluationSamples.length,interruptedAttempts:interrupted.length,excludedBoundaryEvents:candidates.length-evaluationEvents.length,excludedInterruptedSamples:samples.filter(sample=>sample.attemptId&&invalidAttempts.has(sample.attemptId)).length,upperCameraAvailableSamples:evaluationSamples.filter(sample=>sample.upperCamera.available).length,fullBodyAvailableSamples:evaluationSamples.filter(sample=>sample.fullBodyCamera.available).length},
    interruptions:interrupted.map(event=>({scenarioId:event.scenarioId,attemptId:event.attemptId??null,elapsedMs:event.elapsedMs,occurredAt:event.occurredAt,activityState:event.details?.activityState??null,reason:event.details?.reason??null}))
  };
}

/** Preserve original event values, but never join an episode across menu/practice/block boundaries. */
function completeOrientationEpisodes(events:BehaviorEventDto[]):BehaviorEventDto[]{
  const starts=new Map<string,BehaviorEventDto>(),returned=new Set<string>(),accepted:BehaviorEventDto[]=[];
  for(const event of [...events].sort((a,b)=>a.elapsedMs-b.elapsedMs)){
    const key=JSON.stringify([event.scenarioId,event.activityId,event.attemptId,event.blockNumber,event.condition]);
    if(event.type==='OFF_TASK_ORIENTATION_START'){starts.set(key,event);returned.delete(key);continue;}
    if(event.type==='OFF_TASK_ORIENTATION_END'){
      const start=starts.get(key);starts.delete(key);returned.delete(key);
      if(start){accepted.push(start,event);returned.add(key);}continue;
    }
    if(event.type==='RETURN_TO_TASK'){if(returned.delete(key))accepted.push(event);continue;}
    accepted.push(event);
  }
  return accepted.sort((a,b)=>a.elapsedMs-b.elapsedMs);
}

function postureSummary(samples: BehaviorSampleDto[]) {
  const useBody = samples.some(s => s.trunkSource === "body-camera" || s.vision?.body != null);
  const angle = (key: "shoulderTiltDeg" | "trunkTiltDeg") => {
    const values = samples.map(s => {
      if (key === "trunkTiltDeg" && useBody) {
        const tilt = s.vision?.body?.torsoLateralTiltDegrees;
        return s.fullBodyCamera.available && tilt != null ? Math.abs(tilt) : null;
      }
      return s.upperCamera.trunk.available ? s.upperCamera.trunk[key] : null;
    })
      .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
    return { count: values.length, mean: meanOrNull(values) };
  };
  return { source: useBody ? "CAM2" : "CAM1", shoulders: angle("shoulderTiltDeg"), trunk: angle("trunkTiltDeg") };
}

function buildScopedSummary(sessionId:string,samples:BehaviorSampleDto[],events:BehaviorEventDto[]):Document {
  const groups = new Map<string, BehaviorSampleDto[]>();

  samples.forEach((sample) => {
    const key = [
      sample.scenarioId ?? "none",
      sample.blockNumber ?? "none",
      sample.condition ?? "none"
    ].join("|");
    const group = groups.get(key) ?? [];

    group.push(sample);
    groups.set(key, group);
  });

  const byBlock = [...groups.values()].map((groupSamples) => {
    const first = groupSamples[0];
    const groupEvents = events.filter(
      (event) =>
        event.scenarioId === first?.scenarioId &&
        event.blockNumber === first.blockNumber &&
        event.condition === first.condition
    );

    return {
      scenarioId: first?.scenarioId ?? null,
      blockNumber: first?.blockNumber ?? null,
      condition: first?.condition ?? null,
      posture: postureSummary(groupSamples),
      ...buildAggregate(groupSamples, groupEvents)
    };
  });

  return {
    sessionId,
    aggregationVersion: "availability-v2",
    measurementVersions: [...new Set(samples.map(sample => sample.measurementVersion ?? "legacy"))],
    posture: postureSummary(samples),
    handCoverage: {
      left: samples.filter(s => s.vision?.body?.hands.some(h => h.side === "left")).length,
      right: samples.filter(s => s.vision?.body?.hands.some(h => h.side === "right")).length,
      single: samples.filter(s => s.vision?.body?.hands.length === 1).length,
      both: samples.filter(s => new Set(s.vision?.body?.hands.map(h => h.side)).size === 2).length
    },
    upperBodyQuality: {
      headAvailable: samples.filter(s => s.upperCamera.head.available).length,
      headMotion: samples.filter(s => s.upperCamera.head.available && Number.isFinite(s.upperCamera.head.movementMagnitude)).length,
      headDeviated: samples.filter(s => s.upperCamera.head.available && s.upperCamera.head.onTaskOrientation === false).length,
      trunkAvailable: samples.filter(s => s.upperCamera.trunk.available).length,
      lowTrunk: samples.filter(s => s.upperCamera.trunk.available && s.upperCamera.trunk.quality === "low").length,
      trunkLean: samples.filter(s => s.upperCamera.trunk.available && Number.isFinite(s.upperCamera.trunk.leanX) && Number.isFinite(s.upperCamera.trunk.leanY)).length
    },
    dataQuality: {
      // Denominator is stored samples, not unique inferences or wall-clock coverage.
      storedSamples: samples.length,
      headMeasuredSamples: samples.filter(sample => sample.upperCamera.head.available && sample.upperCamera.head.onTaskOrientation !== null).length,
      trunkMeasuredSamples: samples.filter(sample => sample.upperCamera.trunk.available && sample.upperCamera.trunk.movementMagnitude !== null).length,
      bodyMeasuredSamples: samples.filter(sample => sample.fullBodyCamera.available && sample.fullBodyCamera.globalMotorActivity !== null).length
    },
    ...buildAggregate(samples, events),
    byBlock
  };
}

function buildAggregate(
  samples: BehaviorSampleDto[],
  events: BehaviorEventDto[]
): AggregateSummary {
  const headMovement = compact(
    samples.map((sample) => sample.upperCamera.head.available ? sample.upperCamera.head.movementMagnitude : null)
  );
  const trunkMovement = compact(
    samples.map((sample) => sample.upperCamera.trunk.available ? sample.upperCamera.trunk.movementMagnitude : null)
  );
  const globalMotorActivity = compact(
    samples.map((sample) => sample.fullBodyCamera.available ? sample.fullBodyCamera.globalMotorActivity : null)
  );
  const leftLegMovement = compact(
    samples.map((sample) => sample.fullBodyCamera.available ? sample.fullBodyCamera.leftLegMovement : null)
  );
  const rightLegMovement = compact(
    samples.map((sample) => sample.fullBodyCamera.available ? sample.fullBodyCamera.rightLegMovement : null)
  );
  const orientationSamples = samples
    .map((sample) => sample.upperCamera.head.available ? sample.upperCamera.head.onTaskOrientation : null)
    .filter((value): value is boolean => value !== null);
  const summaryBoundaryMs = Math.max(
    0,
    ...samples.map((sample) => sample.elapsedMs),
    ...events.map((event) => event.elapsedMs)
  );
  const offTaskDurations = calculateOffTaskDurations(
    events,
    summaryBoundaryMs
  );
  const returnLatencies = compact(
    events
      .filter((event) => event.type === "RETURN_TO_TASK")
      .map((event) => event.details?.latencyMs ?? null)
  );
  const distractorLatencies = compact(
    events
      .filter((event) => event.type === "DISTRACTOR_ORIENTATION_RESPONSE")
      .map((event) => event.details?.latencyMs ?? null)
  );

  return {
    sampleCount: samples.length,
    headMovementMean: meanOrNull(headMovement),
    headMovementVariability: standardDeviationOrNull(headMovement),
    trunkMovementMean: meanOrNull(trunkMovement),
    trunkMovementVariability: standardDeviationOrNull(trunkMovement),
    globalMotorActivityMean: meanOrNull(globalMotorActivity),
    globalMotorActivityVariability: standardDeviationOrNull(globalMotorActivity),
    offTaskOrientationPercentage:
      orientationSamples.length > 0
        ? (orientationSamples.filter((onTask) => !onTask).length /
            orientationSamples.length) *
          100
        : null,
    offTaskEpisodeCount: events.filter(
      (event) => event.type === "OFF_TASK_ORIENTATION_START"
    ).length,
    offTaskTotalTimeMs: offTaskDurations.reduce(
      (total, duration) => total + duration,
      0
    ),
    meanOffTaskDurationMs: meanOrNull(offTaskDurations),
    maxOffTaskDurationMs:
      offTaskDurations.length > 0 ? Math.max(...offTaskDurations) : null,
    meanReturnToTaskLatencyMs: meanOrNull(returnLatencies),
    distractorResponseCount: distractorLatencies.length,
    meanDistractorOrientationLatencyMs: meanOrNull(distractorLatencies),
    leftLegMovementMean: meanOrNull(leftLegMovement),
    rightLegMovementMean: meanOrNull(rightLegMovement)
  };
}

function calculateOffTaskDurations(
  events: BehaviorEventDto[],
  boundaryElapsedMs: number
): number[] {
  const orientationEvents = events
    .filter(
      (event) =>
        event.type === "OFF_TASK_ORIENTATION_START" ||
        event.type === "OFF_TASK_ORIENTATION_END"
    )
    .sort((first, second) => first.elapsedMs - second.elapsedMs);
  const durations: number[] = [];
  let startedAt: number | null = null;

  orientationEvents.forEach((event) => {
    if (event.type === "OFF_TASK_ORIENTATION_START") {
      startedAt ??= event.elapsedMs;
      return;
    }

    const reportedDuration = event.details?.durationMs;

    if (typeof reportedDuration === "number" && Number.isFinite(reportedDuration)) {
      durations.push(Math.max(0, reportedDuration));
    } else if (startedAt !== null) {
      durations.push(Math.max(0, event.elapsedMs - startedAt));
    }
    startedAt = null;
  });

  if (startedAt !== null && boundaryElapsedMs >= startedAt) {
    durations.push(boundaryElapsedMs - startedAt);
  }

  return durations;
}

function compact(values: Array<number | null | undefined>): number[] {
  return values.filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value)
  );
}

function meanOrNull(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return values.reduce((total, value) => total + value, 0) / values.length;
}

function standardDeviationOrNull(values: number[]): number | null {
  const average = meanOrNull(values);

  if (average === null) {
    return null;
  }

  const variance =
    values.reduce((total, value) => total + (value - average) ** 2, 0) /
    values.length;

  return Math.sqrt(variance);
}
