import type { Observer, Scene } from "@babylonjs/core";

/** An animation clock for presentation only. It never schedules or extends a trial. */
export class CanvasResponseAnimation {
  private readonly scene: Scene;
  private observer: Observer<Scene> | null = null;
  private onEnd: (() => void) | null = null;
  private startedAt = 0;
  private lastPaintAt = -Infinity;
  private durationMs = 0;
  private frame: ((progress: number, reduced: boolean) => void) | null = null;
  private readonly reduced = typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

  constructor(scene: Scene) { this.scene = scene; }

  start(intervalMs: number, maximumMs: number, frame: (progress: number, reduced: boolean) => void, onEnd: () => void): void {
    this.stop();
    this.durationMs = Math.max(0, Math.min(this.reduced ? 150 : maximumMs, intervalMs - 50));
    if (!this.durationMs) return;
    this.frame = frame;
    this.onEnd = onEnd;
    this.startedAt = performance.now();
    this.lastPaintAt = -Infinity;
    this.update();
    this.observer = this.scene.onBeforeRenderObservable.add(() => this.update());
  }

  stop(): void {
    if (this.observer) this.scene.onBeforeRenderObservable.remove(this.observer);
    this.observer = null;
    this.frame = null;
    const end = this.onEnd;
    this.onEnd = null;
    end?.();
  }

  private update(): void {
    const now = performance.now();
    const progress = Math.min(1, (now - this.startedAt) / this.durationMs);
    if (progress >= 1) { this.stop(); return; }
    if (now - this.lastPaintAt < 1000 / 30) return;
    this.lastPaintAt = now;
    this.frame?.(progress, this.reduced);
  }
}

export function roundedCard(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number, fill: string, stroke?: string): void {
  ctx.beginPath();ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke;ctx.lineWidth = 3;ctx.stroke(); }
}

export function wrapActivityText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) { lines.push(line);line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function fittedActivityTitle(ctx: CanvasRenderingContext2D, title: string, size: number, maxWidth: number): void {
  do {ctx.font = `800 ${size}px Arial`;size -= 2;} while (size > 42 && ctx.measureText(title).width > maxWidth);
}

export function activityCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");canvas.width = width;canvas.height = height;return canvas;
}
