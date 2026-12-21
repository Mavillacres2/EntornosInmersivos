import { describe, expect, it } from 'vitest';
import { CheckpointEntry, CHECKPOINT_POSITIONS } from '../ActivityCheckpoint';
import { EvaluationFlow } from '../../flow/EvaluationFlow';

describe('checkpoint crossings', () => {
  it('triggers once per entry and requires leaving the outer edge before retrying', () => {
    const entry = new CheckpointEntry();
    expect(entry.update(2, true)).toBe(false);
    expect(entry.update(.9, true)).toBe(true);
    expect(entry.update(.3, true)).toBe(false);
    expect(entry.update(1.1, true)).toBe(false);
    expect(entry.update(.9, true)).toBe(false);
    expect(entry.update(1.4, true)).toBe(false);
    expect(entry.update(.9, true)).toBe(true);
  });
  it('never triggers during an activity or a tutorial; returning inside waits for an exit', () => {
    const entry = new CheckpointEntry();
    expect(entry.update(.2, false)).toBe(false);
    expect(entry.update(.2, true)).toBe(true);
    entry.requireExit();
    expect(entry.update(.2, true)).toBe(false);
    entry.update(1.5, true);
    expect(entry.update(.2, true)).toBe(true);
  });
  it.each(Object.entries(CHECKPOINT_POSITIONS))('%s checkpoint is on the floor and ahead of the exploration spawn', (_name, position) => {
    expect(position[1]).toBeGreaterThan(0);expect(position[1]).toBeLessThan(.1);
    expect(position[2]).toBeGreaterThan(2);expect(position[2]).toBeLessThan(4);
  });
});

describe('leaving a checkpoint never completes an interrupted evaluation', () => {
  it.each(['classroom','space-station','interactive-museum'] as const)('re-entry in %s creates a fresh attempt and ignores old results', id => {
    const flow = new EvaluationFlow('session');flow.menu();
    const old = flow.start(id)!;flow.phase(id, old, 'running-block');
    expect(flow.interrupt()?.attemptId).toBe(old);flow.menu();
    const fresh = flow.start(id)!;
    expect(fresh).not.toBe(old);expect(flow.produced(id, old)).toBe(false);
    expect(flow.saved(id, old)).toBe(false);expect(flow.progress[id].status).toBe('in-progress');
    expect(flow.allCompleted()).toBe(false);
  });
});
