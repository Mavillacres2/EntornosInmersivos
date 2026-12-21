import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, TransformNode } from '@babylonjs/core';
import type { Observer, Scene } from '@babylonjs/core';

export const CHECKPOINT_POSITIONS = {
  classroom: [0, 0.07, 3.35],
  space: [0, 0.07, 3.3],
  museum: [0, 0.07, 3.1]
} as const;

/** A single entry per crossing, with hysteresis so Escape never immediately reopens a task. */
export class CheckpointEntry {
  private inside = false;
  update(distance: number, enabled: boolean): boolean {
    if (!enabled) return false;
    if (distance > 1.25) this.inside = false;
    if (distance <= 1 && !this.inside) { this.inside = true; return true; }
    return false;
  }
  requireExit(): void { this.inside = true; }
}

/** Presentation and entry detection only; never owns trial timers, scores or models. */
export class ActivityCheckpoint {
  private readonly root: TransformNode;
  private readonly materials: StandardMaterial[] = [];
  private readonly texture: DynamicTexture;
  private readonly observer: Observer<Scene>;
  private readonly entry = new CheckpointEntry();
  private readonly scene: Scene;
  private readonly enabled: () => boolean;
  private readonly onEnter: () => void;
  private active = true;
  private readonly pulse: Mesh;
  private readonly startedAt = performance.now();
  private readonly reduced = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  constructor(scene: Scene, position: readonly number[], enabled: () => boolean, onEnter: () => void) {
    this.scene = scene;this.enabled = enabled;this.onEnter = onEnter;
    this.root = new TransformNode('activityCheckpoint', scene);
    this.root.position.set(position[0]!, position[1]!, position[2]!);
    const gold = this.material('gold', '#ffdc57', 1);
    const beam = this.material('beam', '#ffe48a', .09);
    beam.backFaceCulling = false;
    const disc = MeshBuilder.CreateDisc('checkpointFloor', { radius: 1, tessellation: 64 }, scene);
    disc.rotation.x = Math.PI / 2; disc.material = this.material('floor', '#ffcf40', .2); this.prepare(disc);
    for (const [index, diameter] of [2, 2.2].entries()) {
      const ring = MeshBuilder.CreateTorus('checkpointRing' + index, { diameter, thickness: index ? .025 : .07, tessellation: 64 }, scene);
      ring.material = gold; this.prepare(ring);
    }
    const column = MeshBuilder.CreateCylinder('checkpointLightColumn', { diameter: 2, height: 2.1, tessellation: 48, cap: Mesh.NO_CAP }, scene);
    column.position.y = 1.05; column.material = beam; this.prepare(column);
    this.pulse = MeshBuilder.CreateTorus('checkpointRisingRing', { diameter: 2, thickness: .025, tessellation: 48 }, scene);
    this.pulse.material = this.material('pulse', '#ffe99a', .6); this.prepare(this.pulse);
    this.texture = new DynamicTexture('checkpointSign', { width: 512, height: 192 }, scene, false);
    const ctx = this.texture.getContext() as unknown as CanvasRenderingContext2D; ctx.fillStyle = '#173b3e'; ctx.fillRect(0, 0, 512, 192);
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffe47a'; ctx.font = 'bold 40px Arial';ctx.fillText('ENTRA PARA JUGAR', 256, 76);
    ctx.fillStyle = '#ffffff';ctx.font = '26px Arial';ctx.fillText('Esc para seguir explorando', 256, 133);this.texture.update();
    const sign = MeshBuilder.CreatePlane('checkpointSign', { width: 2.2, height: .825 }, scene);
    sign.position.y = 2.45; sign.billboardMode = Mesh.BILLBOARDMODE_Y;
    const signMaterial = this.material('sign', '#ffffff', 1);signMaterial.diffuseTexture = this.texture;signMaterial.emissiveTexture = this.texture;
    sign.material = signMaterial;this.prepare(sign);
    this.observer = scene.onBeforeRenderObservable.add(() => this.update())!;
  }

  setActive(active: boolean): void { this.active = active; this.root.setEnabled(active); }
  requireExit(): void { this.entry.requireExit(); }
  dispose(): void {
    this.scene.onBeforeRenderObservable.remove(this.observer);
    this.root.dispose();this.materials.forEach(material => material.dispose());this.texture.dispose();
  }
  private prepare(mesh: Mesh): void {
    mesh.parent = this.root;mesh.isPickable = false;mesh.checkCollisions = false;
    mesh.metadata = { role: 'activity-checkpoint', ignoreSightline: true };
  }
  private material(name: string, color: string, alpha: number): StandardMaterial {
    const material = new StandardMaterial('checkpoint-' + name, this.scene);
    material.diffuseColor = Color3.FromHexString(color);material.emissiveColor = material.diffuseColor.clone();
    material.disableLighting = true;material.alpha = alpha;this.materials.push(material);return material;
  }
  private update(): void {
    if (!this.active) return;
    const camera = this.scene.activeCamera;if (!camera) return;
    if (!this.reduced) {
      const t = ((performance.now() - this.startedAt) % 2400) / 2400;
      this.pulse.position.y = .08 + t * 1.9;this.pulse.visibility = .65 * Math.sin(Math.PI * t);
    }
    const p = camera.position, c = this.root.position;
    const distance = Math.hypot(p.x - c.x, p.z - c.z);
    if (this.entry.update(distance, this.enabled())) this.onEnter();
  }
}
