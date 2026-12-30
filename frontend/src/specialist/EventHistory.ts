import type { TimelineEvent } from "./SpecialistDataApi";

const names = new Map(Object.entries({
  ACTIVITY_STARTED: "Inicio de actividad", ACTIVITY_INTERRUPTED: "Actividad interrumpida",
  TRIAL_FACE_OBSERVED: "Primera orientación del ensayo", TRIAL_STARTED: "Inicio de ensayo", TRIAL_ENDED: "Fin de ensayo",
  BLINK: "Cierre ocular", HEAD_TURN: "Giro de cabeza", POSTURE_CHANGE: "Cambio de postura",
  OFF_TASK_ORIENTATION_START: "Comenzó un desvío de cabeza",
  OFF_TASK_ORIENTATION_END: "Terminó un desvío de cabeza",
  RETURN_TO_TASK: "Retorno a la orientación inicial", LARGE_BODY_MOVEMENT: "Movimiento corporal amplio",
  DISTRACTOR_STARTED: "Inicio de distractor", DISTRACTOR_ENDED: "Fin de distractor",
  DISTRACTOR_ORIENTATION_RESPONSE: "Giro posterior al distractor",
  CAMERA_DISCONNECTED: "Cámara desconectada", CAMERA_RECONNECTED: "Cámara reconectada",
  ANALYSIS_ERROR: "Incidencia de medición", BUFFER_OVERFLOW: "Capacidad de registro excedida"
}));

export function eventName(type: string): string {
  return names.get(type) ?? "Otro evento";
}

export function eventHistory(events: TimelineEvent[], interruptions: Record<string, unknown>[],
  scenario: (id: string) => string, time: (ms: number) => string) {
  const panel = document.createElement("details");
  panel.className = "eventHistory rawEvents";
  const excluded = new Set(interruptions.map(item => item.attemptId).filter(Boolean));
  const buckets = new Map<string, TimelineEvent[]>();
  for (const event of events) {
    const group = !event.scenarioId ? "Entre actividades" :
      excluded.has(event.attemptId) ? "Intentos interrumpidos" :
      event.activityState === "running-block" ? scenario(event.scenarioId) :
      event.activityState?.startsWith("practice") ? "Práctica" : "Otras fases o fase desconocida";
    if (!buckets.has(group)) buckets.set(group, []);
    buckets.get(group)!.push(event);
  }
  const title = document.createElement("summary");
  title.textContent = "Consultar historial de eventos · " + events.length;
  panel.append(title);
  const intro = document.createElement("p");
  intro.textContent = "Cada grupo incluye solo su fase. Los registros entre actividades y de práctica no cuentan en el resumen de evaluación.";
  panel.append(intro);
  for (const [group, rows] of buckets) {
    const section = document.createElement("details");
    const heading = document.createElement("summary");
    heading.textContent = group + " · " + rows.length;
    section.append(heading);
    const byType = new Map<string, TimelineEvent[]>();
    for (const row of rows) {
      if (!byType.has(row.type)) byType.set(row.type, []);
      byType.get(row.type)!.push(row);
    }
    for (const [type, groupRows] of byType) {
      const item = document.createElement("details");
      const label = document.createElement("summary");
      label.textContent = eventName(type) + " · " + groupRows.length;
      item.append(label);
      item.addEventListener("toggle", () => {
        if (!item.open || item.childElementCount > 1) return;
        const list = document.createElement("ul");
        for (const event of groupRows) {
          const entry = document.createElement("li");
          entry.textContent = [time(event.elapsedMs),event.scenarioId && scenario(event.scenarioId),
            event.blockNumber && "Ronda " + event.blockNumber].filter(Boolean).join(" · ");
          list.append(entry);
        }
        item.append(list);
      });
      section.append(item);
    }
    panel.append(section);
  }
  return panel;
}
