import type { SessionDetail, TimelineEvent, TimelineResponse } from "./SpecialistDataApi";

type Data = Record<string, unknown>;
type Indicator = [string, number | null, string?];

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function rows(value: unknown): Data[] {
  return Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
}

function percentage(correct: number | null, total: number | null): number | null {
  return correct !== null && total !== null && total > 0 && correct >= 0 && correct <= total ? 100 * correct / total : null;
}

export function difficultyLabel(value: unknown): string {
  return ({easy:"Fácil",medium:"Intermedio",hard:"Difícil"} as Record<string,string>)[String(value)] ?? "Sin dificultad identificada";
}

/** Presentation only: the original trials and statistical formulas are preserved. */
export function observationSummary(activity: string, result: Data) {
  const metrics = Object.fromEntries(cognitiveIndicators(activity, result));
  const all = rows(result.trials);
  const museum = activity === "visual-discrimination";
  const flags = all.map(t => museum ? true : activity === "cpt" ? t.isTarget :
    t.stimulusType === "go" ? true : t.stimulusType === "no-go" ? false : null);
  const known = all.length > 0 && flags.every(v => typeof v === "boolean");
  const total = number(metrics.Ensayos) ?? (all.length || null);
  const opportunities = number(metrics["Ensayos de respuesta"]) ?? (museum ? total : known ? flags.filter(Boolean).length : null);
  const waiting = number(metrics["Ensayos de espera"]) ?? (known ? flags.filter(v => v === false).length : null);
  const timed = number(metrics["Aciertos cronometrados"]);
  const count = timed === null ? "Cantidad de respuestas cronometradas no disponible en esta sesión." :
    "Media, mediana y desviación estándar calculadas sobre " + timed + " respuestas correctas cronometradas" +
    (opportunities === null ? "." : " de " + opportunities + (activity === "cpt" ? " objetivos presentados." : " oportunidades de responder.")) +
    " El coeficiente de variación (CV) usa esas mismas observaciones cuando hay al menos dos y la media es positiva.";
  const caution = timed === null ? "No se puede verificar el tamaño de muestra del estadístico histórico." :
    timed === 0 ? "Sin tiempos válidos de aciertos para calcular estos estadísticos." : timed < 8 ?
    "Pocas observaciones: interprete los tiempos con cautela. Con menos de ocho no se aplica la regla descriptiva de aciertos prolongados; no es un umbral clínico." : "";
  return {total, opportunities, waiting, timed, text: count, caution};
}

export function cognitiveIndicators(activity: string, result: Data): Indicator[] {
  const museum = activity === "visual-discrimination";
  const cpt = activity === "cpt";
  const data = (museum ? result.global ?? {} : result) as Data;
  const trials = rows(result.trials);
  const total = number(data.totalTrials);
  const hits = number(data.hits);
  const rejected = number(data.correctRejections);
  let correct = number(data.totalCorrectResponses);
  if (museum) correct = hits;
  if (cpt) correct = hits !== null && rejected !== null ? hits + rejected : correct;

  const metrics: Indicator[] = [
    ["Precisión", percentage(correct, total), "%"],
    ["Ensayos", total],
    ["Respuestas correctas", correct],
    ["Omisiones", number(data.omissions)]
  ];
  if (museum) {
    metrics.push(["Errores de selección", number(data.errors)], ["Puntuación neta", number(data.netScore)]);
  } else {
    metrics.push(["Errores de comisión", number(data.commissionErrors)],
      ["Ensayos de respuesta", number(cpt ? data.targets : data.totalGoTrials)],
      ["Ensayos de espera", number(cpt ? data.nonTargets : data.totalNoGoTrials)]);
    if (cpt) metrics.push(["Aciertos en objetivos", hits], ["Rechazos correctos", rejected]);
    else metrics.push(["Aciertos Go", number(data.correctGoResponses)],
      ["Inhibiciones correctas No-Go", number(data.correctNoGoInhibitions)]);
  }

  const times = trials
    .filter(t => museum ? t.isCorrect : cpt ? t.hit : t.correct && t.stimulusType === "go")
    .map(t => number(museum ? t.rtMs : t.reactionTimeMs))
    .filter((v): v is number => v !== null && v >= 0)
    .sort((a, b) => a - b);
  const count = times.length;
  const mean = count ? times.reduce((a, b) => a + b, 0) / count : null;
  const median = count ? (times[Math.floor((count - 1) / 2)]! + times[Math.floor(count / 2)]!) / 2 : null;
  const deviation = mean === null ? null :
    Math.sqrt(times.reduce((sum, t) => sum + (t - mean) ** 2, 0) / count);
  const stored = !trials.length && (museum || cpt) && hits;
  metrics.push(
    ["Aciertos cronometrados", trials.length ? count : null],
    ["Coeficiente de variación de aciertos", count >= 2 && mean !== null && mean > 0 && deviation !== null
      ? 100 * deviation / mean : null, "%"],
    ["Tiempo medio de aciertos (ms)", stored ? number(data.meanRtMs ?? data.averageReactionTimeMs) : mean],
    ["Mediana de aciertos (ms)", stored ? number(data.medianRtMs) : median],
    ["Desviación estándar de aciertos (ms)", stored ? number(data.sdRtMs ?? data.reactionTimeStdDevMs) : deviation]
  );
  if (count >= 8) {
    const quartile = (fraction: number) => {
      const pos = (count - 1) * fraction;
      const base = Math.floor(pos);
      return times[base]! + (pos - base) * (times[base + 1]! - times[base]!);
    };
    const q3 = quartile(0.75);
    const limit = q3 + 1.5 * (q3 - quartile(0.25));
    metrics.push(["Umbral descriptivo (ms)", limit], ["Aciertos prolongados", times.filter(t => t > limit).length],
      ["Acierto más lento (ms)", times[count - 1]!]);
  }
  if (activity === "go-no-go") {
    const hasResponses = !trials.length || trials.some(t => number(t.reactionTimeMs) !== null);
    metrics.push(["Media de todas las respuestas (ms)", hasResponses ? number(data.averageReactionTimeMs) : null],
      ["Desviación de todas las respuestas (ms)", hasResponses ? number(data.reactionTimeStdDevMs) : null]);
  }
  if (museum) {
    const known = trials.length > 0 && trials.every(t => typeof (t.distractorPlanned ?? t.distractorActive) === "boolean");
    const planned = trials.filter(t => t.distractorPlanned ?? t.distractorActive);
    const started = planned.filter(t => t.distractorId && number(t.distractorOnsetOffsetMs) !== null);
    metrics.push(
      ["Distractores programados", known ? planned.length : null],
      ["Inicios registrados", known ? started.length : null],
      ["Programados sin inicio", known ? planned.length - started.length : null],
      ["Respuestas antes del inicio previsto", known && planned.every(t => number(t.plannedDistractorOnsetMs) !== null)
        ? planned.filter(t => !started.includes(t) && number(t.rtMs) !== null && Number(t.rtMs) < Number(t.plannedDistractorOnsetMs)).length : null],
      ["Combinados solo visuales", known ? started.filter(t => t.blockType === "combined" && t.distractorType === "visual").length : null]
    );
    if (known && trials.every(t => typeof t.isCorrect === "boolean")) {
      const withCue = new Set(started);
      for (const [name, group] of [
        ["Con inicio", started],
        ["Sin inicio", trials.filter(t => !withCue.has(t))]
      ] as const) {
        const hits = group.filter(t => t.isCorrect).length;
        metrics.push([name + " · ensayos", group.length], [name + " · aciertos", hits],
          [name + " · precisión", percentage(hits, group.length), "%"]);
      }
    }
    const combined = trials.filter(t => t.blockType === "combined");
    if (known && combined.length && combined.every(t => typeof t.isCorrect === "boolean")) {
      const exposed = combined.filter(t => started.includes(t) && t.distractorType === "combined");
      const unexposed = combined.filter(t => !started.includes(t));
      if (exposed.length && unexposed.length) metrics.push(
        ["Combinada · con inicio audiovisual", exposed.length],
        ["Combinada · aciertos con inicio audiovisual", exposed.filter(t => t.isCorrect).length],
        ["Combinada · sin inicio", unexposed.length],
        ["Combinada · aciertos sin inicio", unexposed.filter(t => t.isCorrect).length]
      );
    }
    const labels: Record<string, string> = { none: "Sin distractores", visual: "Visual", auditory: "Auditiva", combined: "Combinada" };
    for (const block of rows(result.byCondition)) {
      const label = labels[String(block.condition)];
      if (label) metrics.push(["Precisión · " + label, percentage(number(block.hits), number(block.totalTrials)), "%"]);
    }
  }
  return metrics;
}

export function describeActivity(metrics: Indicator[]): string {
  const get = (label: string) => metrics.find(([name]) => name === label)?.[1] ?? null;
  const total = get("Ensayos");
  const correct = get("Respuestas correctas");
  if (!total || correct === null) return "Faltan datos para resumir esta actividad.";
  const sentences = [`Se resolvieron correctamente ${correct} de ${total} retos.`];
  const omissions = get("Omisiones");
  const respond = get("Ensayos de respuesta");
  const wait = get("Ensayos de espera");
  if (omissions !== null && respond !== 0) sentences.push(omissions
    ? respond ? `En ${omissions} de ${respond} ocasiones faltó la respuesta esperada.` : `En ${omissions} faltó una respuesta esperada.`
    : "No hubo omisiones.");
  const selection = get("Errores de selección");
  if (selection !== null) sentences.push(`Se eligió una cara incorrecta en ${selection} de ${total} ensayos. La puntuación neta resta estos errores de los aciertos.`);
  const errors = get("Errores de comisión");
  if (errors !== null && wait !== 0) sentences.push(wait
    ? `Se respondió en ${errors} de ${wait} ocasiones en las que correspondía esperar.`
    : `Se registraron ${errors} respuestas cuando correspondía esperar.`);
  const withheld = get("Inhibiciones correctas No-Go") ?? get("Rechazos correctos");
  if (withheld !== null) sentences.push(`En ${withheld} ensayos se esperó correctamente sin responder. Estos aciertos cuentan para la precisión y no tienen tiempo de respuesta.`);
  const median = get("Mediana de aciertos (ms)");
  const count = get("Aciertos cronometrados");
  if (median !== null && count) sentences.push(`El tiempo central de los ${count} aciertos cronometrados fue de ${Math.round(median)} ms.`);
  const slow = get("Aciertos prolongados");
  if (slow !== null && slow > 0) {
    sentences.push(`Se detectaron tiempos prolongados en ${slow} de los ${count} aciertos cronometrados. Se conservan en el promedio. La mediana es menos sensible a esas demoras.`);
  }
  const planned = get("Distractores programados");
  const started = get("Inicios registrados");
  if (planned !== null && started !== null && planned > 0) {
    sentences.push(`Se registró el inicio de ${started} de ${planned} distractores previstos.`);
    if (started < planned) {
      const early = get("Respuestas antes del inicio previsto");
      if (early) sentences.push("En " + early + " de " + (planned - started) + " casos sin inicio, la respuesta llegó antes del momento previsto.");
      else sentences.push("Las rondas incluyen retos sin inicio de distractor.");
    }
    const both = get("Combinada · con inicio audiovisual");
    const neither = get("Combinada · sin inicio");
    if (both && neither) sentences.push(`Dentro de la ronda combinada hubo ${get("Combinada · aciertos con inicio audiovisual")} de ${both} aciertos con inicio audiovisual y ${get("Combinada · aciertos sin inicio")} de ${neither} sin inicio.`);
    sentences.push("La comparación describe coincidencias y no demuestra causalidad.");
  }
  return sentences.join(" ");
}

export function distractorStarts(events: TimelineEvent[], interruptions: Data[], evaluationOnly: boolean) {
  const excluded = new Set(interruptions.map(item => item.attemptId).filter(Boolean));
  const starts = events.filter(event => event.type === "DISTRACTOR_STARTED" &&
    (!evaluationOnly || ((!event.attemptId || !excluded.has(event.attemptId)) &&
      (event.activityState === undefined || event.activityState === "running-block"))));
  return (block: Data) => starts.filter(event =>
    (!block.attemptId || !event.attemptId || event.attemptId === block.attemptId) && event.scenarioId === block.scenarioId && event.blockNumber === block.blockNumber).length;
}

export function performanceByRound(activity: string, result: Data, block: number, condition: string) {
  const museum = activity === "visual-discrimination";
  const cpt = activity === "cpt";
  const trials = rows(result.trials).filter(t => museum
    ? t.blockIndex === block - 1 && t.blockType === condition
    : t.blockNumber === block && t.condition === condition);
  const correct = (t: Data) => museum ? t.isCorrect : cpt ? t.hit === true || t.correctRejection === true : t.correct;
  if (!trials.length || trials.some(t => cpt
    ? typeof t.hit !== "boolean" || typeof t.correctRejection !== "boolean"
    : typeof correct(t) !== "boolean")) return null;
  const values = Object.fromEntries(cognitiveIndicators(activity, {trials}));
  const omissions = trials.map(t => museum ? t.isOmission : t.omission);
  const errors = trials.map(t => museum ? !t.isCorrect && !t.isOmission : t.commissionError);
  const count = (flags: unknown[]) => flags.every(flag => typeof flag === "boolean") ? flags.filter(Boolean).length : null;
  const hits = trials.filter(correct).length;
  return {
    hits, total: trials.length, precision: 100 * hits / trials.length,
    omissions: count(omissions), errors: museum && count(omissions) === null ? null : count(errors),
    timed: values["Aciertos cronometrados"], median: values["Mediana de aciertos (ms)"], cv: values["Coeficiente de variación de aciertos"],
    observations: observationSummary(activity, {trials})
  };
}

export function recordedBlinks(events: TimelineEvent[], interruptions: Data[]) {
  const excluded = new Set(interruptions.map(i => i.attemptId).filter(Boolean));
  const valid = events.filter(e => e.type === "BLINK" && e.activityState === "running-block" &&
    e.scenarioId && e.blockNumber != null && (!e.attemptId || !excluded.has(e.attemptId)));
  const durations = valid.map(e => number(e.details?.durationMs)).filter((x): x is number => x !== null && x > 0);
  return {
    total: valid.length,
    bilateral: valid.filter(e => e.details?.eye === "both").length,
    timed: durations.length,
    mean: durations.length ? durations.reduce((sum,d) => sum + d,0) / durations.length : null
  };
}

export function trialLinkage(item: SessionDetail["activityResults"][number],
  groups: NonNullable<TimelineResponse["trialCoverage"]>, interruptions: Data[]) {
  if (!item.attemptId || interruptions.some(event => event.attemptId === item.attemptId)) return null;
  const ids = rows(item.result.trials).map(t => number(t.globalTrialNumber ?? t.trialId));
  if (!ids.length || ids.some(id => id === null || !Number.isInteger(id) || id < 1) || new Set(ids).size !== ids.length) return null;
  const group = groups.find(g => g.scenarioId === item.scenarioId && g.activityId === item.activityId && g.attemptId === item.attemptId);
  if (!group) return null;
  const linked = new Set(group.linked);
  const head = new Set(group.withHead);
  const missing = ids.filter(id => !linked.has(id!));
  return {total:ids.length, linked:ids.length - missing.length, withHead:ids.filter(id => head.has(id!)).length, missing};
}

export function compareRounds(activity: string, result: Data): string {
  const museum = activity === "visual-discrimination";
  const trials = rows(result.trials);
  const round = (condition: string) => {
    const t = trials.find(t => (museum ? t.blockType : t.condition) === condition);
    return t ? performanceByRound(activity, result, museum ? Number(t.blockIndex)+1 : Number(t.blockNumber), condition) : null;
  };
  const base = round(museum ? "none" : "baseline");
  if (!base) return "";
  const changes: string[] = [];
  for (const [key, label] of [["visual","Visual"],["auditory","Auditiva"],["combined","Combinada"]] as const) {
    const current = round(key);
    if (!current) continue;
    const diff = Math.round((current.precision - base.precision)*10)/10;
    changes.push(label + " (" + current.hits + "/" + current.total + ") · " +
      (diff ? Math.abs(diff).toLocaleString("es-EC") + " puntos porcentuales " + (diff > 0 ? "más" : "menos") : "igual porcentaje"));
  }
  if (!changes.length) return "";
  return "Sin distractores acertó " + base.hits + " de " + base.total + " (" + Math.round(base.precision) +
    " %). Comparación con esa ronda de la misma actividad. " + changes.join(". ") +
    ". El orden, la dificultad y el cansancio también pueden influir. Esta comparación no establece un rango clínico.";
}
