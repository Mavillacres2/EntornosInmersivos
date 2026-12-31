import { drawRoundRest } from './RoundRest';
import { Color3, MeshBuilder, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { Mesh, Observer, Scene } from "@babylonjs/core";
import type { ActivityState, StimulusType } from "./GoNoGoTypes";

/** Presentation only: never owns trial timers, input, scores or random numbers. */
export class GoNoGoVisuals {
  private readonly root: TransformNode;
  private readonly capsule: TransformNode;
  private readonly materials: StandardMaterial[] = [];
  private readonly halo: Mesh;
  private readonly trail: Mesh[] = [];
  private readonly reducedMotion: boolean;
  private readonly durationMs: number;
  private readonly echo: Mesh;
  private readonly echoMaterials: Record<StimulusType, StandardMaterial>;
  private observer: Observer<Scene> | null = null;
  private startedAt = 0;
  private disposed = false;
  private readonly scene: Scene;
  private readonly destination = new Vector3(1.7, -0.22, -0.34);

  constructor(scene: Scene, anchor: TransformNode, interTrialMs: number) {
    this.scene = scene;
    this.reducedMotion = typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    this.durationMs = Math.max(0, Math.min(this.reducedMotion ? 180 : 520, interTrialMs - 80));
    this.root = new TransformNode("goNoGoVisuals", scene);
    this.root.parent = anchor;
    this.capsule = new TransformNode("goNoGoLightCapsule", scene);
    this.capsule.parent = this.root;
    this.capsule.position.set(1.7, -0.28, 0);

    const ivory = this.material("ivory", "#f3e6c6", .14);
    const teal = this.material("teal", "#58aba6", .22);
    const gold = this.material("gold", "#f2cc79", .35);
    const glass = this.material("glass", "#b9e5df", .24);
    glass.alpha = .3;
    glass.backFaceCulling = false;

    this.part("shell", ivory, new Vector3(0, -.12, .03), new Vector3(.98, .4, .64));
    this.part("canopy", glass, new Vector3(0, .02, .03), new Vector3(.66, .48, .48));
    this.part("base", teal, new Vector3(0, -.25, .04), new Vector3(.65, .12, .43));
    for (const side of [-1, 1]) {
      const fin = this.part(`wing-${side}`, gold, new Vector3(side * .47, -.13, .02), new Vector3(.42, .12, .35));
      fin.rotation.z = side * -.28;
    }
    const rim = MeshBuilder.CreateTorus("goNoGoCapsuleRim", { diameter: .46, thickness: .045, tessellation: 32 }, scene);
    rim.parent = this.capsule;
    rim.position.set(0, .06, -.23);
    rim.rotation.x = Math.PI / 2;
    rim.material = gold;
    this.prepare(rim);
    this.part("opening", teal, new Vector3(0, .06, -.22), new Vector3(.38, .38, .045));

    this.halo = MeshBuilder.CreateTorus("goNoGoResponseHalo", { diameter: 1.02, thickness: .028, tessellation: 40 }, scene);
    this.halo.parent = this.root;
    this.halo.rotation.x = Math.PI / 2;
    this.halo.position.z = -.46;
    this.halo.material = gold;
    this.prepare(this.halo);
    this.halo.setEnabled(false);
    for (let index = 0; index < 7; index++) {
      const dot = MeshBuilder.CreateSphere(`goNoGoResponseTrail-${index}`, { diameter: .055, segments: 6 }, scene);
      dot.parent = this.root;
      dot.material = gold;
      this.prepare(dot);
      dot.setEnabled(false);
      this.trail.push(dot);
    }
    this.echoMaterials = {
      go: this.material("response-green", "#0dc747", .2),
      "no-go": this.material("response-red", "#e01f1a", .2)
    };
    this.echo = MeshBuilder.CreateSphere("goNoGoResponseEcho", { diameter: .82, segments: 32 }, scene);
    this.echo.parent = this.root;
    this.echo.material = this.echoMaterials.go;
    this.prepare(this.echo);
    this.echo.setEnabled(false);
    this.root.setEnabled(false);
  }

  setPhase(state: ActivityState): void {
    const playing = state === "practice" || state === "running-block";
    if (!playing) this.clearResponse();
    this.root.setEnabled(playing);
  }

  prepareStimulus(): void { this.clearResponse(); }

  /** Called only AFTER the existing response/end-of-trial measurements. Both colors use the same motion. */
  collect(stimulusType: StimulusType): void {
    this.clearResponse();
    if (this.disposed || this.durationMs <= 0) return;
    this.echo.position.setAll(0);
    this.echo.scaling.setAll(1);
    this.echo.material = this.echoMaterials[stimulusType];
    this.echo.setEnabled(true);
    this.halo.setEnabled(true);
    this.startedAt = performance.now();
    this.observer = this.scene.onBeforeRenderObservable.add(() => this.update());
  }

  clearResponse(): void {
    if (this.observer) this.scene.onBeforeRenderObservable.remove(this.observer);
    this.observer = null;
    this.echo.setEnabled(false);
    this.echoMaterials.go.alpha = this.echoMaterials["no-go"].alpha = 1;
    this.halo.setEnabled(false);
    this.halo.scaling.setAll(1);
    this.trail.forEach(dot => dot.setEnabled(false));
    this.capsule.position.set(1.7, -.28, 0);
    this.capsule.rotation.z = 0;
    this.capsule.scaling.setAll(1);
  }

  dispose(): void {
    if (this.disposed) return;
    this.clearResponse();
    this.disposed = true;
    this.root.dispose();
    this.materials.forEach(material => material.dispose());
  }

  private update(): void {
    const t = Math.min(1, (performance.now() - this.startedAt) / this.durationMs);
    if (t >= 1) { this.clearResponse(); return; }
    const fade = Math.min(1, (1 - t) * 5);
    this.halo.visibility = fade;
    const material = this.echo.material as StandardMaterial;
    if (this.reducedMotion) {
      material.alpha = fade;
      return;
    }
    const travel = Math.min(1, t / .82);
    const ease = travel * travel * (3 - 2 * travel);
    this.echo.position.copyFrom(this.path(ease));
    this.echo.scaling.setAll(1 - .93 * ease);
    material.alpha = fade;
    this.halo.scaling.setAll(1 + .3 * Math.sin(t * Math.PI));
    this.capsule.rotation.z = -.12 * Math.sin(t * Math.PI);
    this.capsule.position.y = -.28 + .09 * Math.sin(t * Math.PI);
    const landing = Math.sin(Math.max(0, t - .6) / .4 * Math.PI);
    this.capsule.scaling.set(1 + landing * .07, 1 - landing * .04, 1);
    this.trail.forEach((dot, index) => {
      const position = ease - (index + 1) * .045;
      dot.setEnabled(position > .02 && position < .98);
      dot.position.copyFrom(this.path(Math.max(0, position)));
      dot.visibility = fade * (1 - index / 9);
    });
  }

  private path(t: number): Vector3 {
    return new Vector3(this.destination.x * t, this.destination.y * t + Math.sin(t * Math.PI) * .46, this.destination.z * t);
  }

  private material(name: string, color: string, emissive: number): StandardMaterial {
    const material = new StandardMaterial(`goNoGoCapsule-${name}`, this.scene);
    material.diffuseColor = Color3.FromHexString(color);
    material.emissiveColor = material.diffuseColor.scale(emissive);
    material.specularColor = new Color3(.18, .18, .18);
    this.materials.push(material);
    return material;
  }

  private part(name: string, material: StandardMaterial, position: Vector3, scale: Vector3): Mesh {
    const mesh = MeshBuilder.CreateSphere(`goNoGoCapsule-${name}`, { diameter: 1, segments: 16 }, this.scene);
    mesh.parent = this.capsule;
    mesh.position.copyFrom(position);
    mesh.scaling.copyFrom(scale);
    mesh.material = material;
    this.prepare(mesh);
    return mesh;
  }

  private prepare(mesh: Mesh): void {
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.metadata = { role: "go-no-go-presentation", ignoreSightline: true };
  }
}

interface BoardCopy { title: string; lines: string[]; countdown: string | null }

/** All decoration is drawn behind the unchanged 3D stimulus. */
export function drawGoNoGoBoard(context: CanvasRenderingContext2D, width: number, height: number, copy: BoardCopy, state: ActivityState): void {
  if (copy.title === "Descanso breve") return drawRoundRest(context,width,height,Number(copy.countdown));
  const ctx = context;
  const narrow = typeof window !== "undefined" && window.innerWidth < 760;
  ctx.save();
  ctx.scale(width / 2560, height / 1024);
  ctx.clearRect(0, 0, 2560, 1024);
  const background = ctx.createLinearGradient(0, 0, 0, 1024);
  background.addColorStop(0, "#173f3d");
  background.addColorStop(1, "#0b302e");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 2560, 1024);
  roundedPanel(ctx, 28, 28, 2504, 968, 38, "rgba(255,255,255,.015)", "rgba(215,238,225,.22)");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#edcc86";
  ctx.font = "700 27px Arial";
  ctx.fillText("M I S I Ó N   L U Z", 1280, 80);
  ctx.fillStyle = "#f5fff7";
  ctx.font = "700 88px Arial";
  ctx.fillText(copy.title, 1280, 168);

  if (state === "instructions") {
    ctx.font = "400 60px Arial";
    ctx.fillStyle = "#d0e3dc";
    ctx.fillText("Mira el color y elige tu acción. Primero vamos a practicar.", 1280, 274);
    ruleCard(ctx, narrow ? 400 : 236, 362, narrow ? 810 : 986, 246, true, true);
    ruleCard(ctx, 1338, 362, narrow ? 810 : 986, 246, false, true);
    ctx.font = "400 50px Arial";
    ctx.fillStyle = "#d0e3dc";
    ctx.fillText("ESPACIO es la tecla larga de abajo. Púlsala una vez para practicar.", 1280, 716);
  } else if (copy.countdown) {
    ctx.font = "400 52px Arial";
    copy.lines.slice(0, 2).forEach((line, index) => ctx.fillText(line, 1280, 300 + index * 78));
    ctx.fillStyle = "#f2cc79";
    ctx.font = "800 254px Arial";
    ctx.fillText(copy.countdown, 1280, 680);
  } else if (state === "practice" || state === "running-block") {
    ctx.font = "500 62px Arial";
    ctx.fillStyle = "#d0e3dc";
    copy.lines.flatMap(line => wrapBoardText(ctx, line, 2160)).slice(0, 3)
      .forEach((line, index) => ctx.fillText(line, 1280, 282 + index * 67));
    ctx.beginPath();
    ctx.arc(1280, 630, 166, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(219,239,224,.13)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ruleCard(ctx, narrow ? 400 : 238, 856, narrow ? 810 : 986, 112, true, false);
    ruleCard(ctx, 1336, 856, narrow ? 810 : 986, 112, false, false);
    ctx.fillStyle = "#c2d8d0";
    ctx.font = "700 32px Arial";
    ctx.fillText("CÁPSULA DE LUZ", 1780, 814);
  } else {
    ctx.font = "400 58px Arial";
    ctx.fillStyle = "#dcece5";
    copy.lines.flatMap(line => wrapBoardText(ctx, line, 2140)).slice(0, 5)
      .forEach((line, index) => ctx.fillText(line, 1280, 340 + index * 86));
  }
  ctx.restore();
}

export function drawGoNoGoButton(ctx: CanvasRenderingContext2D, width: number, height: number, label: string): void {
  ctx.clearRect(0, 0, width, height);
  roundedPanel(ctx, 8, 8, width - 16, height - 16, 40, "#f4dfab", "#fff1cd");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#173f3d";
  ctx.font = "700 66px Arial";
  ctx.fillText(label, width / 2, height / 2);
}

function ruleCard(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, go: boolean, large: boolean): void {
  roundedPanel(ctx, x, y, width, height, 28, "rgba(233,247,235,.055)", "rgba(214,237,222,.23)");
  const centerY = y + height / 2;
  ctx.beginPath();
  ctx.arc(x + (large ? 114 : 65), centerY, large ? 50 : 25, 0, Math.PI * 2);
  ctx.fillStyle = go ? "#39ce71" : "#ee6058";
  ctx.fill();
  ctx.textAlign = "left";
  ctx.fillStyle = "#effbf3";
  ctx.font = `700 ${large ? 68 : 54}px Arial`;
  ctx.fillText(go ? "VERDE" : "ROJO", x + (large ? 213 : 119), centerY - (large ? 40 : 0));
  ctx.font = `700 ${large ? 58 : 52}px Arial`;
  ctx.fillStyle = "#d6e9df";
  ctx.fillText(go ? "Presiona ESPACIO" : "Espera sin pulsar", x + (large ? 213 : 350), centerY + (large ? 43 : 0));
  ctx.textAlign = "center";
}

function roundedPanel(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number, fill: string, stroke: string): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3;
  ctx.stroke();
}

function wrapBoardText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const next = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(next).width > maxWidth) { lines.push(current); current = word; }
    else current = next;
  }
  if (current) lines.push(current);
  return lines;
}
