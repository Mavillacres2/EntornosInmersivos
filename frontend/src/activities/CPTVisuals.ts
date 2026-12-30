import { drawRoundRest } from './RoundRest';
import type { DynamicTexture, Scene } from "@babylonjs/core";
import { CanvasResponseAnimation, fittedActivityTitle, roundedCard, wrapActivityText } from "./ActivityVisuals";

type ScreenView = { kind: "letter"; letter: string } | { kind: "text"; title: string; lines: string[] } |
  { kind: "countdown"; number: number } | { kind: "blank" };

/** The letter remains at its original size, color and position. Only its surroundings and response change. */
export class CPTVisuals {
  private readonly animation: CanvasResponseAnimation;
  private readonly getTexture: () => DynamicTexture;
  private readonly target: string;
  private readonly intervalMs: number;
  private view: ScreenView = { kind: "blank" };

  constructor(scene: Scene, getTexture: () => DynamicTexture, target: string, intervalMs: number) {
    this.animation = new CanvasResponseAnimation(scene);this.getTexture = getTexture;
    this.target = target;this.intervalMs = intervalMs;
  }
  text(title: string, lines: string[]): void { this.setView({ kind: "text", title, lines }); }
  countdown(number: number): void { this.setView({ kind: "countdown", number }); }
  letter(letter: string): void { this.setView({ kind: "letter", letter }); }
  blank(): void { this.setView({ kind: "blank" }); }
  stop(): void { this.animation.stop(); }
  dispose(): void { this.animation.stop(); }

  /** Called after response logging and after the existing next-trial timeout has been installed. */
  sendLetter(letter: string): void {
    this.animation.start(this.intervalMs, 520, (progress, reduced) => {
      const {ctx, width, height, texture} = this.surface();
      this.draw(ctx, width, height);
      ctx.save();ctx.scale(width / 2048, height / 1024);
      ctx.textAlign = "center";ctx.textBaseline = "middle";this.mailbox(ctx);
      const ease = progress * progress * (3 - 2 * progress);
      const fade = Math.min(1, (1 - progress) * 6);
      const practiceFeedback = this.view.kind === "text";
      if (reduced) {
        ctx.globalAlpha = fade;
        if (!practiceFeedback) this.shutter(ctx, 1, .24);
        roundedCard(ctx,1580,460,220,220,26,"rgba(130,232,222,.15)","#a7f0e1");
      } else {
        if (!practiceFeedback) this.shutter(ctx, Math.sin(progress * Math.PI), .75);
        // A paper signal folds and follows a low arc into the relay. No success/failure color code.
        const startY = practiceFeedback ? 660 : 532;
        const x = 1024 + 665 * ease, y = startY + (517 - startY) * ease + Math.sin(progress * Math.PI) * 150;
        ctx.translate(x, y);ctx.rotate(-.22 * Math.sin(progress * Math.PI));
        const scale = (practiceFeedback ? .55 : 1) * (1 - ease * .84);ctx.scale(scale, scale);ctx.globalAlpha = fade;
        roundedCard(ctx, -180, -210, 360, 420, 38, "#d7f1ee", "#7ee4e0");
        ctx.fillStyle = "#193750";ctx.font = "900 420px Arial";ctx.textAlign = "center";ctx.textBaseline = "middle";
        ctx.fillText(letter, 0, 5);
        const fold = Math.min(1, Math.max(0, (progress - .3) / .5));
        ctx.fillStyle="#a8dcd7";ctx.strokeStyle="#679da5";ctx.lineWidth=4;
        ctx.beginPath();ctx.moveTo(-180,210);ctx.lineTo(0,210-220*fold);ctx.lineTo(180,210);ctx.closePath();ctx.fill();ctx.stroke();
      }
      ctx.restore();texture.update();
    }, () => this.repaint());
  }

  private setView(view: ScreenView): void { this.animation.stop();this.view = view;this.repaint(); }
  private surface() {
    const texture = this.getTexture(), size = texture.getSize();
    return { texture, ctx: texture.getContext() as unknown as CanvasRenderingContext2D, width: size.width, height: size.height };
  }
  private repaint(): void { const {ctx,width,height,texture} = this.surface();this.draw(ctx,width,height);texture.update(); }

  private draw(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (this.view.kind === "text" && this.view.title === "Descanso breve") return drawRoundRest(ctx,width,height,Number(this.view.lines[0]));
    ctx.save();ctx.scale(width / 2048, height / 1024);ctx.clearRect(0,0,2048,1024);
    const gradient = ctx.createLinearGradient(0,0,2048,1024);
    gradient.addColorStop(0,"#102b48");gradient.addColorStop(1,"#081c31");
    ctx.fillStyle = gradient;ctx.fillRect(0,0,2048,1024);
    roundedCard(ctx,30,30,1988,964,42,"rgba(100,194,221,.025)","#466e87");
    ctx.textAlign = "center";ctx.textBaseline = "middle";
    ctx.fillStyle = "#9bdbdf";ctx.font = "700 31px Arial";ctx.fillText("N O V A  ·  C O R R E O   E S T E L A R",1024,90);
    if (this.view.kind === "text") {
      const {title,lines} = this.view;
      ctx.fillStyle = "#effbff";fittedActivityTitle(ctx,title,102,1760);ctx.fillText(title,1024,200);
      if (title === "Busca la letra") {
        this.instructionTile(ctx,285,340,this.target,"Presiona ESPACIO");
        this.instructionTile(ctx,1090,340,"A · B · C","Con otras letras, espera");
        this.key(ctx,"Pulsa la tecla larga ESPACIO para practicar",1024,860,1400);
      } else {
        ctx.fillStyle = "#e6f6fc";ctx.font = "500 64px Arial";
        lines.flatMap(line=>wrapActivityText(ctx,line,1690)).slice(0,6)
          .forEach((line,index)=>ctx.fillText(line,1024,340+index*80));
      }
    } else if (this.view.kind === "countdown") {
      ctx.fillStyle="#eaffff";ctx.font="800 95px Arial";ctx.fillText("Prepara tu señal",1024,250);
      ctx.fillStyle="#8df5e2";ctx.font="900 330px Arial";ctx.fillText(String(this.view.number),1024,632);
    } else {
      this.scanner(ctx);this.mailbox(ctx);
      if (this.view.kind === "letter") {
        // Same font and coordinates as the original CPT screen.
        ctx.fillStyle="#f7fffb";ctx.font="900 540px Arial";ctx.fillText(this.view.letter,1024,532);
      }
      ctx.fillStyle="#b9d5e3";ctx.font="700 33px Arial";ctx.fillText("OBSERVA LA SEÑAL",1024,198);
      this.key(ctx,`${this.target}  →  ESPACIO`,700,890,660);
      this.key(ctx,"OTRAS LETRAS  →  ESPERA",1410,890,660);
    }
    ctx.restore();
  }
  private scanner(ctx: CanvasRenderingContext2D): void {
    ctx.save();ctx.translate(1024,532);
    ctx.beginPath();
    for(let index=0;index<8;index++){
      const angle=Math.PI/8+index*Math.PI/4,x=Math.cos(angle)*302,y=Math.sin(angle)*302;
      if(index===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.closePath();ctx.strokeStyle="#447083";ctx.lineWidth=5;ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,325,Math.PI*.62,Math.PI*.89);ctx.strokeStyle="#73d2d5";ctx.lineWidth=9;ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,325,-Math.PI*.38,-Math.PI*.11);ctx.stroke();ctx.restore();
  }
  private mailbox(ctx: CanvasRenderingContext2D): void {
    roundedCard(ctx,1568,428,244,285,35,"#254664","#b9dbe4");
    roundedCard(ctx,1594,475,192,84,20,"#0a2337","#70d7d3");
    ctx.strokeStyle="#b9dbe4";ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(1604,603);ctx.lineTo(1690,655);ctx.lineTo(1776,603);ctx.stroke();
    ctx.fillStyle="#acd2df";ctx.font="700 26px Arial";ctx.fillText("BUZÓN DE SEÑALES",1690,762);
    // Static relay marks: no moving decoration during the stimulus.
    ctx.strokeStyle="#507d91";ctx.lineWidth=4;
    for(let index=0;index<3;index++){ctx.beginPath();ctx.arc(360,532,44+index*24,-.8,.8);ctx.stroke();}
  }
  private shutter(ctx: CanvasRenderingContext2D, closure: number, opacity: number): void {
    ctx.save();ctx.globalAlpha=opacity*closure;ctx.fillStyle="#315d75";
    const width=300*closure;
    ctx.fillRect(710,300,width,464);ctx.fillRect(1338-width,300,width,464);
    ctx.strokeStyle="#92e1df";ctx.lineWidth=5;ctx.strokeRect(710,300,628,464);ctx.restore();
  }
  private instructionTile(ctx: CanvasRenderingContext2D,x: number,y: number,letter: string,rule: string): void {
    roundedCard(ctx,x,y,675,340,34,"#193b58","#6ca1b4");
    ctx.fillStyle="#f0fbff";ctx.font=letter.length===1?"900 180px Arial":"800 86px Arial";ctx.fillText(letter,x+337,y+118);
    ctx.fillStyle="#d8f7f3";ctx.font="700 48px Arial";ctx.fillText(rule,x+337,y+265);
  }
  private key(ctx: CanvasRenderingContext2D,text: string,x: number,y: number,width: number): void {
    roundedCard(ctx,x-width/2,y-48,width,96,24,"#1b3b54","#648d9f");
    ctx.fillStyle="#e6f6fc";ctx.font="700 44px Arial";ctx.fillText(text,x,y);
  }
}
