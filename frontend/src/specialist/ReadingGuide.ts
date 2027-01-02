import type { SpecialistDataApi } from "./SpecialistDataApi";

type Counts = Record<string, number>;
type Issue = { tema: string; cantidad: number; total: number; text: string };

export function readingGuide(summary: Record<string, unknown>, api: SpecialistDataApi) {
  const quality = summary.upperBodyQuality as Counts | undefined;
  const total = Number(summary.sampleCount);
  const issues: Issue[] = [];
  const examples: string[] = [];
  const angle = summary.posture as Record<string, { count: number; mean: number | null }> | undefined;
  const bodySource = (summary.posture as {source?:string} | undefined)?.source === "CAM2";
  const hasAngles = (summary.measurementVersions as string[] | undefined)?.includes("camera-quality-v3");
  const percentage = (n: number, d: number) => {
    if (!Number.isFinite(n) || !Number.isFinite(d) || d <= 0 || n < 0 || n > d) return "—";
    const value = 100 * n / d;
    if (n > 0 && value < 0.01) return "menos de 0,01";
    if (n < d && value > 99.99) return "más de 99,99";
    return value.toLocaleString("es-EC", { maximumFractionDigits: 2 });
  };
  const ratio = (n: number, d: number) => n + " de " + d + " (" + percentage(n,d) + " %)";
  const section = document.createElement("section");
  section.className = "resultsBand qualityReport";
  const add = (tema: string, cantidad: number, total: number, text: string) => {
    if (Number.isFinite(cantidad) && Number.isFinite(total) && cantidad > 0 && total > 0 && cantidad <= total) {
      const index = issues.findIndex(issue => issue.tema === tema);
      if (index === -1) issues.push({ tema, cantidad, total, text });
      else if (cantidad / total > issues[index]!.cantidad / issues[index]!.total) issues[index] = { tema, cantidad, total, text };
    }
  };
  if (quality && Number.isFinite(total) && total > 0) {
    const measured = (summary.dataQuality ?? {}) as Counts;
    const valid = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= total ? value : null;
    const gauge = (title: string, value: unknown) => {
      const count = valid(value);
      return `<div><strong>${title}</strong><span>${count === null ? "Sin recuento disponible" : count + " / " + total + " · " + percentage(count,total) + " %"}</span>${count === null ? "" : `<progress max="${total}" value="${count}" aria-label="${title}"></progress>`}</div>`;
    };
    const n = valid(measured.headMeasuredSamples);
    const trunk = valid(quality.trunkAvailable);
    const tiltCount = valid(hasAngles && angle?.trunk ? angle.trunk.count : bodySource ? undefined : quality.trunkLean);
    if (tiltCount !== null) examples.push((bodySource ? "CAM2" : "CAM1") + " · Se pudo estimar la inclinación en " + ratio(tiltCount, total) +
      " muestras. El porcentaje indica cobertura, no cuánto se inclinó la persona.");
    section.innerHTML = `<p class="specialistEyebrow">Calidad de la medición</p>
      <h3>¿Qué se pudo medir?</h3>
      <div class="coverageGrid">${gauge("CAM1 · Orientación de cabeza", n)}
      ${gauge("CAM1 · Movimiento de cabeza", quality.headMotion)}
      ${gauge("CAM1 · Tronco superior detectado", trunk)}
      ${gauge("CAM1 · Movimiento de tronco superior", measured.trunkMeasuredSamples)}
      ${gauge(bodySource ? "CAM2 · Inclinación de tronco" : "Inclinación de tronco", tiltCount)}${hasAngles && angle?.shoulders ? gauge("Ángulo de hombros", angle.shoulders.count) : ""}</div>`;
    const note = document.createElement("p");
    note.className = "qualityCaution";
    const lines = [n !== null && n > 0 && valid(quality.headDeviated) !== null && quality.headDeviated! <= n ? `Se registró desvío de cabeza en ${quality.headDeviated} de ${n} orientaciones medidas.` : "Sin datos suficientes de orientación."];
    if (trunk !== null && trunk > 0 && valid(quality.lowTrunk) !== null && quality.lowTrunk! <= trunk) lines.push(`Calidad baja en ${quality.lowTrunk} de ${trunk} detecciones de tronco superior de CAM1.`);
    if (tiltCount === 0) lines.push(bodySource ? "CAM2 no aportó mediciones de inclinación. Las detecciones de hombros de CAM1 no las sustituyen. Revise la cámara corporal y la visibilidad de las caderas." : "El movimiento de hombros permite estimar desplazamiento, pero faltan referencias de cadera para medir la inclinación. Revise el encuadre antes de la siguiente sesión.");
    if (tiltCount === 1) lines.push("Solo se obtuvo una muestra de inclinación. No permite evaluar cambios de postura. Compruebe que ambas caderas permanezcan visibles junto con la cabeza y los hombros.");
    if (hasAngles && angle) {
      for (const [key, label] of [["trunk","Desviación del tronco respecto a la vertical"],["shoulders","Desnivel de hombros respecto a la horizontal"]] as const) {
        const data = angle[key];
        if (data && data.count > 1 && data.count <= total && data.mean != null && Number.isFinite(data.mean)) {
          lines.push(label + " en la imagen · " + data.mean.toLocaleString("es-EC",{maximumFractionDigits:1}) +
            "° en promedio absoluto sobre " + data.count + " muestras válidas.");
        }
      }
      if (tiltCount !== null && tiltCount > 1 && tiltCount < total) lines.push("La media solo describe los momentos con eje visible. Para mejorar la cobertura encuadre hombros y caderas en la cámara corporal.");
    }
    if (trunk === 0) lines.push("Sin detecciones de tronco superior de CAM1. Compruebe que ambos hombros estén visibles.");
    lines.push("Las coberturas anteriores usan el total de muestras almacenadas. La calidad baja usa únicamente detecciones válidas de CAM1; una muestra ausente no es un movimiento igual a cero.");
    note.textContent = lines.join(" ");
    section.append(note);
    if (n !== null) add("cobertura",total-n,total,"CAM1 · Sobre el total de muestras de evaluación. La orientación solo se calcula con detecciones válidas. Revise los intervalos sin medición.");
    const reference = bodySource ? total : trunk;
    if (reference !== null && tiltCount !== null && tiltCount <= reference) add("inclinacion",reference-tiltCount,reference,
      (bodySource ? "CAM2 · Muestras sin medición sobre el total de muestras de evaluación. " : "CAM1 · Detecciones sin inclinación sobre las detecciones válidas de tronco superior. ") +
      "Revise la visibilidad de ambas caderas. Una medición de hombros no permite por sí sola evaluar inclinación.");
  }

  function activity(name: string, entries: [string, number | null, string?][]) {
    const values = Object.fromEntries(entries) as Counts;
    const n = values["Ensayos"]!;
    add("demoras",values["Aciertos prolongados"]!,values["Aciertos cronometrados"]!,name + " · Compare la mediana con la media antes de interpretar la rapidez.");
    add("exposicion",values["Programados sin inicio"]!,values["Distractores programados"]!,name + " · Use los inicios registrados para comparar exposición. La condición programada por sí sola no basta.");
    const responseTrials = "Ensayos de respuesta" in values ? values["Ensayos de respuesta"] : n;
    const observations: string[] = [];
    for (const [label, count, base] of [
      ["omisiones al responder", values["Omisiones"], responseTrials],
      ["respuestas cuando tocaba esperar", values["Errores de comisión"], values["Ensayos de espera"]],
      ["elecciones incorrectas", values["Errores de selección"], n],
      ["distractores iniciados", values["Inicios registrados"], values["Distractores programados"]]
    ] as const) {
      if (count != null && base && count >= 0 && count <= base) observations.push(label + " en " + ratio(count,base));
    }
    if (observations.length) examples.push(name + " · " + observations.join(". ") + ".");
    add("omisiones",values["Omisiones"]!,responseTrials!,name + " · Revise los ensayos en los que faltó una respuesta esperada.");
    add("comisiones",values["Errores de comisión"]!,values["Ensayos de espera"]!,name + " · Revise las respuestas emitidas cuando correspondía esperar.");
    add("seleccion",values["Errores de selección"]!,n,name + " · Compare los errores entre rondas sin atribuirlos automáticamente al distractor.");
  }

  function attach(container: HTMLElement) {
    const help = document.createElement("details");
    help.className = "indicatorHelp";
    help.innerHTML = `<summary>Cómo interpretar estos resultados</summary>
      <dl>
        <dt>1. ¿Hubo datos suficientes?</dt><dd>Revise primero la cobertura. Cada muestra corresponde a un instante de captura. Un cero medido es distinto de un dato ausente. Las muestras cercanas pueden pertenecer al mismo movimiento.</dd>
        <dt>2. ¿Qué detectó CAM1?</dt><dd>La orientación describe hacia dónde apunta la cabeza. No confirma la dirección de la mirada ni la atención. El movimiento indica desplazamiento entre imágenes. En las nuevas sesiones, CAM2 estima la inclinación usando hombros y caderas. El desnivel de hombros por sí solo no lo sustituye. Una cámara torcida afecta ambos ángulos.</dd>
        <dt>3. ¿Qué pedía la tarea?</dt><dd>Una omisión es no responder cuando se debía. Una comisión es responder cuando se debía esperar. En el museo un error de selección es elegir otra cara. Compare cada error con las oportunidades de cometerlo.</dd>
        <dt>4. ¿Qué significa el tiempo?</dt><dd>1 000 ms equivalen a un segundo. La mediana es el valor central de los aciertos cronometrados. Si la media es mayor, revise si unas pocas respuestas largas la elevaron. Esperar correctamente no genera tiempo de reacción.</dd>
        <dt>5. ¿Apareció el distractor?</dt><dd>Programado indica intención. Inicio registrado indica que el sistema lo activó. En el museo una respuesta temprana puede evitarlo. Compare bloques de la misma tarea y revise el número de ensayos. El inicio no confirma que el participante lo percibiera ni que causara un error.</dd>
      </dl>`;
    container.append(help);
    if (examples.length) {
      const overview = document.createElement("div");
      overview.className = "sessionReading";
      const title = document.createElement("h3");
      title.textContent = "Lectura de esta sesión";
      overview.append(title);
      for (const text of examples) {
        const line = document.createElement("p");
        line.textContent = text;
        overview.append(line);
      }
      container.append(overview);
    }
    if (!issues.length) return;
    const priorities = ["inclinacion", "exposicion", "cobertura", "omisiones", "comisiones", "seleccion", "demoras"];
    issues.sort((a,b) => priorities.indexOf(a.tema) - priorities.indexOf(b.tema));
    const checklist = document.createElement("section");
    checklist.className = "reviewChecklist";
    const title = document.createElement("h3");
    title.textContent = "Qué revisar antes de interpretar";
    const list = document.createElement("ul");
    const names: Record<string,string> = {
      inclinacion:"Mediciones de inclinación ausentes", exposicion:"Distractores sin inicio registrado",
      cobertura:"Muestras sin orientación", omisiones:"Respuestas omitidas", comisiones:"Respuestas durante la espera",
      seleccion:"Elecciones incorrectas", demoras:"Aciertos prolongados"
    };
    for (const issue of issues) {
      const row = document.createElement("li");
      const label = document.createElement("strong");
      label.textContent = names[issue.tema] + " · " + issue.cantidad + " de " + issue.total;
      row.append(label,document.createTextNode(issue.text));
      list.append(row);
    }
    const explanation = document.createElement("p");
    explanation.textContent = "Se presenta una actividad por indicador, la de mayor proporción observada. Las tareas tienen reglas diferentes. Este listado orienta la revisión y no establece un diagnóstico.";
    checklist.append(title, explanation, list);
    container.append(checklist);
    const panel = document.createElement("section");
    panel.className = "aiReview";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Priorizar con IA local";
    const note = document.createElement("p");
    note.setAttribute("role", "status");
    note.textContent = "La IA puede elegir un aspecto para revisar entre los hallazgos calculados. Solo usa recuentos locales.";
    const explain = (issue: Issue) => {
      const next = issues.find(item => priorities.indexOf(item.tema) >= 3 && item !== issue);
      const main = names[issue.tema] + " en " + ratio(issue.cantidad, issue.total) + ". " + issue.text;
      return next ? main + " Después, revise " + names[next.tema]!.toLowerCase() +  " en " +
        ratio(next.cantidad,next.total) + ". " + next.text : main;
    };
    button.onclick = async () => {
      button.disabled = true;
      note.textContent = "Revisando los indicadores…";
      try {
        const topic = await api.review(issues.map(({tema,cantidad,total}) => ({tema,cantidad,total})));
        const selected = issues.find(issue => issue.tema === topic);
        if (!selected) throw new Error();
        note.textContent = "Prioridad sugerida por IA local · " + explain(selected) + " Verifique con el registro original.";
        panel.classList.add("reviewReady");
      } catch {
        const issue = issues[0]!;
        note.textContent = "IA no disponible. Revisión por reglas · " + explain(issue);
        panel.classList.add("reviewReady");
        button.disabled = false;
      }
    };
    panel.append(button, note);
    container.append(panel);
  }

  return { section, activity, attach };
}
