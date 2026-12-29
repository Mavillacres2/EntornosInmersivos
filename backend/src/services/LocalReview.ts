import { z } from "zod";
import { ApiError } from "../middleware/errors.js";

const topics = ["cobertura", "inclinacion", "demoras", "exposicion", "omisiones", "comisiones", "seleccion"] as const;
const entry = z.object({
  tema: z.enum(topics),
  cantidad: z.int().nonnegative().max(10000000),
  total: z.int().positive().max(10000000)
}).strict().refine(value => value.cantidad <= value.total);

export const reviewSchema = z.object({ indicadores: z.array(entry).min(1).max(16) }).strict();

let busy = false;

export async function prioritize(input: z.infer<typeof reviewSchema>) {
  const host = process.env.LOCAL_AI;
  if (!host || !["http://ollama:11434", "http://127.0.0.1:11434"].includes(host)) {
    throw new ApiError(503, "IA local desactivada");
  }
  if (busy) throw new ApiError(429, "IA local ocupada");
  busy = true;
  try {
    const available = input.indicadores.filter(item => item.cantidad > 0);
    const limitations = available.filter(item => ["cobertura","inclinacion","exposicion"].includes(item.tema));
    const candidates = limitations.length ? limitations : available;
    const choices = [...new Set(candidates.map(item => item.tema))];
    if (!choices.length) throw new Error();
    const response = await fetch(host + "/api/generate", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(45000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "qwen2.5:0.5b", stream: false,
        prompt: "Elige el tema que más limita interpretar esta evaluación. Prioriza mediciones ausentes, después la falta de exposición y luego errores o demoras. Cada cantidad es el número de incidencias sobre el total. " + JSON.stringify(candidates),
        format: { type: "object", properties: { tema: { type: "string", enum: choices } }, required: ["tema"] },
        options: { temperature: 0, num_ctx: 1024, num_predict: 40 }
      })
    });
    if (!response.ok) throw new Error();
    const data = await response.json() as { response: string };
    return z.object({ tema: z.enum(choices) }).strict().parse(JSON.parse(data.response));
  } catch {
    throw new ApiError(503, "IA local no disponible");
  } finally {
    busy = false;
  }
}
