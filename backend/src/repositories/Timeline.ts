import type { Document } from "mongodb";

const signals = [
  (s: Document) => s.upperCamera?.head?.movementMagnitude,
  (s: Document) => s.upperCamera?.trunk?.movementMagnitude,
  (s: Document) => s.fullBodyCamera?.globalMotorActivity
];

export function peakChecks(samples: Document[]) {
  const peaks = new Map<string,{attempt:string;signal:string;value:number;times:number[]}>();
  for (const sample of samples) {
    if (sample.activityState !== "running-block" || !sample.attemptId) continue;
    signals.forEach((read,index) => {
      const value = read(sample);
      if (!Number.isFinite(value) || value <= 0) return;
      const signal = ["head","trunk","motor"][index]!;
      const key = sample.attemptId+"/"+signal;
      const peak = peaks.get(key);
      if (!peak || value > peak.value) peaks.set(key,{attempt:sample.attemptId,signal,value,times:[sample.elapsedMs]});
      else if (value === peak.value) peak.times.push(sample.elapsedMs);
    });
  }
  return [...peaks.values()];
}

export function reduceTimeline(samples: Document[], limit: number): Document[] {
  if (samples.length <= limit) return samples;
  const selected = new Set<number>();
  const buckets = Math.floor(limit / 8);
  for (let i = 0; i < buckets; i++) {
    const start = Math.floor(i * samples.length / buckets);
    const end = Math.floor((i + 1) * samples.length / buckets);
    selected.add(start);
    selected.add(end - 1);
    for (const read of signals) {
      let min = -1, max = -1;
      for (let j = start; j < end; j++) {
        const value = read(samples[j]!);
        if (!Number.isFinite(value)) continue;
        if (min < 0 || value < read(samples[min]!)) min = j;
        if (max < 0 || value > read(samples[max]!)) max = j;
      }
      if (min >= 0) { selected.add(min); selected.add(max); }
    }
  }
  return [...selected].sort((a,b) => a-b).map(i => samples[i]!);
}

export function handCoverage(samples: Document[]) {
  const groups = new Map<string, {scenarioId:string; attemptId:string; total:number; checked:number;
    left:number; right:number; both:number; leftSpeed:number; rightSpeed:number}>();
  for (const sample of samples) {
    if (sample.activityState !== "running-block" || !sample.attemptId || !sample.scenarioId) continue;
    const {scenarioId, attemptId} = sample;
    const key = JSON.stringify([scenarioId,attemptId]);
    const row = groups.get(key) ?? {scenarioId,attemptId,total:0,checked:0,left:0,right:0,both:0,leftSpeed:0,rightSpeed:0};
    groups.set(key,row);
    row.total++;
    const body = sample.vision?.body;
    if (!Number.isFinite(body?.handsTimestampMs)) continue;
    row.checked++;
    const hands: Document[] = body.hands ?? [];
    const left = hands.find(h => h.side === "left");
    const right = hands.find(h => h.side === "right");
    if (left) row.left++;
    if (right) row.right++;
    if (left && right) row.both++;
    if (Number.isFinite(left?.speed)) row.leftSpeed++;
    if (Number.isFinite(right?.speed)) row.rightSpeed++;
  }
  return [...groups.values()];
}
