import type { HeadCalibration, HeadOrientation } from "../types/AnalysisTypes";
import { angularDifference, standardDeviation } from "./FeatureMath";

/** Acquisition quality gates, not clinical thresholds or an accuracy certificate. */
export class HeadCalibrationCollector {
  private readonly samples: { orientation: HeadOrientation; timestampMs: number }[] = [];

  add(orientation: HeadOrientation | null, timestampMs: number): void {
    if (!orientation || !Object.values(orientation).every(Number.isFinite) || !Number.isFinite(timestampMs)) return;
    const previous = this.samples.at(-1);
    if (previous && timestampMs <= previous.timestampMs) return;
    this.samples.push({ orientation: { ...orientation }, timestampMs });
  }

  finish(durationMs: number, attemptedFrames: number): HeadCalibration {
    const first = this.samples[0], last = this.samples.at(-1);
    if (!first || !last || this.samples.length < 6 || this.samples.length / Math.max(1, attemptedFrames) < 0.7 ||
      last.timestampMs - first.timestampMs < durationMs * 0.7 ||
      this.samples.some((sample, index) => index > 0 && sample.timestampMs - this.samples[index - 1]!.timestampMs > 750)) {
      throw new Error("No hubo suficientes imágenes nuevas y continuas del rostro. Mejore la iluminación y repita la calibración.");
    }
    const baseline = {} as HeadOrientation;
    for (const axis of ["yaw", "pitch", "roll"] as const) {
      // Unwrap before testing stability so 179° -> -179° is a small movement.
      const origin = first.orientation[axis];
      const values = this.samples.map(sample => origin + angularDifference(sample.orientation[axis], origin));
      if ((standardDeviation(values) ?? Infinity) > 3 || Math.max(...values) - Math.min(...values) > 12) {
        throw new Error("La cabeza se movió durante la calibración. Mire al centro y mantenga la posición unos segundos antes de repetir.");
      }
      values.sort((a, b) => a - b);
      const middle = Math.floor(values.length / 2);
      baseline[axis] = angularDifference(values.length % 2 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2, 0);
    }
    return { baselineYaw: baseline.yaw, baselinePitch: baseline.pitch, baselineRoll: baseline.roll,
      sampleCount: this.samples.length, calibratedAt: new Date().toISOString() };
  }
}
