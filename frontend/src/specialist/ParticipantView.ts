import { SpecialistDataApi, type SessionListItem } from "./SpecialistDataApi";

export function participantView(open: (id: string) => void) {
  const root = document.createElement("section");
  root.className = "specialistContent participantDirectory";
  root.innerHTML = `<label>Buscar por código <input type="search" placeholder="Ej. P001"></label>
    <p role="status">Consultando sesiones…</p><div></div>`;
  const input = root.querySelector("input")!;
  const status = root.querySelector("p")!;
  const list = root.querySelector("div")!;
  const groups = new Map<string, SessionListItem[]>();
  function render() {
    list.replaceChildren();
    for (const [code, sessions] of groups) {
      if (!code.toLowerCase().includes(input.value.trim().toLowerCase())) continue;
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      const finished = sessions.filter(s => s.status === "finished").length;
      summary.textContent = code + " · " + finished + " de " + sessions.length + " finalizadas";
      details.append(summary);
      for (const session of sessions) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = new Date(session.startedAt).toLocaleString("es-EC") +
          (session.status === "finished" ? " · Ver informe" : " · Ver avance");
        button.onclick = () => open(session.sessionId);
        details.append(button);
      }
      list.append(details);
    }
    status.textContent = list.childElementCount + " participantes con sesiones registradas";
  }
  async function load() {
    input.disabled = true;
    const api = new SpecialistDataApi();
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const result = await api.listSessions({ page, pageSize: 100 });
      if (!root.isConnected) return;
      pages = result.pagination.totalPages;
      for (const item of result.items) {
        const sessions = groups.get(item.participantCode) ?? [];
        sessions.push(item);
        groups.set(item.participantCode, sessions);
      }
    }
    input.disabled = false;
    input.oninput = render;
    render();
  }
  void load().catch(() => { status.textContent = "No se pudieron consultar los participantes. Vuelva a abrir la sección."; });
  return root;
}
