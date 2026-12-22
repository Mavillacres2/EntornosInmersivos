import {
  behaviorSampleSchema,
  behaviorEventSchema,
} from "../src/validation/schemas.js";
export const sessionId = "00000000-0000-4000-8000-000000000001";
export function createSample(
  suffix: string,
  elapsedMs: number,
  movement: number,
  onTaskOrientation: boolean,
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
      endedAtElapsedMs: null,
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
        quality: "good",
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
        quality: "good",
      },
      available: true,
      quality: "good",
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
      quality: "good",
    },
    motorActivity: {
      magnitude: movement,
      velocity: movement,
      frequency: 0,
      variability: 0,
      episodeCount: 0,
      taskRelevantMovement: null,
      taskIrrelevantMovement: null,
      available: true,
    },
    analysisPerformance: {
      upperAnalysisFps: 12,
      fullBodyAnalysisFps: 10,
      renderFps: 60,
    },
  });
}

export function createEvent(
  suffix: string,
  elapsedMs: number,
  type:
    | "OFF_TASK_ORIENTATION_START"
    | "OFF_TASK_ORIENTATION_END"
    | "RETURN_TO_TASK"
    | "DISTRACTOR_ORIENTATION_RESPONSE",
  details?: { durationMs?: number; latencyMs?: number },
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
    details,
  });
}
