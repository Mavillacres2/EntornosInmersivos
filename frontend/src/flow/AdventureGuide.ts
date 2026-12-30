if (typeof window !== "undefined") window.speechSynthesis?.getVoices();

function say(text: string) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const line = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices().filter(v => v.lang.startsWith("es"));
  const voice = voices.find(v => v.localService && /natural|neural|premium/i.test(v.name))
    ?? voices.find(v => /Ra[uú]l/i.test(v.name)) ?? voices[0];
  if (voice) line.voice = voice;
  line.lang = voice?.lang ?? "es-MX";
  line.rate = 1;
  line.pitch = 1.04;
  speechSynthesis.speak(line);
}

const luma = `<svg class="lumaMini" aria-hidden="true" viewBox="0 0 128 114">
  <path d="M55 26V12" stroke="#154662" stroke-width="5"/><circle cx="55" cy="9" r="7" fill="#ffbf40"/>
  <rect x="28" y="69" width="56" height="41" rx="20" fill="#0f9186" stroke="white" stroke-width="4"/>
  <path d="M54 98L44 88Q44 78 54 84Q64 78 64 88Z" fill="#ffda71"/>
  <rect x="5" y="20" width="100" height="56" rx="25" fill="white" stroke="#50cbbb" stroke-width="4"/>
  <rect x="15" y="29" width="80" height="38" rx="18" fill="#11354d"/>
  <path d="M32 46q5-12 10 0m26 0q5-12 10 0M48 53q7 8 14 0" stroke="#92fbed" fill="none" stroke-width="4" stroke-linecap="round"/>
  <g class="lumaArm" fill="white" stroke="#0d7977" stroke-width="3"><rect x="76" y="79" width="35" height="14" rx="7"/><path d="M101 80h9v-8q0-7 6-5v17l9 4q1 12-15 12h-9Z"/></g>
</svg>`;

export function pointToNext(menu: HTMLElement, speak: boolean) {
  const button = menu.querySelector<HTMLButtonElement>(".scenarioCardAction:not(:disabled)");
  if (!button) return;
  const text = "¡Lo lograste! Para seguir, toca el botón que dice " + button.querySelector("span")?.textContent + ".";
  const note = menu.querySelector(".flowMessage");
  if (note) note.textContent = "Luma · " + text;
  const pointer = document.createElement("span");
  pointer.className = "nextLuma";
  pointer.innerHTML = luma;
  button.append(pointer);
  button.classList.add("nextAdventure");
  if (speak) {
    button.scrollIntoView({block:"nearest",behavior:"smooth"});
    say(text);
  }
}

export function explainMovement(ready: () => void) {
  const dialog = document.createElement("dialog");
  dialog.className = "moveLesson";
  const text = "¡Vamos a explorar! Usa las flechas para caminar. Arriba para avanzar, abajo para volver y las otras dos para ir a los lados. Mueve el ratón para mirar alrededor. ¿Listo? Haz clic en el botón Vamos para empezar.";
  dialog.innerHTML = `${luma}<h2>¡Vamos a explorar!</h2>
    <div class="keyLesson"><b>↑</b> Avanza <b>↓</b> Retrocede <b>← →</b> A los lados</div>
    <p>Mueve el ratón para mirar alrededor.</p>
    <p>Haz clic en <strong>¡Vamos!</strong> para explorar. Después, acércate a la marca.</p>
    <button type="button">Escuchar otra vez</button> <button type="button" autofocus>¡Vamos!</button>`;
  const [repeat, go] = dialog.querySelectorAll("button");
  repeat!.onclick = () => say(text);
  go!.onclick = () => {
    dialog.close();
    const canvas = document.querySelector<HTMLCanvasElement>("#renderCanvas");
    if (canvas && !document.pointerLockElement) {
      try { canvas.requestPointerLock?.()?.catch(() => {}); } catch { canvas.focus(); }
    }
  };
  dialog.onclose = () => {
    window.speechSynthesis?.cancel();
    dialog.remove();
    ready();
  };
  document.body.append(dialog);
  dialog.showModal();
  say(text);
  return () => {
    dialog.onclose = null;
    dialog.remove();
    window.speechSynthesis?.cancel();
  };
}
