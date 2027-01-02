import { organize } from "./ResultsExplorer";
import { resultsLibrary } from "./ResultsLibrary";
import { eventHistory, eventName } from "./EventHistory";
import { readingGuide } from "./ReadingGuide";
import { compareRounds, trialLinkage, performanceByRound, recordedBlinks, cognitiveIndicators, describeActivity, distractorStarts, observationSummary } from "./ResultIndicators";
import { SpecialistDataApi } from "./SpecialistDataApi";
import type { SessionDetail, SessionListItem, TimelineEvent, TimelineSample, TimelineResponse } from "./SpecialistDataApi";
import { createNoticeCard, specialistIcon } from "./SpecialistComponents";

interface ResultsViewOptions {
  openSessionId?: string;
}

export class SpecialistResultsView {
  private readonly api = new SpecialistDataApi();
  private page = 1;
  private readonly pageSize = 10;
  private readonly options: ResultsViewOptions;

  constructor(options: ResultsViewOptions) {
    this.options = options;
  }

  create(): HTMLElement {
    const section = document.createElement("section");
    section.className = "specialistContent sessionBrowser";
    section.innerHTML = `
      <form class="sessionFilters">
        <label>Código del participante<input name="participantCode" maxlength="40" placeholder="Ej. P001"></label>
        <label>Estado<select name="status"><option value="">Todos</option><option value="finished">Finalizada</option><option value="active">En curso</option></select></label>
        <label>Desde<input name="dateFrom" type="date"></label>
        <label>Hasta<input name="dateTo" type="date"></label>
        <button class="primaryAction" type="submit">${specialistIcon("search")}<span>Buscar</span></button>
      </form>
      <div class="sessionViewStatus" role="status">Consultando evaluaciones...</div>
      <div class="sessionViewContent"></div>`;
    const form = section.querySelector<HTMLFormElement>("form")!;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.page = 1;
      void this.loadList(section);
    });
    void (this.options.openSessionId
      ? this.loadDetail(section, this.options.openSessionId)
      : this.loadList(section));
    return section;
  }

  private async loadList(root: HTMLElement): Promise<void> {
    const status = root.querySelector<HTMLElement>(".sessionViewStatus")!;
    const content = root.querySelector<HTMLElement>(".sessionViewContent")!;
    const form = root.querySelector<HTMLFormElement>("form")!;
    const data = new FormData(form);
    status.hidden = false;
    status.textContent = "Consultando evaluaciones...";
    content.replaceChildren();
    try {
      const dateFrom = String(data.get("dateFrom") ?? "");
      const dateTo = String(data.get("dateTo") ?? "");
      const result = await this.api.listSessions({
        participantCode: String(data.get("participantCode") ?? "").trim(),
        status: String(data.get("status") ?? ""),
        dateFrom: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : undefined,
        dateTo: dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : undefined,
        page: this.page,
        pageSize: this.pageSize
      });
      status.hidden = true;
      if (!result.items.length) {
        content.appendChild(createNoticeCard("Sin evaluaciones", "No se encontraron sesiones con los filtros seleccionados."));
        return;
      }
      content.append(this.renderTable(result.items), this.renderPagination(result.pagination, root));
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "No se pudo realizar la consulta";
      status.dataset.tone = "danger";
    }
  }

  private renderTable(items: SessionListItem[]): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "sessionTableWrap";
    wrapper.innerHTML = `<table class="sessionTable"><thead><tr><th>Participante</th><th>Inicio</th><th>Estado</th><th>Escenarios</th><th>Muestras</th><th><span class="srOnly">Acciones</span></th></tr></thead><tbody></tbody></table>`;
    const body = wrapper.querySelector("tbody")!;
    items.forEach((session) => {
      const row = document.createElement("tr");
      row.innerHTML = `<td><strong>${escapeHtml(session.participantCode)}</strong></td><td>${formatDate(session.startedAt)}</td><td><span class="statusPill" data-status="${session.status}">${session.status === "finished" ? "Finalizada" : "En curso"}</span></td><td>${session.scenariosCompleted?.length ?? 0} / 3</td><td>${session.status === "active" && session.sampleCount == null ? "Ver parcial" : formatNumber(session.sampleCount)}</td><td><button class="tableAction" type="button">Ver resultados</button></td>`;
      row.querySelector("button")?.addEventListener("click", () => void this.loadDetail(wrapper.closest(".sessionBrowser")!, session.sessionId));
      body.appendChild(row);
    });
    return wrapper;
  }

  private renderPagination(pagination: { page: number; total: number; totalPages: number }, root: HTMLElement): HTMLElement {
    const nav = document.createElement("nav");
    nav.className = "sessionPagination";
    nav.setAttribute("aria-label", "Paginación de evaluaciones");
    nav.innerHTML = `<button type="button" ${pagination.page <= 1 ? "disabled" : ""}>Anterior</button><span>Página ${pagination.page} de ${Math.max(1, pagination.totalPages)} · ${pagination.total} evaluaciones</span><button type="button" ${pagination.page >= pagination.totalPages ? "disabled" : ""}>Siguiente</button>`;
    const buttons = nav.querySelectorAll("button");
    buttons[0]?.addEventListener("click", () => { this.page -= 1; void this.loadList(root); });
    buttons[1]?.addEventListener("click", () => { this.page += 1; void this.loadList(root); });
    return nav;
  }

  private async loadDetail(root: HTMLElement, sessionId: string): Promise<void> {
    const status = root.querySelector<HTMLElement>(".sessionViewStatus")!;
    const content = root.querySelector<HTMLElement>(".sessionViewContent")!;
    status.hidden = false;
    status.textContent = "Preparando resultados...";
    content.replaceChildren();
    try {
      const [session, timeline] = await Promise.all([
        this.api.getSession(sessionId),
        this.api.getTimeline(sessionId)
      ]);
      status.hidden = true;
      content.appendChild(this.renderDetail(session, timeline, root));
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "No se pudo cargar la evaluación";
      status.dataset.tone = "danger";
    }
  }

  private renderDetail(session: SessionDetail, timeline: TimelineResponse, root: HTMLElement): HTMLElement {
    const detail = document.createElement("article");
    const storedSummary=session.summary ?? {};
    const summary = (storedSummary.evaluationOnly ?? storedSummary) as Record<string,unknown>;
    const orientationAvailable = typeof summary.offTaskOrientationPercentage === "number";
    const seconds = (value: unknown) => typeof value === "number" ? value / 1000 : null;
    detail.className = "resultsDashboard";
    detail.innerHTML = `
      <header class="resultsHeader"><div><button class="backToSessions" type="button">${specialistIcon("arrow-left")} Volver al listado</button><p class="specialistEyebrow">Participante ${escapeHtml(session.participantCode)}</p><h2>Resultados de la evaluación</h2><p>${formatDate(session.startedAt)} · ${session.status === "finished" ? "Sesión finalizada" : "Sesión en curso"}</p></div><div class="exportActions"><button type="button" data-print>Imprimir / Guardar PDF</button><button type="button" data-export="csv">${specialistIcon("download")} CSV</button><button type="button" data-export="json">${specialistIcon("download")} JSON</button></div></header>
      <p class="readingNote">${session.status === "finished" ? "Lectura descriptiva sin diagnóstico." : "Resultados parciales. Se incluyen los registros de evaluación recibidos hasta esta consulta. Vuelve a abrir el informe para actualizarlo."} ${orientationAvailable ? "El desvío de cabeza por sí solo no indica falta de atención." : "Sin resumen de orientación disponible."} Un guion indica datos no disponibles.</p>
      <section class="metricGrid" aria-label="Resumen general">
        ${metric("Muestras", summary.sampleCount, "registros")}
        ${metric("Registros con desvío de cabeza", summary.offTaskOrientationPercentage, "% de registros medidos")}
        ${metric("Episodios de desvío", orientationAvailable ? summary.offTaskEpisodeCount : null, "episodios")}
        ${metric("Actividad motora global · CAM2", summary.globalMotorActivityMean, "anchos de hombros entre detecciones")}
        ${metric("Orientaciones tras distractores", orientationAvailable ? summary.distractorResponseCount : null, "eventos")}
        ${metric("Intervalo medio hasta el desvío", summary.meanDistractorOrientationLatencyMs, "ms")}
        ${metric("Movimiento angular de cabeza · CAM1", summary.headMovementMean, "grados entre detecciones (°)")}
        ${metric("Variabilidad angular de cabeza", summary.headMovementVariability, "grados (°)")}
        ${metric("Desplazamiento de tronco superior · CAM1", summary.trunkMovementMean, "anchos de hombros entre detecciones")}
        ${metric("Variabilidad de desplazamiento superior", summary.trunkMovementVariability, "anchos de hombros")}
        ${metric("Desvío acumulado", orientationAvailable ? seconds(summary.offTaskTotalTimeMs) : null, "s")}
        ${metric("Duración media del desvío", seconds(summary.meanOffTaskDurationMs), "s")}
        ${metric("Duración máxima del desvío", seconds(summary.maxOffTaskDurationMs), "s")}
        ${metric("Retorno medio a la orientación inicial", seconds(summary.meanReturnToTaskLatencyMs), "s")}
      </section>
      <section class="resultsBand"><div class="sectionHeader"><div><p class="specialistEyebrow">Rendimiento</p><h3>¿Cómo respondió en cada actividad?</h3></div></div><p class="indicatorScope">Los tiempos de aciertos incluyen solo respuestas correctas cronometradas. Las inhibiciones y los rechazos correctos cuentan para la precisión. La desviación estándar indica cuánto se dispersan los tiempos respecto a la media. En el museo, la condición corresponde al bloque asignado.</p><div class="activityResults"></div></section>
      <section class="resultsBand"><div class="sectionHeader"><div><p class="specialistEyebrow">Comportamiento</p><h3>Línea temporal</h3></div><div class="chartLegend"><span data-series="head">Cabeza</span><span data-series="trunk">Tronco</span><span data-series="motor">Actividad motora</span><span data-series="event">Distractor</span></div></div><div class="timelineChart"></div></section>
      <section class="resultsBand"><div class="sectionHeader"><div><p class="specialistEyebrow">Comparación</p><h3>Comparación por ronda</h3></div></div><p class="indicatorScope">Si se preveían distractores y hay cero inicios, no se puede confirmar la exposición. Un giro posterior al estímulo no demuestra que este lo provocara.</p><div class="blockTable"></div></section>`;
    detail.querySelector(".backToSessions")?.addEventListener("click", () => void this.loadList(root));
    const library = resultsLibrary(detail);
    library(detail.querySelector(".exportActions")!);
    library(detail.querySelector(".resultsBand:has(.activityResults) .sectionHeader")!, "Rendimiento");
    library(detail.querySelector(".resultsBand:has(.timelineChart) .sectionHeader")!, "Cronología");
    library(detail.querySelector(".resultsBand:has(.blockTable) .sectionHeader")!, "Distractores");
    const guide = readingGuide(summary, this.api);
    this.renderActivityResults(detail.querySelector(".activityResults")!, session.activityResults ?? [], guide.activity);
    guide.attach(guide.section);
    const grid = detail.querySelector(".metricGrid")!;
    const performance = detail.querySelector(".activityResults")!.closest(".resultsBand")!;
    grid.before(performance);
    if (guide.section.childElementCount) {
      const header = document.createElement("div");
      header.className = "sectionHeader";
      const label = document.createElement("div");
      label.append(...guide.section.querySelectorAll(":scope > .specialistEyebrow, :scope > h3"));
      if (!label.childElementCount) label.textContent = "Lectura de la sesión";
      header.append(label);
      library(header, "Cobertura");
      guide.section.prepend(header);
      grid.before(guide.section);
    }
    const scope=document.createElement('p');scope.className='indicatorScope';scope.textContent='Indicadores derivados de las muestras medidas durante evaluación. Se excluyen menú, bienvenida, práctica e intentos interrumpidos cuando existen sus marcas. El desvío compara la orientación de la cabeza con la calibración: no mide la mirada ni demuestra falta de atención. Su porcentaje se calcula sobre registros disponibles, no sobre el tiempo total. «—» significa no disponible; no es un cero. Estos registros no constituyen un diagnóstico de TDAH.';detail.querySelector('.metricGrid')!.before(scope);
    const heading = document.createElement("h3");
    heading.textContent = "Movimiento y orientación";
    const movement = document.createElement("div");
    movement.className = "sectionHeader movementTitle";
    movement.append(heading);
    library(movement, "Movimiento");
    scope.before(movement);
    const help = document.createElement("p");
    help.className = "indicatorScope";
    help.textContent = "El movimiento resume los cambios entre detecciones. La variabilidad indica cuánto difieren entre sí. Un episodio agrupa un intervalo de desvío. El retorno mide cuánto tarda en recuperarse la orientación inicial. Los tiempos de episodios incompletos se excluyen cuando hay marcas de fase.";
    grid.after(help);
    const integrity=storedSummary.integrity as Record<string,unknown>|undefined;
    const quality=summary.dataQuality as Record<string,unknown>|undefined;
    if(quality && !summary.upperBodyQuality){const coverage=document.createElement('p');coverage.className='integrityNotice';coverage.textContent=`Disponibilidad de mediciones sobre ${formatNumber(quality.storedSamples)} registros de evaluación: orientación de cabeza en ${formatNumber(quality.headMeasuredSamples)}; movimiento de tronco en ${formatNumber(quality.trunkMeasuredSamples)}; movimiento corporal en ${formatNumber(quality.bodyMeasuredSamples)}. Estos recuentos no son inferencias independientes ni porcentajes de precisión. Revise los datos faltantes antes de interpretar los promedios.`;detail.querySelector('.metricGrid')!.after(coverage);}
    if(integrity){const notice=document.createElement('p');notice.className='integrityNotice';notice.textContent=`Integridad de registros: ${formatNumber(integrity.capturedSamples)} muestras capturadas; ${formatNumber(integrity.evaluationSamples)} en evaluación; ${formatNumber(integrity.interruptedAttempts)} intentos interrumpidos. Cámara superior disponible en ${formatNumber(integrity.upperCameraAvailableSamples)} muestras.`;detail.querySelector('.metricGrid')!.after(notice);}
    if(integrity && integrity.evaluationSamples === 0 && Number(integrity.capturedSamples)>0) {
      detail.querySelector(".integrityNotice")!.textContent = formatNumber(integrity.capturedSamples) + " muestras capturadas. Aún no hay muestras de evaluación válidas. La exploración, la práctica y los intentos interrumpidos se pueden consultar en la gráfica, pero quedan fuera de los indicadores.";
    }
    if(integrity&&Number(integrity.excludedBoundaryEvents)>0){const excluded=document.createElement('p');excluded.className='integrityNotice';excluded.textContent=`${formatNumber(integrity.excludedBoundaryEvents)} eventos de episodios incompletos fueron excluidos del resumen de evaluación. Revise el historial de eventos incluido en el JSON; sus muestras conductuales son una selección para visualización.`;detail.append(excluded);}
    const interruptions=Array.isArray(storedSummary.interruptions)?storedSummary.interruptions as Array<Record<string,unknown>>:[];
    if(interruptions.length){const list=document.createElement('section');list.className='interruptionList';const title=document.createElement('h3');title.textContent='Intentos interrumpidos';list.append(title);for(const item of interruptions){const row=document.createElement('p');const phase=String(item.activityState??'');row.textContent=`${scenarioLabel(String(item.scenarioId))} · ${formatDuration(Number(item.elapsedMs))} desde el inicio de la sesión · ${phase==='running-block'?'Evaluación':phase.startsWith('practice')?'Práctica':phase==='resting'?'Descanso':phase==='exploring'?'Exploración':'Fuera de ronda o fase desconocida'}`;list.append(row);}detail.append(list);}
    const chart = detail.querySelector<HTMLElement>(".timelineChart")!;
    chart.appendChild(renderTimeline(timeline, interruptions));
    void attachPhotos(chart,session.sessionId,session.activityResults ?? [], timeline.peaks).catch(()=>{});
    const timelineScope=document.createElement('p');timelineScope.className='indicatorScope';timelineScope.textContent='La gráfica y el CSV usan una selección de muestras de todas las fases, incluidas práctica e interrupciones. El resumen usa los registros completos de evaluación cuando están disponibles.';detail.querySelector('.timelineChart')!.before(timelineScope);
    detail.append(eventHistory(timeline.events, interruptions, scenarioLabel, formatDuration));
    const blinks = recordedBlinks(timeline.events, interruptions);
    const eyes = document.createElement("p");
    eyes.className = "eyeSummary";
    eyes.textContent = blinks.total
      ? "Cierres oculares en evaluación · " + blinks.total + " eventos registrados. Bilaterales · " + blinks.bilateral + ". " + (blinks.timed ? "Duración media de " + blinks.timed + " eventos con tiempo válido · " + formatNumber(blinks.mean) + " ms. " : "") +
        "Los cierres de un solo ojo requieren revisión."
      : "Medición insuficiente para confirmar parpadeos. No se registraron cierres válidos. Esto no implica que el participante no haya parpadeado.";
    const rates = timeline.samples.filter(row=>row.activityState==="running-block").map(row=>row.analysisPerformance);
    const medianRate = (key:"faceFps"|"shoulderFps"|"handFps") => {
      const values = rates.flatMap(rate=>typeof rate?.[key]==="number" ? [rate[key]] : []).sort((a,b)=>a-b);
      if (!values.length) return "sin datos";
      const mid = Math.floor(values.length/2);
      return formatNumber((values[mid]! + values[Math.floor((values.length-1)/2)]!)/2);
    };
    if (rates.some(rate=>rate?.faceFps!=null)) {
      eyes.textContent += " Lecturas por segundo (mediana de la serie visible) · ojos válidos " + medianRate("faceFps") +
        " · pose superior " + medianRate("shoulderFps") + " · análisis de manos " +
        (session.cameraConfiguration?.fullBodyCameraConfigured ? medianRate("handFps") : "CAM2 inactiva") + ".";
    }
    guide.section.querySelector(".sectionHeader")!.after(eyes);
    if (session.cameraConfiguration?.fullBodyCameraConfigured && !Number(quality?.bodyMeasuredSamples)) {
      const warning = document.createElement("p");
      warning.className = "integrityNotice";
      warning.setAttribute("role","status");
      warning.textContent = "CAM2 sin mediciones corporales válidas. No interprete los valores ausentes como inmovilidad. Revise la cámara antes de repetir la captura.";
      detail.querySelector(".resultsHeader")!.after(warning);
    }
    if (Number(quality?.bodyMeasuredSamples) > 0) {
      const body = document.createElement("p");
      body.className = "eyeSummary";
      body.textContent = "CAM2 · Actividad motora en " + formatNumber(quality?.bodyMeasuredSamples) +
        " de " + formatNumber(summary.sampleCount) + " muestras. Movimiento medio normalizado por pierna · izquierda " +
        formatNumber(summary.leftLegMovementMean) + " · derecha " + formatNumber(summary.rightLegMovementMean) + ".";
      const hands = summary.handCoverage as Record<string, number> | undefined;
      if (hands) body.textContent += " Manos visibles por muestra · izquierda " + hands.left +
        ", derecha " + hands.right + ". Una sola mano en " + hands.single + " y ambas en " + hands.both +
        ". Cada lado se sigue por separado. El uso del teclado o el ratón puede ocultar una mano o generar movimiento propio de la tarea.";
      eyes.after(body);
    }
    const dimensions = document.createElement("section");
    dimensions.className = "studyDimensions";
    dimensions.innerHTML = `<h3>¿Qué indicadores puedo revisar?</h3>
      <article><strong>Atención sostenida</strong><p>En la estación, revise las omisiones ante objetivos y la variación del tiempo de respuesta. En el museo, contraste los aciertos entre condiciones.</p></article>
      <article><strong>Control inhibitorio</strong><p>En el aula, revise las respuestas cuando tocaba esperar. Estas comisiones son un indicador de inhibición, no una medida directa de impulsividad.</p></article>
      <article><strong>Actividad motora</strong><p>Revise cabeza y hombros en CAM1 y movimientos de brazos, piernas y pelvis en CAM2. Distinga el uso de controles del movimiento espontáneo. El movimiento por sí solo no demuestra hiperactividad.</p></article>`;
    detail.querySelector(".resultsHeader")!.after(dimensions);
    if (timeline.handsByAttempt?.length && session.cameraConfiguration?.fullBodyCameraConfigured) {
      const coverage = document.createElement("section");
      coverage.className = "studyDimensions handReadings";
      coverage.innerHTML = "<h3>CAM2 · Visibilidad de manos por actividad</h3>";
      for (const row of timeline.handsByAttempt) {
        if (!session.activityResults.some(item => item.scenarioId === row.scenarioId && item.attemptId === row.attemptId)) continue;
        const card = document.createElement("article");
        const visible = row.left + row.right - row.both;
        const line = (side:string, count:number, speed:number) =>
          count === 0 ? side + " · Medición insuficiente (sin detecciones)" : side + " · " + count + " visibles · " + (speed ? speed + " con velocidad" : "sin velocidad medible");
        card.innerHTML = `<strong>${escapeHtml(scenarioLabel(row.scenarioId))}</strong>
          <p>Al menos una mano en <b>${visible} de ${row.total}</b> muestras (${row.total > 0 && visible >= 0 && visible <= row.total ? formatNumber(100 * visible / row.total) + " %" : "cobertura no disponible"}).</p>
          <p>${line("Izquierda",row.left,row.leftSpeed)}<br>${line("Derecha",row.right,row.rightSpeed)}</p>
          <p>Ambas · ${row.both} · Sin detección · ${row.checked-visible} · Sin lectura · ${row.total-row.checked}</p>`;
        coverage.append(card);
      }
      if (coverage.children.length > 1) {
        const note = document.createElement("small");
        note.style.gridColumn = "1 / -1";
        note.textContent = "Una mano oculta no equivale a una mano inmóvil. Para medir velocidad se necesitan posiciones consecutivas del mismo lado. Los recuentos corresponden a muestras, no a imágenes independientes.";
        coverage.append(note);
        guide.section.append(coverage);
      }
    }
    if (timeline.trialCoverage) {
      const audit = document.createElement("details");
      audit.className = "linkAudit";
      audit.innerHTML = "<summary>Vinculación de ensayos con CAM1</summary><p>Se revisan todas las muestras de evaluación del mismo intento. Una coincidencia de identificadores no garantiza que la medición coincida con el instante de respuesta.</p>";
      for (const item of session.activityResults ?? []) {
        const info = trialLinkage(item,timeline.trialCoverage,interruptions);
        const row = document.createElement("p");
        row.textContent = scenarioLabel(item.scenarioId) + " · " + (info
          ? info.linked + " de " + info.total + " ensayos con registro y " + info.withHead + " con orientación válida." +
            (info.missing.length ? " Sin registro vinculado en los ensayos " + info.missing.join(", ") + "." : "")
          : "Sin información suficiente para verificar la vinculación.");
        audit.append(row);
        if (info && item.attemptId) {
          const windows = new Map<number,number>();
          const durations = new Map<number,number>();
          for (const event of timeline.events) {
            if (event.attemptId !== item.attemptId || event.scenarioId !== item.scenarioId) continue;
            const id = event.details?.globalTrialNumber;
            if (typeof id !== "number") continue;
            if (event.type === "TRIAL_STARTED") windows.set(id,event.elapsedMs);
            const start = windows.get(id);
            if (event.type === "TRIAL_ENDED" && start != null && event.elapsedMs >= start) durations.set(id,event.elapsedMs-start);
          }
          if (durations.size) row.textContent += " Inicio y final registrados en " + durations.size + " de " + info.total + ".";
          for (const id of info.missing) {
            if (id == null) continue;
            const duration = durations.get(id);
            if (duration != null) row.textContent += " Ensayo " + id + " · " + duration.toLocaleString("es-EC",{maximumFractionDigits:1}) + " ms. Se conserva el resultado sin asignar una medición vecina.";
          }
        }
      }
      if (audit.childElementCount > 2) eyes.after(audit);
    }
    const comparison = detail.querySelector(".blockTable")!;
    const byTask = document.createElement("section");
    byTask.className = "taskComparison";
    byTask.innerHTML = "<h4>Desempeño por condición prevista</h4><p>Compare dentro de una misma tarea. El orden y el cansancio pueden influir. El coeficiente de variación (CV) expresa variación relativa de tiempos de acierto.</p>";
    for (const item of session.activityResults ?? []) {
      const trials = item.result.trials;
      if (!Array.isArray(trials)) continue;
      const museum = item.activityId === "visual-discrimination";
      const rounds = new Map<number,string>();
      for (const trial of trials) {
        if (!trial) continue;
        const block = museum ? trial.blockIndex + 1 : trial.blockNumber;
        const condition = museum ? trial.blockType : trial.condition;
        if (Number.isInteger(block) && block > 0 && typeof condition === "string") rounds.set(block,condition);
      }
      const lines: string[] = [];
      for (const [block, condition] of [...rounds].sort(([a],[b]) => a-b)) {
        const row = performanceByRound(item.activityId,item.result,block,condition);
        if (!row) continue;
        lines.push(`<tr><th scope="row">${block} · ${escapeHtml(conditionLabel(condition))}</th>
          <td>${row.hits} / ${row.total}</td><td><meter min="0" max="100" value="${row.precision}" aria-label="Precisión"></meter> ${formatNumber(row.precision)} %</td>
          <td>${formatNumber(row.omissions)}</td><td>${formatNumber(row.errors)}</td><td>${formatNumber(row.median)}</td><td>${formatNumber(row.cv)}</td><td>${escapeHtml(row.observations.text)} ${escapeHtml(row.observations.caution)}</td></tr>`);
      }
      if (!lines.length) continue;
      const panel = document.createElement("details");
      panel.innerHTML = `<summary>${escapeHtml(scenarioLabel(item.scenarioId))} · ${escapeHtml(activityLabel(item.activityId))}</summary>
        <div class="sessionTableWrap"><table class="sessionTable"><thead><tr><th>Ronda</th><th>Aciertos</th><th>Precisión</th><th>Omisiones</th><th>${museum ? "Selecciones erróneas" : "Comisiones"}</th><th>Mediana (ms)</th><th>Coeficiente de variación (CV, %)</th><th>Observaciones de tiempos</th></tr></thead><tbody>${lines.join("")}</tbody></table></div>`;
      byTask.append(panel);
    }
    if (byTask.querySelector("details")) comparison.before(byTask);
    this.renderBlocks(detail.querySelector(".blockTable")!, summary.byBlock,
      distractorStarts(timeline.events, interruptions, !!storedSummary.evaluationOnly));
    detail.querySelector('[data-export="json"]')?.addEventListener("click", () => downloadJson(session, timeline));
    detail.querySelector('[data-export="csv"]')?.addEventListener("click", () => downloadCsv(session, timeline));
    detail.querySelector("[data-print]")?.addEventListener("click", () => window.print());
    const exportScope=document.createElement("section");exportScope.className="exportScope";
    const original=isNumber(timeline.originalCount)&&timeline.originalCount>=timeline.samples.length?timeline.originalCount:null;
    const selection=original===null?`${timeline.samples.length} muestras recibidas; total original no disponible`:`${timeline.samples.length} muestras seleccionadas de ${original} originales`;
    const reduction=original===null?"No se puede verificar si la serie está reducida.":original>timeline.samples.length?"La serie contiene una selección reducida de instantes.":"Se incluyen todos los instantes recibidos, con campos seleccionados.";
    exportScope.innerHTML=`<h4>Contenido de las exportaciones</h4><p>PDF: resumen descriptivo de las actividades y dimensiones, con cantidades de observaciones. No contiene todas las tablas ni las muestras originales.</p>
      <p>CSV: ${selection}; columnas conductuales, sin resultados cognitivos ni historial de eventos. Incluye las fases recibidas, como exploración, práctica, descanso y evaluación cuando existen. Los filtros de pantalla no cambian esta exportación.</p>
      <p>JSON: sesión, resultados cognitivos, resúmenes y ${timeline.events.length} eventos recibidos, junto con esa misma serie conductual. Incluye el número de observaciones por actividad y bloque. Conserva las fases e intentos almacenados; los filtros de pantalla no se aplican. No es un respaldo de todos los campos originales ni contiene fotografías. ${reduction}</p>
      <p>Unidades del CSV: movimiento y desvío de cabeza en grados; desplazamiento superior y actividad corporal en anchos de hombros. Las celdas vacías indican mediciones ausentes; los ceros se conservan. Los nombres de columnas e identificadores técnicos mantienen su formato de intercambio.</p>`;
    detail.append(exportScope);
    for(const button of detail.querySelectorAll<HTMLButtonElement>("[data-export]"))button.title=button.dataset.export==="csv"?"CSV de muestras seleccionadas · todas las fases recibidas":"JSON de resultados y serie seleccionada · todas las fases recibidas";
    detail.querySelector<HTMLButtonElement>("[data-print]")!.title="PDF del resumen descriptivo; no incluye todos los registros";
    for (const [selector, label] of [
      [".reviewChecklist", "Prioridades de revisión"],
      [".sessionReading", "Recuentos por actividad"],
      [".metricGrid", "Todos los indicadores de movimiento"]
    ] as const) {
      const content = detail.querySelector<HTMLElement>(selector);
      if (!content) continue;
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "resultToggle";
      toggle.textContent = label;
      toggle.setAttribute("aria-expanded","false");
      toggle.onclick = () => toggle.setAttribute("aria-expanded",String(toggle.getAttribute("aria-expanded") !== "true"));
      content.before(toggle);
    }
    organize(detail,session,timeline,summary,interruptions);
    return detail;
  }

  private renderActivityResults(container: Element, results: SessionDetail["activityResults"], report: ReturnType<typeof readingGuide>["activity"]): void {
    if (!results.length) { container.appendChild(createNoticeCard("Sin resultados cognitivos", "La sesión aún no tiene actividades completadas.")); return; }
    results.forEach((item) => {
      const card = document.createElement("article");
      card.className = "activityResultCard";
      card.dataset.scenario = item.scenarioId;
      const entries = cognitiveIndicators(item.activityId, item.result);
      report(activityLabel(item.activityId), entries);
      const values = Object.fromEntries(entries);
      const observations = observationSummary(item.activityId, item.result);
      const overview = [
        ["Precisión", values["Precisión"], "%"],
        ["Aciertos", values["Respuestas correctas"], values["Ensayos"] ? " de " + values["Ensayos"] : ""],
        ["Tiempo típico (mediana)", values["Mediana de aciertos (ms)"], " ms"]
      ] as const;
      const comparison = values["Con inicio · ensayos"] === undefined ? "" :
        `<section class="exposure"><h5>Exposición registrada en el museo</h5>
        ${["Con inicio","Sin inicio"].map(key => `<p><span>${key}</span> <b>${values[key+" · aciertos"]} de ${values[key+" · ensayos"]}</b> ${values[key+" · precisión"] == null ? "—" : formatNumber(values[key+" · precisión"])+" %"}</p>`).join("")}
        <small>Aciertos sobre ensayos. Sin inicio agrupa los no programados y los que no se activaron. Un inicio no confirma percepción.</small></section>`;
      const timing = values["Umbral descriptivo (ms)"] == null ? "" :
        '<p class="timeRule">Se señalan tiempos superiores a ' + formatNumber(values["Umbral descriptivo (ms)"]) + ' ms (tercer cuartil + 1,5 veces el rango intercuartílico). Regla descriptiva para ocho o más aciertos cronometrados, sin valor diagnóstico.</p>';
      card.innerHTML = `<div><span>${escapeHtml(scenarioLabel(item.scenarioId))}</span>
        <h4>${escapeHtml(activityLabel(item.activityId))}</h4></div>
        <section class="readingHighlights">${overview.map(([name, value, unit]) =>
          `<section><small>${name}</small><strong>${formatNumber(value)}${value == null ? "" : unit}</strong></section>`).join("")}</section>
        <p class="statSupport">${escapeHtml(observations.text)} ${escapeHtml(observations.caution)}</p>
        <button type="button" class="resultToggle" aria-expanded="false">Interpretación y desglose</button>
        <p class="readingNote">${escapeHtml(describeActivity(entries))} ${escapeHtml(compareRounds(item.activityId, item.result))}</p>
        ${comparison}
        <dl>${entries.filter(([label]) => !/^(Combinada ·|(Con|Sin) inicio ·)/.test(label) && !overview.some(([name]) => name === label) && !["Respuestas correctas","Mediana de aciertos (ms)"].includes(label)).map(([label, value, unit]) =>
          `<div data-indicator="${escapeHtml(label)}"><dt>${escapeHtml(label)}</dt><dd>${formatNumber(value)}${value === null ? "" : unit ?? ""}</dd></div>`
        ).join("")}</dl>${timing}`;
      const toggle = card.querySelector("button")!;
      toggle.setAttribute("aria-label", "Interpretación y desglose de " + activityLabel(item.activityId));
      toggle.onclick = () => toggle.setAttribute("aria-expanded",String(toggle.getAttribute("aria-expanded") !== "true"));
      container.appendChild(card);
    });
  }

  private renderBlocks(container: Element, value: unknown, starts: (block: Record<string, unknown>) => number): void {
    const blocks = Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
    if (!blocks.length) { container.appendChild(createNoticeCard("Sin bloques disponibles", "Aún no hay muestras de evaluación agrupadas por bloque.")); return; }
    container.innerHTML = `<div class="sessionTableWrap"><table class="sessionTable"><thead><tr><th>Escenario</th><th>Ronda</th><th>Condición prevista</th><th>Muestras</th><th>Desvío de cabeza</th><th>Movimiento de tronco</th><th>Actividad motora</th><th>Distractores iniciados</th><th>Orientaciones posteriores</th></tr></thead><tbody>${blocks.map((block) => `<tr><td>${escapeHtml(scenarioLabel(String(block.scenarioId ?? "")))}</td><td>${formatNumber(block.blockNumber)}</td><td>${escapeHtml(conditionLabel(String(block.condition ?? "—")))}</td><td>${formatNumber(block.sampleCount)}</td><td>${typeof block.offTaskOrientationPercentage === "number" ? formatNumber(block.offTaskOrientationPercentage) + "%" : "—"}</td><td>${formatNumber(block.trunkMovementMean)}</td><td>${formatNumber(block.globalMotorActivityMean)}</td><td>${formatNumber(starts(block))}</td><td>${typeof block.offTaskOrientationPercentage === "number" && starts(block) > 0 ? formatNumber(block.distractorResponseCount) : "—"}</td></tr>`).join("")}</tbody></table></div>`;
  }
}

function renderTimeline(data: TimelineResponse, interruptions: Record<string, unknown>[]): HTMLElement {
  const panel = document.createElement("div");
  if (!data.samples.length && !data.events.length) return drawTimeline(data);
  const excluded = new Set(interruptions.map(i => i.attemptId).filter(Boolean));
  const contexts=[...data.samples,...data.events];
  const worlds = [...new Set(contexts.map(s => s.scenarioId).filter((id): id is string => !!id))];
  const activities=[...new Set(contexts.map(s=>s.activityId).filter((id):id is string=>!!id))];
  const conditions=[...new Set(contexts.map(s=>s.condition).filter((id):id is string=>!!id))];
  panel.innerHTML = `<div class="traceFilters">
    <label>Escenario<select><option value="">Todos</option>${worlds.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(scenarioLabel(id))}</option>`).join("")}</select></label>
    <label>Fase<select><option value="">Todas las fases</option><option value="valid">Evaluación sin interrupción</option><option value="excluded">Intentos interrumpidos</option><option value="practice">Práctica</option></select></label>
    <label>Ronda<select><option value="">Todas</option>${[1,2,3,4].map(n=>`<option>${n}</option>`).join("")}</select></label>
    <label>Señal<select><option value="">Todas</option><option value="head">Cabeza</option><option value="trunk">Tronco</option><option value="motor">Actividad motora CAM2</option></select></label>
    <label>Actividad de la serie<select><option value="">Todas</option>${activities.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(activityLabel(id))}</option>`).join("")}</select></label>
    <label>Condición de la serie<select><option value="">Todas</option>${conditions.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(conditionLabel(id))}</option>`).join("")}</select></label>
    <label><input type="checkbox" checked> Distractores</label>
    <button type="button">Restablecer</button></div>
    <p class="traceSummary"></p><div class="tracePlot"></div>
    <input class="traceSeek" type="range" min="0" aria-label="Recorrer muestras">
    <output class="traceReading"></output>`;
  const filters = panel.querySelectorAll("select");
  const toggle = panel.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const slider = panel.querySelector<HTMLInputElement>(".traceSeek")!;
  const plot = panel.querySelector<HTMLElement>(".tracePlot")!;
  const reading = panel.querySelector("output")!;
  panel.querySelector(".traceFilters")!.addEventListener("photo-time",event=>{
    const target = (event as CustomEvent).detail;
    filters[0]!.value = target.scenario;
    filters[1]!.value = "valid";
    filters[2]!.value = String(target.block ?? "");
    filters[3]!.value = target.signal;
    filters[4]!.value = "";filters[5]!.value = "";
    refresh(target);
  });
  function refresh(target?:{attempt:string;time:number;block:number|null}) {
    const [world, phase, round, signal, activity, condition] = Array.from(filters, f => f.value);
    const include = (s: TimelineResponse["samples"][number] | TimelineEvent) =>
      (!world || s.scenarioId === world) && (!round || String(s.blockNumber) === round) && (!activity || s.activityId === activity) && (!condition || s.condition === condition) &&
      (!phase || (phase === "valid" ? s.activityState === "running-block" && !excluded.has(s.attemptId)
        : phase === "excluded" ? excluded.has(s.attemptId) : s.activityState?.startsWith("practice")));
    const samples = data.samples.filter(include);
    const events = data.events.filter(e => include(e) && ["DISTRACTOR_STARTED","TRIAL_STARTED","TRIAL_ENDED"].includes(e.type));
    const visibleEvents = events.filter(e => toggle.checked || e.type !== "DISTRACTOR_STARTED");
    const distractorCount = events.filter(e => e.type === "DISTRACTOR_STARTED").length;
    panel.querySelector(".traceSummary")!.textContent = samples.length ?
      samples.length + " muestras en la gráfica · " + distractorCount + " inicios de distractor · Tiempo desde el inicio de sesión" + ((data.originalCount ?? 0) > data.samples.length ? " · Serie reducida de " + data.originalCount + " muestras originales" : "") :
      "Sin muestras conductuales para esta selección · " + visibleEvents.length + " marcas temporales disponibles. Pruebe otra fase o ronda.";
    slider.hidden = !samples.length;
    plot.replaceChildren();
    reading.textContent = "";
    if (!samples.length) {plot.append(drawTimeline({samples:[],events:visibleEvents}));return;}
    const rows = samples.map(s => !signal ? s : {...s, fullBodyCamera:signal === "motor" ? s.fullBodyCamera : undefined,upperCamera:{
      head:signal === "head" ? s.upperCamera?.head : undefined,
      trunk:signal === "trunk" ? s.upperCamera?.trunk : undefined
    }});
    plot.append(drawTimeline({samples:rows,events:visibleEvents}));
    const svgs = Array.from(plot.querySelectorAll<SVGSVGElement>("svg[data-time-plot]"));
    const lines = svgs.map(svg => {
      const line = document.createElementNS("http://www.w3.org/2000/svg","line");
      line.classList.add("traceCursor");
      line.setAttribute("y1","15");line.setAttribute("y2",svg.dataset.cursorBottom ?? "120");line.setAttribute("stroke","#364c62");
      svg.append(line); return line;
    });
    const [start,end] = bounds(rows,visibleEvents);
    const position = (time:number) => {
      const x = String(80 + 900 * (time-start)/(end-start));
      lines.forEach((line,i) => {if (!line.parentNode) svgs[i]!.append(line);line.setAttribute("x1",x);line.setAttribute("x2",x);line.dataset.timeMs=String(time);});
    };
    slider.max = String(rows.length - 1);
    function show(index: number) {
      slider.hidden = false;
      const s = rows[index]!;
      position(s.elapsedMs);
      slider.value = String(index);
      const phaseName = s.activityState === "running-block" ? "Tarea" : s.activityState?.startsWith("practice") ? "Práctica" :
        s.activityState === "resting" ? "Descanso" : s.activityState === "exploring" ? "Exploración" : s.activityState === "countdown" ? "Cuenta regresiva" : "Fuera de tarea";
      reading.textContent = [formatDuration(s.elapsedMs),s.scenarioId ? scenarioLabel(s.scenarioId) : "Entre actividades",
        phaseName, s.blockNumber && "Ronda " + s.blockNumber,excluded.has(s.attemptId) && "Intento interrumpido",
        (!signal || signal === "head") && "Cabeza " + formatNumber(s.upperCamera?.head?.movementMagnitude) + " ° entre detecciones",
        (!signal || signal === "trunk") && "Tronco " + formatNumber(s.upperCamera?.trunk?.movementMagnitude) + " anchos de hombros",
        (!signal || signal === "motor") && "Actividad motora " + formatNumber(s.fullBodyCamera?.globalMotorActivity) + " anchos de hombros"].filter(Boolean).join(" · ");
    }
    slider.oninput = () => show(Number(slider.value));
    svgs.forEach(svg => {svg.onpointermove = e => {
      const transform = svg.getScreenCTM();
      if (!transform) return;
      const x = new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse()).x;
      const time = start + (x-80)/900*(end-start);
      show(rows.reduce((best,s,i)=>Math.abs(s.elapsedMs-time)<Math.abs(rows[best]!.elapsedMs-time)?i:best,0));
    };});
    if (signal) {
      const read = (s: TimelineSample) => signal === "motor" ? s.fullBodyCamera?.globalMotorActivity :
        signal === "head" ? s.upperCamera?.head?.movementMagnitude : s.upperCamera?.trunk?.movementMagnitude;
      const peak = rows.reduce((best,s,i) => (read(s) ?? -Infinity) > (best < 0 ? -Infinity : read(rows[best]!) ?? -Infinity) ? i : best,-1);
      if (peak >= 0) {
        const jump = document.createElement("button");
        jump.type = "button";
        jump.className = "secondaryAction";
        jump.textContent = "Ir al máximo visible · " + formatDuration(rows[peak]!.elapsedMs);
        jump.onclick = () => { show(peak); slider.focus(); };
        plot.append(jump);
      }
    }
    if (!target) show(0);
    else {
      const exact = rows.findIndex(s=>s.attemptId===target.attempt && s.blockNumber===target.block &&
        Math.abs(s.elapsedMs-target.time)<0.001);
      if (exact>=0) show(exact);
      else if (target.time >= start && target.time <= end && rows.some(s=>s.attemptId===target.attempt && s.blockNumber===target.block)) {
        position(target.time);
        reading.textContent = "Foto a los " + (target.time/1000).toFixed(2) + " s · Instante ausente de la serie reducida.";
      } else {
        lines.forEach(line=>line.remove());
        slider.hidden = true;
        reading.textContent = "Foto fuera del intervalo visible de este intento. No se asignó otra muestra.";
      }
    }
  }
  filters.forEach(f => f.onchange = () => refresh());
  toggle.onchange = () => refresh();
  panel.querySelector("button")!.onclick = () => {filters.forEach(f=>f.selectedIndex=0);toggle.checked=true;refresh();};
  refresh();
  return panel;
}

function bounds(samples:TimelineResponse["samples"], events:TimelineEvent[]):[number,number] {
  const times = [...samples,...events].map(s=>s.elapsedMs);
  const first = Math.min(...times);
  return [first, Math.max(first+1,...times)];
}

function drawTimeline(timeline: TimelineResponse): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "timelineCanvas tracePanels";
  if (!timeline.samples.length && !timeline.events.length) { wrapper.appendChild(createNoticeCard("Sin serie temporal", "No existen muestras conductuales ni marcas temporales disponibles para esta sesión.")); return wrapper; }
  const [minTime,maxTime] = bounds(timeline.samples, timeline.events);
  const x = (time: number) => 80 + ((time-minTime) / (maxTime-minTime)) * 900;
  const axis = (height:number) => `<line x1="80" y1="${height-30}" x2="980" y2="${height-30}" stroke="#bccbd4"/><text x="80" y="${height-8}">${formatDuration(minTime)}</text><text x="980" y="${height-8}" text-anchor="end">${formatDuration(maxTime)} desde inicio de sesión</text>`;
  const signals: Array<[string,string,string,(s:TimelineSample)=>number|null|undefined]> = [
    ["Movimiento angular de cabeza · CAM1","° entre detecciones","seriesHead",s=>s.upperCamera?.head?.movementMagnitude],
    ["Desplazamiento de tronco superior · CAM1","anchos de hombros entre detecciones","seriesTrunk",s=>s.upperCamera?.trunk?.movementMagnitude],
    ["Actividad motora corporal · CAM2","anchos de hombros entre detecciones","seriesMotor",s=>s.fullBodyCamera?.globalMotorActivity]
  ];
  for (const [name,unit,cls,read] of signals) {
    const values = timeline.samples.map(read).filter(isNumber);
    const height = values.length ? 150 : 80;
    const max = Math.max(...values,0.01);
    const y = (v:number) => 120 - 100*v/max;
    let connected=false;
    const path = timeline.samples.map((s,i)=>{
      const previous=timeline.samples[i-1];
      if(previous && (s.elapsedMs-previous.elapsedMs>5000 || previous.scenarioId!==s.scenarioId || previous.attemptId!==s.attemptId || previous.blockNumber!==s.blockNumber || previous.activityState!==s.activityState)) connected=false;
      const v=read(s);if(!isNumber(v)){connected=false;return "";}
      const command=connected?"L":"M";connected=true;return `${command}${x(s.elapsedMs).toFixed(1)},${y(v).toFixed(1)}`;
    }).join(" ");
    const panel=document.createElement("section");panel.className="tracePanel";
    panel.innerHTML=`<h4>${name}</h4><small>Unidad: ${unit}. Escala vertical propia.</small>${values.length ? "" : "<p class=traceUnavailable>Señal no disponible para esta selección. No equivale a movimiento cero.</p>"}
      <svg data-time-plot data-cursor-bottom="${height-30}" data-time-start="${minTime}" data-time-end="${maxTime}" viewBox="0 0 1000 ${height}" role="img" aria-label="${name}">${axis(height)}${values.length ? `<text x="5" y="25">${formatNumber(Math.max(...values))}</text><text x="20" y="120">0</text><path class="${cls}" d="${path}"/>` : ""}</svg>`;
    wrapper.append(panel);
  }
  const events=document.createElement("section");events.className="tracePanel traceEvents";
  const temporal=timeline.events.filter(e=>["TRIAL_STARTED","TRIAL_ENDED","DISTRACTOR_STARTED"].includes(e.type));
  events.innerHTML=`<h4>Estímulos, respuestas y distractores</h4><small>Marcas registradas; los resultados se sitúan al cierre del ensayo, no en la pulsación.</small>${!temporal.length ? "<p>Sin marcas compatibles para esta selección. Consulte los avisos de Eventos relacionados.</p>" : ""}
    <svg data-time-plot data-cursor-bottom="85" data-time-start="${minTime}" data-time-end="${maxTime}" viewBox="0 0 1000 115" role="img" aria-label="Eventos registrados en el tiempo">${axis(115)}${temporal.map(e=>`<line class="${e.type==="DISTRACTOR_STARTED"?"eventMarker":"trialMarker"}" x1="${x(e.elapsedMs)}" x2="${x(e.elapsedMs)}" y1="${e.type==="TRIAL_STARTED"?15:e.type==="TRIAL_ENDED"?40:65}" y2="${e.type==="TRIAL_STARTED"?35:e.type==="TRIAL_ENDED"?60:85}" stroke="${e.type==="DISTRACTOR_STARTED"?"#a96e27":"#45639b"}"><title>${escapeHtml(eventLabel(e))}</title></line>`).join("")}</svg>`;
  wrapper.append(events);
  const distractors = timeline.events.filter((event) => event.type === "DISTRACTOR_STARTED");
  const list=document.createElement("div");list.className="eventList";
  list.innerHTML=`<strong>Inicios visibles (${distractors.length})${distractors.length>12?" · primeros 12":""}</strong>${distractors.slice(0,12).map(e=>`<span>${formatDuration(e.elapsedMs)} · ${escapeHtml(conditionLabel(String(e.details?.distractorType??"Distractor")))}</span>`).join("")}`;
  wrapper.append(list);
  return wrapper;
}

function conditionLabel(condition: string): string {
  const labels = new Map([["baseline","Sin distractores"], ["none","Sin distractores"], ["visual","Visual"], ["auditory","Auditiva"], ["combined","Combinada"]]);
  return labels.get(condition) ?? condition;
}

function metric(label: string, value: unknown, suffix: string): string { return `<article class="metricCard"><span>${label}</span><strong>${formatNumber(value)}</strong><small>${suffix}</small></article>`; }
function formatNumber(value: unknown): string { return typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 }).format(value) : "—"; }
function formatDate(value: string): string { return new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
function formatDuration(ms: number): string { const seconds = Math.round(ms / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; }
function isNumber(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function escapeHtml(value: string): string { const node = document.createElement("span"); node.textContent = value; return node.innerHTML; }

function scenarioLabel(value: string): string { return ({ classroom: "Aula escolar", "space-station": "Estación espacial", "interactive-museum": "Museo interactivo" } as Record<string, string>)[value] ?? value; }
function activityLabel(value: string): string { return ({ "go-no-go": "Go / No-Go", cpt: "CPT", "visual-discrimination": "Discriminación visual" } as Record<string, string>)[value] ?? value; }
function eventLabel(event: TimelineEvent): string { return `${formatDuration(event.elapsedMs)} · ${eventName(event.type)} · ${conditionLabel(String(event.details?.distractorType ?? ""))}`; }
function downloadJson(session: SessionDetail, timeline: TimelineResponse): void {
  const exportInfo={description:"Resultados y serie conductual con campos seleccionados. Consulte las cantidades incluidas y originales; no es un respaldo íntegro ni incluye fotografías.",
    samplesIncluded:timeline.samples.length,originalSamples:isNumber(timeline.originalCount)?timeline.originalCount:null,eventsIncluded:timeline.events.length,
    phases:[...new Set(timeline.samples.map(s=>s.activityState??"unknown"))],screenFiltersApplied:false,
    summaryScope:session.summary?.evaluationOnly?"Bloques de evaluación; se excluyen intentos interrumpidos identificables.":"Resumen recibido sin separación de fases disponible.",
    activities:session.activityResults.map(a=>{
      const groups=new Map<string,{block:number;condition:string}>();
      for(const t of Array.isArray(a.result.trials)?a.result.trials as Record<string,unknown>[]:[]){
        const block=a.activityId==="visual-discrimination"?Number(t.blockIndex)+1:t.blockNumber;
        const condition=a.activityId==="visual-discrimination"?t.blockType:t.condition;
        if(isNumber(block)&&typeof condition==="string")groups.set(JSON.stringify([block,condition]),{block,condition});
      }
      return {scenarioId:a.scenarioId,activityId:a.activityId,observations:observationSummary(a.activityId,a.result),
        indicators:cognitiveIndicators(a.activityId,a.result),blocks:[...groups.values()].map(g=>({...g,observations:performanceByRound(a.activityId,a.result,g.block,g.condition)?.observations??null}))};
    })};
  download(`evaluacion-${session.participantCode}-${session.sessionId}.json`, JSON.stringify({ session, timeline, exportInfo }, null, 2), "application/json");
}
function downloadCsv(session: SessionDetail, timeline: TimelineResponse): void { const rows = [["participantCode","sessionId","elapsedMs","scenarioId","attemptId","activityState","blockNumber","headMovement","orientationDeviation","trunkMovement","globalMotorActivity"], ...timeline.samples.map((sample) => [session.participantCode, session.sessionId, sample.elapsedMs, sample.scenarioId ?? "", sample.attemptId??"",sample.activityState??"",sample.blockNumber ?? "", sample.upperCamera?.head?.movementMagnitude ?? "", sample.upperCamera?.head?.orientationDeviation ?? "", sample.upperCamera?.trunk?.movementMagnitude ?? "", sample.fullBodyCamera?.globalMotorActivity ?? ""])]; download(`evaluacion-${session.participantCode}-${session.sessionId}.csv`, rows.map((row) => row.map(csvCell).join(",")).join("\n"), "text/csv;charset=utf-8"); }
function csvCell(value: unknown): string { return `"${String(value).replace(/"/g, '""')}"`; }
function download(filename: string, content: string, type: string): void { const url = URL.createObjectURL(new Blob([content], { type })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); }

import { attachPhotos } from "./PhotoPanel";
