import { SpecialistAccess } from "./SpecialistAccess";
import "./application-login.css";

/** Shows no application controls until the server confirms the specialist session. */
export function showApplicationLogin(
  onAuthorized: () => void | Promise<void>,
): void {
  document.getElementById("applicationLogin")?.remove();
  const root = document.createElement("main");
  root.id = "applicationLogin";
  root.className = "applicationLogin";
  root.innerHTML = `
    <section class="applicationLoginCard" aria-labelledby="loginTitle">
      <div class="applicationLoginForm">
        <img class="applicationLoginLogo" src="/neuroexplora-logo-v2.png" alt="NeuroExplora">
        <p class="applicationLoginEyebrow">ACCESO DEL ESPECIALISTA</p>
        <h1 id="loginTitle">Bienvenido de nuevo</h1>
        <p class="applicationLoginIntro">Ingresa para preparar evaluaciones y consultar los resultados.</p>
        <form id="applicationLoginForm">
          <label for="loginUsername">Usuario</label>
          <input id="loginUsername" name="username" type="text" autocomplete="username" maxlength="80" required placeholder="Tu usuario" autocapitalize="none" spellcheck="false">
          <label for="loginPassword">Contraseña</label>
          <div class="applicationLoginPassword">
            <input id="loginPassword" name="password" type="password" autocomplete="current-password" maxlength="256" required placeholder="Tu contraseña">
            <button class="applicationLoginReveal" type="button" aria-label="Mostrar contraseña" aria-pressed="false">Mostrar</button>
          </div>
          <p class="applicationLoginStatus" role="alert" aria-live="polite"></p>
          <button class="applicationLoginSubmit" type="submit" disabled>Comprobando acceso…</button>
        </form>
        <p class="applicationLoginFooter">Un espacio para observar, comprender y acompañar.</p>
      </div>
      <aside class="applicationLoginAside" aria-label="Entornos de evaluación">
        <span class="applicationLoginPill">NEUROEXPLORA</span>
        <img src="/cognitive-assessment-hero.png" alt="Ilustración de conexiones y actividad cognitiva">
        <h2>Cada experiencia cuenta</h2>
        <p>Tres entornos inmersivos para acompañar la evaluación cognitiva.</p>
        <div class="applicationLoginWorlds"><span>Aula</span><span>Estación espacial</span><span>Museo</span></div>
      </aside>
    </section>`;
  document.body.append(root);
  const form = root.querySelector<HTMLFormElement>("form")!;
  const username = form.elements.namedItem("username") as HTMLInputElement;
  const password = form.elements.namedItem("password") as HTMLInputElement;
  const submit = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const status = form.querySelector<HTMLElement>("[role=alert]")!;
  const reveal = form.querySelector<HTMLButtonElement>(
    ".applicationLoginReveal",
  )!;
  let busy = true;
  let completed = false;
  const setBusy = (value: boolean) => {
    busy = value;
    submit.disabled = value;
    submit.textContent = value ? "Comprobando acceso…" : "Entrar";
    form.setAttribute("aria-busy", String(value));
  };
  const complete = async () => {
    if (completed || !root.isConnected) return;
    completed = true;
    password.value = "";
    await onAuthorized();
    root.remove();
  };
  reveal.addEventListener("click", () => {
    const visible = password.type === "password";
    password.type = visible ? "text" : "password";
    reveal.textContent = visible ? "Ocultar" : "Mostrar";
    reveal.setAttribute(
      "aria-label",
      visible ? "Ocultar contraseña" : "Mostrar contraseña",
    );
    reveal.setAttribute("aria-pressed", String(visible));
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || completed) return;
    setBusy(true);
    status.textContent = "";
    void SpecialistAccess.request("login", {
      username: username.value.trim(),
      password: password.value,
    })
      .then(async (result) => {
        if (!result.authorized)
          throw new Error("No se pudo verificar el acceso.");
        await complete();
      })
      .catch((error) => {
        if (!root.isConnected) return;
        completed = false;
        status.textContent =
          error instanceof Error &&
          !["TypeError", "AbortError"].includes(error.name)
            ? error.message
            : "No se pudo conectar al servidor. Inténtalo nuevamente.";
        password.value = "";
        password.focus();
      })
      .finally(() => {
        if (root.isConnected) setBusy(false);
      });
  });
  void SpecialistAccess.request("session")
    .then(async (result) => {
      if (result.authorized) await complete();
    })
    .catch(() => {
      if (root.isConnected)
        status.textContent =
          "No se pudo conectar al servidor. Inténtalo nuevamente.";
    })
    .finally(() => {
      if (root.isConnected) {
        setBusy(false);
        username.focus();
      }
    });
}
