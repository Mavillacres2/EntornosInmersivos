import { SpecialistDataApi } from "./SpecialistDataApi";
import type { SessionDetail, TimelineResponse } from "./SpecialistDataApi";
import { cognitiveIndicators, recordedBlinks, trialLinkage } from "./ResultIndicators";

const columns = ["Código","Sesión","Inicio","Estado","Actividad","Intento","Ensayos","Vinculados","Con orientación","Sin vínculo","Inicio y fin","CAM1 nueva en ensayo","Precisión (%)","Mediana (ms)","CV (%)","Cierres","Bilaterales","Interrupciones"];
type Value = string | number | null | undefined;

export function researchRows(session: SessionDetail, timeline: TimelineResponse): Value[][] {
  const interruptions = timeline.events.filter(e => e.type === "ACTIVITY_INTERRUPTED").map(e=>({attemptId:e.attemptId}));
  const base = [session.participantCode,session.sessionId,session.startedAt,session.status === "finished" ? "Finalizada" : "Parcial"];
  if (!session.activityResults?.length) return [[...base,"Sin resultados",...Array(12).fill(null),interruptions.length]];
  return session.activityResults.map(item => {
    const metrics = Object.fromEntries(cognitiveIndicators(item.activityId,item.result));
    const linked = trialLinkage(item,timeline.trialCoverage ?? [],interruptions);
    const events = timeline.events.filter(e => item.attemptId && e.attemptId === item.attemptId &&
      e.scenarioId === item.scenarioId && e.activityState === "running-block");
    const blink = recordedBlinks(events,interruptions);
    const starts = new Map<number,number>();
    const faces = new Set<number>();
    const paired = new Set<number>();
    for (const event of events) {
      const id = event.details?.globalTrialNumber;
      if (typeof id !== "number") continue;
      if (event.type === "TRIAL_FACE_OBSERVED") faces.add(id);
      if (event.type === "TRIAL_STARTED") starts.set(id,event.elapsedMs);
      if (event.type === "TRIAL_ENDED" && event.elapsedMs >= (starts.get(id) ?? Infinity)) paired.add(id);
    }
    return [...base,item.activityId,item.attemptId,metrics["Ensayos"],linked?.linked,linked?.withHead,
      linked?.missing.join(" ") || (linked ? "Ninguno" : null),starts.size ? paired.size : null,starts.size ? [...faces].filter(id=>starts.has(id)).length : null,
      metrics["Precisión"],metrics["Mediana de aciertos (ms)"],metrics["Coeficiente de variación de aciertos"],
      blink.total || null,blink.total ? blink.bilateral : null,interruptions.length];
  });
}

export function researchView(open: (id:string)=>void) {
  const api = new SpecialistDataApi();
  const root = document.createElement("section");
  root.className = "specialistContent researchView";
  root.innerHTML = `<form class="sessionFilters"><label>Código<input maxlength="40" name="code" placeholder="Todos"></label>
    <label>Sesiones<select name="status"><option value="finished">Finalizadas</option><option value="active">En curso</option><option value="">Todas</option></select></label>
    <button class="primaryAction">Consultar</button></form>
    <p role="status"></p><p>Una fila por actividad. El código abre el informe. Vinculados cuenta ensayos con muestra periódica. CAM1 nueva cuenta ensayos con una detección facial propia desde esta versión. Las interrupciones corresponden a toda la sesión. El guion indica información insuficiente o sin registro. Los cierres incluyen detecciones unilaterales.</p>
    <div class="sessionTableWrap" tabindex="0"><table class="sessionTable"><thead><tr>${columns.map(c=>"<th>"+c+"</th>").join("")}</tr></thead><tbody></tbody></table></div>
    <nav class="sessionPagination"><button>Anterior</button><button>Siguiente</button><button>CSV de esta página</button></nav>`;
  const form = root.querySelector("form")!;
  const status = root.querySelector<HTMLElement>("[role=status]")!;
  const tbody = root.querySelector("tbody")!;
  const [prev,next,csv] = Array.from(root.querySelectorAll<HTMLButtonElement>("nav button"));
  let page = 1, rows:Value[][] = [], filters = {participantCode:"",status:"finished"};
  async function load() {
    rows = [];
    tbody.replaceChildren();
    prev!.disabled = next!.disabled = csv!.disabled = form.querySelector("button")!.disabled = true;
    status.textContent = "Consultando registros…";
    try {
      const list = await api.listSessions({...filters,page,pageSize:5});
      for (const summary of list.items) {
        if (!root.isConnected) return;
        const [session,timeline] = await Promise.all([api.getSession(summary.sessionId),api.getTimeline(summary.sessionId)]);
        rows.push(...researchRows(session,timeline));
      }
      for (const row of rows) {
        const tr = tbody.insertRow();
        row.forEach((v,i)=>{
          const cell = tr.insertCell();
          if (i === 0) {
            const link = document.createElement("button");
            link.className = "tableAction";
            link.textContent = String(v);
            link.onclick = () => open(String(row[1]));
            cell.append(link);
          } else cell.textContent = typeof v === "number" ? v.toLocaleString("es-EC",{maximumFractionDigits:2}) : v ?? "—";
        });
      }
      status.textContent = list.pagination.total + " sesiones · Página " + page + " de " + Math.max(1,list.pagination.totalPages) +
        " · " + new Set(rows.map(row=>row[0])).size + " códigos en esta página";
      next!.disabled = page >= list.pagination.totalPages;
      prev!.disabled = page <= 1;
      csv!.disabled = !rows.length;
    } catch {
      rows = [];
      status.textContent = "No se pudo completar la consulta. Revise su acceso y vuelva a consultar.";
    } finally { form.querySelector("button")!.disabled = false; }
  }
  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form);
    filters = {participantCode:String(data.get("code")).trim(),status:String(data.get("status"))};
    page = 1;
    void load();
  };
  prev!.onclick = () => { page--; void load(); };
  next!.onclick = () => { page++; void load(); };
  csv!.onclick = () => {
    const quote = (v:Value) => '"' + String(v ?? "").replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""') + '"';
    const text = [columns,...rows].map(row=>row.map(quote).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF"+text],{type:"text/csv;charset=utf-8"}));
    link.download = "investigacion-pagina-"+page+".csv";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  void load();
  return root;
}
