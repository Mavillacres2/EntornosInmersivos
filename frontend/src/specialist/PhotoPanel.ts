import { SpecialistAccess } from "./SpecialistAccess";
import type { TimelineResponse } from "./SpecialistDataApi";
import { readPhotos, storedPhotos } from "../analysis/PhotoEvidence";

export async function attachPhotos(chart: HTMLElement, session: string, attempts: {attemptId?:string;scenarioId:string}[], peaks?:TimelineResponse["peaks"]) {
  const count = document.createElement("p");
  count.className = "indicatorScope";
  chart.append(count);
  const rows = await storedPhotos(session).catch(()=>null);
  if (!rows) {
    count.textContent = "No se pudo consultar el almacenamiento local de fotos.";
    return;
  }
  if (!rows.length) {
    count.textContent = "Sin fotos locales disponibles en este navegador. Compruebe la activación al crear la sesión, el perfil, la dirección del sitio y la vigencia de 24 horas.";
    return;
  }
  const names:Record<string,string> = {"classroom":"Aula","space-station":"Estación","interactive-museum":"Museo"};
  const legacy = rows.some(row=>!row.local);
  count.textContent = "Fotos locales · " + attempts.map(a =>
    (names[a.scenarioId] ?? a.scenarioId) + " " + rows.filter(row=>row.id.split("/")[1]===a.attemptId).length
  ).join(" · ");
  const panel = document.createElement("details");
  panel.className = "privatePhotos";
  panel.innerHTML = `<summary>Imágenes locales de movimiento · privadas</summary>
    <p>Las nuevas capturas distinguen el instante de medición del registro en la gráfica. Las fotos anteriores pueden diferir del máximo numérico. El movimiento por sí solo no demuestra desatención. La foto indica el instante medido. La línea señala el tiempo registrado, aunque la gráfica reducida omita esa muestra.</p>
    <input type="password" aria-label="Frase de imágenes" autocomplete="off" placeholder="Frase de esta sesión">
    <button type="button">Ver durante un minuto</button>
    <button type="button">Eliminar imágenes locales</button>
    <output aria-live="polite"></output><div></div>`;
  chart.append(panel);
  const input = panel.querySelector("input")!;
  input.hidden = !legacy;
  input.placeholder = "Frase de fotos anteriores";
  if (legacy && rows.some(row=>row.local)) input.title="Déjela vacía para ver solo las fotos nuevas";
  const gallery = panel.querySelector("div")!;
  const status = panel.querySelector("output")!;
  const buttons = panel.querySelectorAll("button");
  const urls:string[] = [];
  let timer = 0, generation = 0;
  const observer = new MutationObserver(() => { if (!panel.isConnected) clear(); });
  function clear() {
    generation++;
    observer.disconnect();
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange",clear);
    window.removeEventListener("pagehide",clear);
    gallery.replaceChildren();
    urls.splice(0).forEach(url=>URL.revokeObjectURL(url));
    input.value = "";
    status.textContent = "";
  }
  panel.ontoggle = () => { if (!panel.open) clear(); };
  buttons[1]!.onclick = async () => {
    if (!await SpecialistAccess.request("session").then(r=>r.authorized).catch(()=>false)) {
      status.textContent="Vuelva a iniciar sesión como especialista."; return;
    }
    if (!confirm("¿Eliminar todas las imágenes de esta sesión en este navegador?")) return;
    clear();
    try { await storedPhotos(session,true); panel.remove(); count.textContent = "Fotos locales eliminadas."; }
    catch { status.textContent = "No se pudo eliminar. Revise el almacenamiento del navegador."; }
  };
  buttons[0]!.onclick = async () => {
    const password = input.value.trim();
    clear();
    const current = generation;
    document.addEventListener("visibilitychange",clear);
    window.addEventListener("pagehide",clear);
    observer.observe(document.body,{subtree:true,childList:true});
    timer = window.setTimeout(clear,60000);
    try {
      if (!(await SpecialistAccess.request("session")).authorized) {
        status.textContent="Vuelva a iniciar sesión como especialista."; return;
      }
      if (current!==generation || !panel.open || !panel.isConnected) return;
      if (!password && rows.every(row=>!row.local)) {
        status.textContent="Estas fotos anteriores requieren su frase original."; return;
      }
      const photos = await readPhotos(session,password);
      if (current!==generation || !panel.isConnected || !panel.open) return;
      if (!photos.length) { status.textContent = "Las imágenes ya no están disponibles."; return; }
      window.clearTimeout(timer);
      timer = window.setTimeout(clear,Math.max(0,Math.min(60000,...photos.map(p=>p.expires-Date.now()))));
      for (const p of photos) {
        const attempt = attempts.find(a=>a.attemptId===p.attempt);
        if (!attempt) continue;
        const button = document.createElement("button");
        button.type = "button";
        const image = document.createElement("img");
        image.alt = "Fotograma local de la actividad";
        image.src = URL.createObjectURL(p.image);
        urls.push(image.src);
        const name = {head:"Cabeza",trunk:"Tronco",motor:"Movimiento corporal"}[p.signal];
        const origin = p.sourceTime == null ? "Captura anterior" : "Origen "+p.sourceTime.toFixed(1)+" ms";
        const peak = peaks?.find(row=>row.attempt===p.attempt && row.signal===p.signal);
        const match = !peak ? "Sin referencia" : peak.value===p.value && peak.times.includes(p.time)
          ? "Coincide con el máximo y su registro" : "Revisar discrepancia con el máximo o su registro";
        button.append(image, match+" · ", (names[attempt.scenarioId] ?? attempt.scenarioId)+" · "+name+" · " +origin+" · Registro "+p.time.toFixed(1)+" ms · "+p.value.toFixed(3)+" · Ver en gráfica");
        button.onclick = () => chart.querySelector(".traceFilters")?.dispatchEvent(new CustomEvent("photo-time",
          {detail:{scenario:attempt.scenarioId,attempt:p.attempt,time:p.time,signal:p.signal,block:p.block}}));
        gallery.append(button);
      }
    } catch { if (current===generation) status.textContent = "Compruebe el acceso del especialista, la vigencia y, para fotos antiguas, la frase original."; }
  };
}
