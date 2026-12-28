import type { VisualDiscriminationConfig } from "./VisualDiscriminationTypes";

export const DEFAULT_VISUAL_DISCRIMINATION_CONFIG: VisualDiscriminationConfig = {
  practiceTrials: 10,
  trialsPerBlock: 12,
  responseWindowMs: null,
  itiMinMs: 300,
  itiMaxMs: 500,
  blockTypes: ["none", "visual", "auditory", "combined"],
  blockOrderStrategy: "latinSquare",
  distractorProbability: 0.35,
  distractorOnsetMinMs: 200,
  distractorOnsetMaxMs: 1200,
  inputMode: "reticle-click",
  difficultyDistribution: {
    easy: 16,
    medium: 16,
    hard: 16
  },
  seed: 421395
} as const;
