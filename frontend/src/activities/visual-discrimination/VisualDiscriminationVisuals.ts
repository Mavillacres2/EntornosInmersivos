import { drawRoundRest } from '../RoundRest';
import type { DynamicTexture, Scene } from "@babylonjs/core";
import { activityCanvas, CanvasResponseAnimation, fittedActivityTitle, roundedCard, wrapActivityText } from "../ActivityVisuals";
import type { FaceIndex, InputMode, VisualDiscriminationState } from "./VisualDiscriminationTypes";

type DrawingCanvas = HTMLCanvasElement | OffscreenCanvas;

/** Captures only the game's drawn portraits, never a camera stream. It never receives the correct answer. */
export class VisualDiscriminationVisuals {
  private readonly animation: CanvasResponseAnimation;
  private readonly getTexture: () => DynamicTexture;
  private readonly minimumItiMs: number;
  private readonly inputMode: InputMode;
  private choices: DrawingCanvas[] = [];
  private base: DrawingCanvas | null = null;
  private positions: readonly number[] = [];

  constructor(scene: Scene, getTexture: () => DynamicTexture, minimumItiMs: number, inputMode: InputMode) {
    this.animation = new CanvasResponseAnimation(scene);this.getTexture = getTexture;
    this.minimumItiMs = minimumItiMs;this.inputMode = inputMode;
  }

  stop(): void { this.animation.stop(); }
  dispose(): void { this.animation.stop();this.choices=[];this.base=null; }

  background(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.clearRect(0,0,width,height);
    const gradient=ctx.createLinearGradient(0,0,width,height);
    gradient.addColorStop(0,"#302e48");gradient.addColorStop(1,"#172c39");
    ctx.fillStyle=gradient;ctx.fillRect(0,0,width,height);
    ctx.save();ctx.scale(width/2048,height/1024);
    roundedCard(ctx,30,30,1988,964,38,"rgba(255,245,225,.02)","#a79876");
    ctx.restore();
  }

  text(title: string, lines: string[], state: VisualDiscriminationState): void {
    this.animation.stop();
    const texture=this.getTexture(),ctx=texture.getContext() as unknown as CanvasRenderingContext2D;
    const size=texture.getSize();
    if(state==="resting"){drawRoundRest(ctx,size.width,size.height,Number(lines[0]));texture.update();return;}
    this.background(ctx,size.width,size.height);
    ctx.save();ctx.scale(size.width/2048,size.height/1024);ctx.textAlign="center";ctx.textBaseline="middle";
    this.brand(ctx);
    ctx.fillStyle="#fbf5e8";fittedActivityTitle(ctx,title,88,1770);ctx.fillText(title,1024,185);
    if(state==="instructions") {
      const actions=[['🙂 😮 🙂','MIRA','Mira las tres caras'],['🙂 🙂','COMPARA','Dos son iguales'],['😮','ELIGE',this.inputMode==='reticle-click'?'Haz clic en la distinta':'Pulsa 1, 2 o 3']];
      actions.forEach(([number,label,hint],index)=>{
        const x=232+index*548;
        roundedCard(ctx,x,335,492,330,30,"#444357","#93898c");
        ctx.fillStyle="#eac681";ctx.font="800 90px Arial";ctx.fillText(number,x+246,418);
        ctx.fillStyle="#fff5e5";ctx.font="800 46px Arial";ctx.fillText(label,x+246,510);
        ctx.fillStyle="#e2ded7";ctx.font="400 35px Arial";ctx.fillText(hint,x+246,590);
      });
      ctx.fillStyle="#deded8";ctx.font="400 41px Arial";ctx.fillText("La diferente puede estar a la izquierda, en el centro o a la derecha.",1024,739);
      roundedCard(ctx,384,788,1280,106,27,"#e6c992","#f5e6c9");
      ctx.fillStyle="#322f45";ctx.font="800 43px Arial";ctx.fillText(this.inputMode==="reticle-click"?"Haz clic en la pantalla para practicar":"Pulsa la tecla Enter para practicar",1024,842);
      ctx.fillStyle="#fff5e5";ctx.font="400 34px Arial";ctx.fillText("Para volver al menú, pulsa la tecla M",1024,938);
    } else {
      ctx.fillStyle="#e5e4dd";ctx.font="500 48px Arial";
      const wrapped=lines.flatMap(line=>wrapActivityText(ctx,line,1740));
      wrapped.slice(0,7).forEach((line,index)=>{
        const countdown=state==='countdown'&&lines.length===2&&index===1&&/^\d+$/.test(line);
        ctx.font=countdown?"900 230px Arial":"500 48px Arial";
        ctx.fillStyle=countdown?"#e6c864":"#e5e4dd";
        ctx.fillText(line,1024,320+index*(countdown?170:76));
      });
    }
    ctx.restore();texture.update();
  }

  drawChoiceFrames(ctx: CanvasRenderingContext2D, positions: readonly number[]): void {
    this.brand(ctx);
    positions.forEach((x,index)=>{
      roundedCard(ctx,x-210,250,420,545,32,"#e7e1d3","#d2b780");
      ctx.fillStyle="#a79a7d";ctx.font="700 24px Arial";ctx.textAlign="center";
      ctx.fillText(`CARA ${index+1}`,x,294);
    });
    ctx.fillStyle="#ddd9d6";ctx.font="500 34px Arial";ctx.textAlign="center";
    ctx.fillText(this.inputMode==='reticle-click'?"MIRA  ·  COMPARA  ·  APUNTA Y HAZ CLIC":"MIRA  ·  COMPARA  ·  ELIGE CON 1, 2 O 3",1024,938);
  }

  captureChoices(ctx: CanvasRenderingContext2D, positions: readonly number[]): void {
    this.positions=positions;
    if(!this.choices.length)this.choices=positions.map(()=>activityCanvas(420,540));
    this.choices.forEach((canvas,index)=>{
      const snapshot=canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
      snapshot.clearRect(0,0,420,540);
      snapshot.drawImage(ctx.canvas,positions[index]-210,250,420,540,0,0,420,540);
    });
  }

  /** Existing logging, hit-box cleanup and next-trial scheduling happen before this call. */
  select(index: FaceIndex, practice: boolean): void {
    this.animation.stop();
    const portrait=this.choices[index];
    if(!portrait)return;
    const texture=this.getTexture(),size=texture.getSize();
    const ctx=texture.getContext() as unknown as CanvasRenderingContext2D;
    this.base??=activityCanvas(size.width,size.height);
    const baseContext=this.base.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    baseContext.clearRect(0,0,size.width,size.height);baseContext.drawImage(ctx.canvas,0,0);
    const base=this.base,startX=this.positions[index];
    this.animation.start(practice?900:this.minimumItiMs,practice?420:240,(progress,reduced)=>{
      ctx.clearRect(0,0,size.width,size.height);ctx.drawImage(base,0,0);
      ctx.save();ctx.scale(size.width/2048,size.height/1024);
      const ease=progress*progress*(3-2*progress),fade=Math.min(1,(1-progress)*6);
      this.album(ctx);
      if(reduced){
        ctx.globalAlpha=fade;
        roundedCard(ctx,practice?startX-145:startX-215,practice?500:250,practice?290:430,practice?365:540,30,"rgba(232,201,146,.15)","#f0ce8a");
      }else{
        const x=startX+(1840-startX)*ease,y=(practice?650:520)+(practice?220:350)*ease-Math.sin(progress*Math.PI)*90;
        ctx.translate(x,y);ctx.rotate(.16*Math.sin(progress*Math.PI));
        const scale=(practice?.64:1)*(1-.83*ease);ctx.scale(scale,scale);ctx.globalAlpha=fade;
        ctx.shadowColor="rgba(0,0,0,.22)";ctx.shadowBlur=18;
        ctx.drawImage(portrait,-210,-270);
        ctx.shadowBlur=0;ctx.strokeStyle="#f0cf8c";ctx.lineWidth=8;
        ctx.beginPath();ctx.roundRect(-210,-270,420,540,30);ctx.stroke();
      }
      ctx.restore();texture.update();
    },()=>{ctx.clearRect(0,0,size.width,size.height);ctx.drawImage(base,0,0);texture.update();});
  }

  private brand(ctx: CanvasRenderingContext2D): void {
    ctx.save();ctx.fillStyle="#e4c68f";ctx.font="700 29px Arial";ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillText("M U S E O   D E   C A R A S",1024,79);ctx.restore();
  }
  private album(ctx: CanvasRenderingContext2D): void {
    roundedCard(ctx,1734,795,212,152,18,"#e2c28c","#f9e4b8");
    ctx.strokeStyle="#826e54";ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(1840,810);ctx.lineTo(1840,930);ctx.stroke();
    ctx.fillStyle="#ead7b5";ctx.font="700 23px Arial";ctx.textAlign="center";ctx.fillText("TU ELECCIÓN",1840,975);
  }
}
