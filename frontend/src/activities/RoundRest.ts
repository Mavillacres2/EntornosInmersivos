export const ROUND_REST_MS = 10_000;

export function drawRoundRest(ctx: CanvasRenderingContext2D, width: number, height: number, seconds: number) {
  ctx.save();
  ctx.scale(width / 2048, height / 1024);
  ctx.fillStyle = "#112d46";
  ctx.fillRect(0,0,2048,1024);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f5fbff";
  ctx.font = "700 96px Arial";
  ctx.fillText("¡Ronda terminada!",1024,184);
  ctx.font = "500 58px Arial";
  ctx.fillText("Descansa un momento",1024,312);
  ctx.fillStyle = "#8df5e2";
  ctx.font = "900 280px Arial";
  ctx.fillText(String(seconds),1024,560);
  ctx.font = "600 50px Arial";
  ctx.fillText("La siguiente ronda empieza sola",1024,805);
  ctx.fillRect(384,900,1280 * seconds * 1000 / ROUND_REST_MS,14);
  ctx.restore();
}
