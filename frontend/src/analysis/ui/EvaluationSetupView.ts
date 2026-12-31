import { createPrivacyFooter } from '../../specialist/PrivacyFooter';
import { ANALYSIS_CONFIG } from "../config/AnalysisConfig";
import { isUsableLandmark } from "../features/FeatureMath";
import type { HandDetection, HeadOrientation } from "../types/AnalysisTypes";
import type {
  PhysicalCameraManagerStatus,
  PhysicalCameraRole
} from "../cameras/CameraTypes";
import type {
  AnalysisDebugLandmarks,
  CameraQualityReport,
  FullBodyPreviewDiagnostics
} from "../tracking/BehaviorTrackingManager";
import {
  drawLandmarks,
  hasVisibleLandmarks
} from "./LandmarkOverlayRenderer";

import { CameraLab } from "./CameraLab";

export interface EvaluationSetupHandlers {
  laboratory?(open:boolean):Promise<void>;
  createSession(participantCode: string): Promise<void>;
  requestCameras(): Promise<void>;
  selectCamera(role: PhysicalCameraRole, deviceId: string | null): Promise<void>;
  testCameras(): Promise<void>;
  calibrate(): Promise<void>;
  continue(): Promise<void>;
}

export class EvaluationSetupView {
  private lab?: CameraLab;
  private labTick = 0;
  private lastShoulders: AnalysisDebugLandmarks["upperPose"] = null;
  private lastShoulderTime = 0;

  private previewPose(pose: AnalysisDebugLandmarks["upperPose"]) {
    const now = performance.now();
    const previous = this.lastShoulders;
    const gap = now - this.lastShoulderTime;
    if (!pose || ![11,12].every(i => isUsableLandmark(pose[i], ANALYSIS_CONFIG.mediaPipe.minimumVisibility))) {
      this.lastShoulders = null;
      return pose;
    }
    const display = pose.slice();
    if (previous && gap < 250) {
      const weight = 1 - Math.exp(-gap / 85);
      for (const i of [11,12]) {
        const before = previous[i]!, next = pose[i]!;
        if (Math.hypot(before.x-next.x,before.y-next.y) < 0.08)
          display[i] = {...next,x:before.x+(next.x-before.x)*weight,y:before.y+(next.y-before.y)*weight};
      }
    }
    this.lastShoulderTime = now;
    this.lastShoulders = display;
    return display;
  }

  private root: HTMLElement | null = null;
  private participantInput: HTMLInputElement | null = null;
  private createSessionButton: HTMLButtonElement | null = null;
  private permissionButton: HTMLButtonElement | null = null;
  private upperSelect: HTMLSelectElement | null = null;
  private fullSelect: HTMLSelectElement | null = null;
  private testButton: HTMLButtonElement | null = null;
  private calibrateButton: HTMLButtonElement | null = null;
  private continueButton: HTMLButtonElement | null = null;
  private upperPreview: HTMLElement | null = null;
  private fullPreview: HTMLElement | null = null;
  private upperVideo: HTMLVideoElement | null = null;
  private upperCapture: HTMLVideoElement | null = null;
  private fullCapture: HTMLVideoElement | null = null;
  private fullVideo: HTMLVideoElement | null = null;
  private upperLandmarkCanvas: HTMLCanvasElement | null = null;
  private fullLandmarkCanvas: HTMLCanvasElement | null = null;
  private upperStatus: HTMLElement | null = null;
  private fullStatus: HTMLElement | null = null;
  private backendStatus: HTMLElement | null = null;
  private message: HTMLElement | null = null;
  private calibrationProgress: HTMLProgressElement | null = null;
  private sessionCreated = false;
  private calibrated = false;
  private framingChecked = false;
  private fullCameraActive = false;
  private selectedFull: string | null = null;
  private busy = false;
  private canSelectUpper = false;
  private canSelectFull = false;
  private selectedUpper: string | null = null;
  private upperCameraActive = false;
  private readonly handlers: EvaluationSetupHandlers;
  private readonly debug: boolean;

  constructor(handlers: EvaluationSetupHandlers, debug = false) {
    this.handlers = handlers;
    this.debug = debug;
  }

  show(): void {
    this.remove();
    const root = document.createElement("main");

    root.id = "evaluationSetup";
    root.innerHTML = `
      <section class="setupShell" aria-labelledby="setupTitle">
        <header class="setupHeader">
          <div>
            <p class="setupEyebrow">NeuroExplora · Preparación de la sesión</p>
            <h1 id="setupTitle">Prepare la sesión en cuatro pasos</h1>
            <p class="setupIntro">Complete esta preparación con el niño. Después podrá elegir y explorar sus aventuras.</p>
          </div>
          <span class="backendBadge" id="analysisBackendStatus" role="status" aria-live="polite">Comprobando conexión…</span>
        </header>
        <ol class="setupSteps" aria-label="Progreso de configuración">
          <li data-step="1" aria-current="step"><span>1</span> Identificar sesión</li>
          <li data-step="2"><span>2</span> Ajustar cámaras</li>
          <li data-step="3"><span>3</span> Comprobar encuadre</li><li data-step="4"><span>4</span> Calibrar posición</li>
        </ol>

        <div class="setupParticipant">
          <label for="participantCode">Código del participante</label>
          <div class="setupInlineControl">
            <input id="participantCode" autocomplete="off" maxlength="40" placeholder="Ej. P001" aria-describedby="participantHint" />
            <button id="createAnalysisSession" type="button">1. Crear o retomar sesión</button>
          </div>
          <p class="setupHint" id="participantHint">Utiliza el código asignado al participante, sin nombres ni apellidos.</p>
        </div>

        <details class="setupHelp" id="cameraLab">
          <summary>Laboratorio de cámaras · sin crear una sesión</summary>
          <p>Use esta prueba con un adulto antes de introducir el código. No se guardan fotos ni mediciones. Seleccione CAM2 en la vista previa para comprobar el cuerpo.</p>
          <p>Empiece mirando al centro. Parpadee cinco veces, haga dos giros volviendo al centro y muestre las manos por separado y juntas. Compare los conteos con lo realizado. Reinicie y pruebe el encuadre habitual con teclado y ratón.</p>
          <button type="button" id="labToggle">Abrir cámaras de prueba</button>
          <button type="button" id="labReset" hidden>Reiniciar conteo</button>
          <div id="labStats"></div>
          <small>Visibilidad en lecturas nuevas. Verde ≥ 85 %, naranja 50–84 %, rojo &lt; 50 %, gris menos de 4 lecturas. Son referencias técnicas de encuadre. Una mano oculta no significa inmovilidad.</small>
        </details>
        <details open class="setupHelp" id="photoOptions">
          <summary>Antes de crear la sesión · Fotos opcionales de movimiento</summary>
          <p>Solo pruebas técnicas con adultos. No habilite con menores hasta contar con aprobación institucional, consentimiento específico del representante y asentimiento del niño. Sin fotos se obtienen los mismos indicadores.</p>
          <p>Hasta tres imágenes por intento completado durante rondas evaluadas. Solo en este navegador durante 24 h. Se guardan sin cifrar. Use un perfil privado del especialista en un equipo protegido. Puede eliminarlas desde Resultados.</p>
          <label><input type="checkbox" id="photoConsent"> Confirmo que es una prueba con adulto y tengo autorización expresa documentada para guardar imágenes.</label>

        </details>
        <p class="setupHint">CAM1 · La línea celeste une los hombros detectados. La blanca punteada marca la horizontal. Si el desnivel persiste, nivele la cámara y compruebe el encuadre con ambos brazos relajados.</p>
        <div class="setupToolbar">
          <button id="requestCameraPermission" type="button" disabled>2. Conectar cámara</button>
          <button id="testAnalysisCameras" type="button" class="secondaryButton" disabled>3. Comprobar encuadre</button>
          <button id="calibrateAnalysis" type="button" class="secondaryButton" disabled>4. Calibrar posición</button>
        </div>

        <div class="setupHelp"><details><summary>¿Qué hace cada paso?</summary><p><strong>Conectar cámara:</strong> autoriza el video y permite elegir el dispositivo. CAM2 es opcional.</p><p><strong>Comprobar encuadre:</strong> toma varias detecciones para verificar que el rostro y los hombros sean visibles. CAM2 mide la inclinación con los hombros y las caderas visibles. Si cambia de posición, vuelva a calibrar.</p><p><strong>Calibrar posición:</strong> con el niño mirando al centro, calcula una orientación frontal de referencia para medir giros relativos. No evalúa la atención ni diagnostica.</p><p>Mantenga esta pestaña visible. Si cambia CAM1 o la posición de la cámara, compruebe y calibre otra vez.</p></details></div><div class="cameraSetupGrid">
          <article class="cameraSetupPanel">
            <div class="cameraPanelHeading">
              <div>
                <span>CAM 1</span>
                <h2>Rostro y tren superior</h2>
              </div>
              <strong id="upperCameraStatus" data-tone="neutral">Sin configurar</strong>
            </div>
            <label for="upperCameraSelect">Camara de rostro y tren superior (laptop)</label>
            <select id="upperCameraSelect" disabled></select>
            <div class="cameraPreview" id="upperCameraPreview">
              <span>Conecta las cámaras para ver el encuadre</span>
            </div>
            <p class="cameraGuidance" id="upperCheck" role="status" hidden></p>
            <p class="cameraGuidance"><strong>Frente al participante</strong>Incluye el rostro, los hombros y la parte superior de los brazos. Mantén el rostro iluminado y los hombros visibles.</p>
          </article>

          <article class="cameraSetupPanel">
            <div class="cameraPanelHeading">
              <div>
                <span>CAM 2</span>
                <h2>Cuerpo y manos <small>Opcional</small></h2>
              </div>
              <strong id="fullCameraStatus" data-tone="neutral">Sin configurar</strong>
            </div>
            <label for="fullCameraSelect">Camara externa</label>
            <select id="fullCameraSelect" disabled></select>
            <div class="cameraPreview" id="fullCameraPreview">
              <span>Sin segunda cámara, puede continuar con CAM1</span>
            </div>
            <p class="cameraGuidance"><strong>Vista amplia del cuerpo</strong>Coloca la cámara a distancia para incluir manos, piernas y pies.</p>
          </article>
        </div>

        <div class="calibrationStrip">
          <div>
            <strong>Tu siguiente paso</strong>
            <span id="analysisSetupMessage" role="status">Crea una sesión para habilitar la conexión de cámaras.</span>
          </div>
          <progress id="calibrationProgress" max="100" value="0" aria-label="Progreso de calibración"></progress>
        </div>

        <footer class="setupFooter">
          <p><strong>Privacidad durante toda la sesión</strong><br />El video se procesa en este equipo. Las fotos opcionales de pruebas con adultos se cifran localmente.</p>
          <button id="continueToScenarios" type="button" disabled>Todo listo: pasar al niño →</button>
        </footer>
      </section>
    `;
    document.body.appendChild(root);
    this.root = root;
    const detection = document.createElement("p");
    detection.id = "visionDetectionStatus";
    detection.setAttribute("role", "status");
    root.querySelector(".cameraSetupGrid")?.after(detection);
    root.querySelector(".setupShell")?.append(createPrivacyFooter());
    this.captureElements();
    this.registerHandlers();
    const toggle=root.querySelector<HTMLButtonElement>("#labToggle")!;
    const reset=root.querySelector<HTMLButtonElement>("#labReset")!;
    const stats=root.querySelector<HTMLElement>("#labStats")!;
    reset.onclick=()=>{ if (this.lab) { this.lab=new CameraLab(); stats.replaceChildren(); } };
    toggle.onclick=()=>void this.runAction(async()=>{
      const open=!this.lab;
      await this.handlers.laboratory?.(open);
      this.lab=open ? new CameraLab() : undefined;
      reset.hidden=!open;
      toggle.textContent=open ? "Cerrar cámaras de prueba" : "Abrir cámaras de prueba";
      stats.replaceChildren();
      this.setMessage(open ? "Prueba local activa. Cierre las cámaras de prueba antes de crear la sesión." : "Prueba terminada. Ya puede crear la sesión.");
    });
  }

  attachVideo(role: PhysicalCameraRole, video: HTMLVideoElement): void {
    const preview = role === "upper-body" ? this.upperPreview : this.fullPreview;

    if (!preview) {
      return;
    }

    const landmarkCanvas = document.createElement("canvas");

    landmarkCanvas.className = "cameraLandmarkOverlay";
    landmarkCanvas.setAttribute("aria-hidden", "true");
    const capture = video;
    if (role === "upper-body") this.upperCapture = capture;
    else this.fullCapture = capture;
    video = document.createElement("video");
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = capture.srcObject;
    preview.replaceChildren(video, landmarkCanvas);
    video.className = "cameraPreviewVideo";
    video.removeAttribute("aria-hidden");

    if (role === "upper-body") {
      this.upperVideo = video;
      this.upperLandmarkCanvas = landmarkCanvas;
    } else {
      this.fullVideo = video;
      this.fullLandmarkCanvas = landmarkCanvas;
    }
  }

  updateLandmarks(landmarks: AnalysisDebugLandmarks): void {
    if (this.lab) {
      this.lab.observe(landmarks);
      if (performance.now()-this.labTick>350) {
        this.labTick=performance.now();
        const host=this.root?.querySelector<HTMLElement>("#labStats");
        if (host) this.lab.render(host,this.fullCameraActive);
      }
    }
    const status = this.root?.querySelector("#visionDetectionStatus");
    if (status) {
      const labels: [string, boolean][] = [
        ["Rostro", Boolean(landmarks.upperFace?.length)],
        ["Ojos", landmarks.eyesDetected === true],
        ["Caderas (CAM2)", [23,24].every(i => isUsableLandmark(landmarks.fullBodyPose?.[i], ANALYSIS_CONFIG.mediaPipe.minimumVisibility))],
        ["Hombros (CAM1)", [11,12].every(i => isUsableLandmark(landmarks.upperPose?.[i], ANALYSIS_CONFIG.mediaPipe.minimumVisibility))],
        ["Pose", landmarks.fullBodyDiagnostics.poseDetected && landmarks.fullBodyDiagnostics.visibleJointCount > 0],
        ["Mano izquierda", Boolean(landmarks.hands?.some(h => h.side === "left"))],
        ["Mano derecha", Boolean(landmarks.hands?.some(h => h.side === "right"))]
      ];
      status.textContent = labels.map(([label, ok]) => `${label}: ${ok ? "detectado" : "sin detección"}`).join(" · ")
        + (landmarks.handError ? ` · ${landmarks.handError}` : "");
    }
    drawPreviewLandmarks(
      this.upperLandmarkCanvas,
      this.upperVideo,
      this.previewPose(landmarks.upperPose),
      landmarks.upperFace, null, [], landmarks.headOrientation ?? null, this.debug, true
    );
    drawPreviewLandmarks(
      this.fullLandmarkCanvas,
      this.fullVideo,
      landmarks.fullBodyPose,
      null,
      this.debug ? landmarks.fullBodyDiagnostics : null, landmarks.hands ?? [], null, this.debug
    );
  }

  photosAllowed(): boolean {
    const allowed = !!this.root?.querySelector<HTMLInputElement>("#photoConsent")?.checked;
    if (allowed && !globalThis.indexedDB) throw new Error("El navegador no permite guardar imágenes locales.");
    return allowed;
  }

  setSessionCreated(participantCode: string, completed?: number): void {
    const options = this.root?.querySelector("#photoOptions");
    if (options) {
      const note = document.createElement("p");
      note.className = "setupHelp";
      note.textContent = this.root?.querySelector<HTMLInputElement>("#photoConsent")?.checked
        ? "Fotos activadas para esta sesión · Verifique las capturas en Resultados al terminar."
        : "Fotos desactivadas · Solo se guardarán indicadores y resultados.";
      options.replaceWith(note);
    }
    this.root?.querySelector("#cameraLab")?.remove();
    this.sessionCreated = true;
    this.updateSteps(2);

    if (this.participantInput) {
      this.participantInput.value = participantCode;
      this.participantInput.disabled = true;
    }
    if (this.createSessionButton) {
      this.createSessionButton.disabled = true;
      this.createSessionButton.textContent = completed == null ? "Sesión creada" : "Sesión recuperada";
    }
    if (this.permissionButton) {
      this.permissionButton.disabled = false;
    }
    this.setMessage(completed == null ? "Solicita acceso para detectar las cámaras conectadas." : `Sesión recuperada · ${completed} de 3 actividades guardadas. Repite la calibración. La actividad incompleta se inicia desde el principio.`);
  }

  updateCameraStatus(status: PhysicalCameraManagerStatus): void {
    if (this.upperVideo && this.upperCapture && this.upperVideo.srcObject !== this.upperCapture.srcObject) {
      this.upperVideo.srcObject = this.upperCapture.srcObject;
    }
    if (this.fullVideo && this.fullCapture && this.fullVideo.srcObject !== this.fullCapture.srcObject) {
      this.fullVideo.srcObject = this.fullCapture.srcObject;
    }
    const changed = this.selectedUpper !== status.upperBody.selectedDeviceId;
    const fullChanged = this.selectedFull !== status.fullBody.selectedDeviceId;
    if ((changed || fullChanged) && this.lab) this.lab=new CameraLab();
    if (changed || fullChanged || (this.upperCameraActive && !status.upperBody.streamActive) ||
      (this.fullCameraActive && !status.fullBody.streamActive)) this.invalidateCalibration();
    this.selectedUpper = status.upperBody.selectedDeviceId;
    this.selectedFull = status.fullBody.selectedDeviceId;
    this.upperCameraActive = status.upperBody.streamActive;
    this.fullCameraActive = status.fullBody.streamActive;
    if (this.sessionCreated) this.updateSteps(this.calibrated ? 5 : this.framingChecked ? 4 : this.upperCameraActive ? 3 : 2);
    this.populateSelect(this.upperSelect, status.devices, status.upperBody.selectedDeviceId, false);
    this.populateSelect(this.fullSelect, status.devices, status.fullBody.selectedDeviceId, true);

    if (this.upperSelect) {
      this.canSelectUpper = status.permissionGranted && status.devices.length > 0;
      this.upperSelect.disabled = this.busy || (!this.sessionCreated && !this.lab) || !this.canSelectUpper;
    }
    if (this.fullSelect) {
      this.canSelectFull = status.permissionGranted && status.devices.length >= 2;
      this.fullSelect.disabled = this.busy || (!this.sessionCreated && !this.lab) || !this.canSelectFull;
    }

    if (!this.framingChecked || changed || fullChanged) {
      this.renderSlotStatus(this.upperStatus, status.upperBody.state, status.upperBody.error);
      this.renderSlotStatus(this.fullStatus, status.fullBody.state, status.fullBody.error);
    }

    if (this.testButton) {
      this.testButton.disabled = !this.sessionCreated || this.busy || !status.upperBody.streamActive;
    }
    if (this.calibrateButton) {
      this.calibrateButton.disabled = this.busy || !status.upperBody.streamActive || !this.framingChecked;
    }
  }

  showQualityReport(report: CameraQualityReport): void {
    this.framingChecked = report.upperBody.adequate && (!this.selectedFull || (this.fullCameraActive && report.fullBody.adequate));
    this.calibrated = false;
    if (this.continueButton) this.continueButton.disabled = true;
    this.updateSteps(this.framingChecked ? 4 : 3);
    this.renderQuality(this.upperStatus, report.upperBody.adequate, report.upperBody.message);
    const upperCheck = this.root?.querySelector<HTMLElement>("#upperCheck");
    if (upperCheck) {
      upperCheck.hidden = !report.upperBody.adequate;
      upperCheck.textContent = report.upperBody.message;

    }
    if (this.fullCameraActive) {
      const partial = report.fullBody.adequate && (!report.hands?.visible || report.hands.visible * 2 < report.hands.frames);
      this.renderQuality(this.fullStatus, report.fullBody.adequate, report.fullBody.message, partial);
      if (this.fullStatus) this.fullStatus.textContent += partial ? " · manos poco visibles" : "";
    }
    else if (this.fullStatus) { this.fullStatus.textContent = 'No utilizada · opcional'; this.fullStatus.dataset.tone = 'neutral'; }
    this.setMessage(
      this.framingChecked
        ? "Encuadre comprobado. Realiza la calibracion frontal."
        : !report.upperBody.adequate ? report.upperBody.message : report.fullBody.message + " Repita la comprobación o seleccione continuar sin CAM2."
    );
  }

  setCalibrationProgress(progress: number): void {
    if (this.calibrationProgress) {
      this.calibrationProgress.value = Math.round(Math.min(1, progress) * 100);
    }
    this.setMessage(
      progress < 1 ? "Mira al centro de la pantalla." : "Calibracion completada."
    );
  }

  setDetectorsLoading(loading: boolean): void {
    if (loading) {
      this.setMessage("Cargando detectores uno a uno… La primera carga puede tardar. Mantenga esta pestaña abierta.");
      this.calibrationProgress?.removeAttribute("value");
      this.calibrationProgress?.setAttribute("aria-label", "Cargando detectores");
    } else {
      if (this.calibrationProgress) this.calibrationProgress.value = 0;
      this.calibrationProgress?.setAttribute("aria-label", "Progreso de calibración");
      this.setMessage("Detectores listos. Mantenga el rostro y los hombros visibles.");
    }
  }

  setCalibrated(): void {
    this.calibrated = true;
    this.updateSteps(5);
    this.setMessage("Preparación completada. Ahora el niño puede elegir su aventura.");

    if (this.calibrateButton) {
      this.calibrateButton.textContent = "Calibrado";
    }
    if (this.continueButton) {
      this.continueButton.disabled = false;
    }
  }

  setBackendConnected(connected: boolean): void {
    if (!this.backendStatus) {
      return;
    }

    this.backendStatus.textContent = connected ? "Guardado disponible · conexión verificada" : "Sin conexión · no cierre esta página";
    this.backendStatus.dataset.tone = connected ? "success" : "warning";
    this.backendStatus.title = "Comprobación automática cada 5 segundos; también al volver a esta ventana.";
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    const toggle=this.root?.querySelector<HTMLButtonElement>("#labToggle");
    if (toggle) toggle.disabled=busy;
    if (this.upperSelect) this.upperSelect.disabled = busy || (!this.sessionCreated && !this.lab) || !this.canSelectUpper;
    if (this.fullSelect) this.fullSelect.disabled = busy || (!this.sessionCreated && !this.lab) || !this.canSelectFull;
    [
      this.createSessionButton,
      this.permissionButton,
      this.testButton,
      this.calibrateButton,
      this.continueButton
    ].forEach((button) => {
      if (button) {
        button.disabled = busy || this.getDefaultDisabledState(button);
      }
    });
  }

  showError(message: string): void {
    this.setMessage(message, true);
  }

  remove(): void {
    if (this.upperVideo) this.upperVideo.srcObject = null;
    if (this.fullVideo) this.fullVideo.srcObject = null;
    this.fullCapture = null;
    this.upperCapture = null;
    this.lab=undefined;
    this.root?.remove();
    this.root = null;
    this.upperVideo = null;
    this.fullVideo = null;
    this.upperLandmarkCanvas = null;
    this.fullLandmarkCanvas = null;
  }

  private invalidateCalibration(): void {
    const upperCheck = this.root?.querySelector<HTMLElement>("#upperCheck");
    if (upperCheck) upperCheck.hidden = true;
    this.calibrated = false;
    this.framingChecked = false;
    if (this.continueButton) this.continueButton.disabled = true;
    if (this.calibrateButton) this.calibrateButton.textContent = '4. Calibrar posición';
    if (this.calibrationProgress) this.calibrationProgress.value = 0;
  }

  private updateSteps(current: number): void {
    this.root?.querySelectorAll<HTMLElement>("[data-step]").forEach(step => {
      const number = Number(step.dataset.step);
      step.dataset.complete = String(number < current);
      if (number === current) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
    });
  }

  private captureElements(): void {
    this.participantInput = this.root?.querySelector("#participantCode") ?? null;
    this.createSessionButton = this.root?.querySelector("#createAnalysisSession") ?? null;
    this.permissionButton = this.root?.querySelector("#requestCameraPermission") ?? null;
    this.upperSelect = this.root?.querySelector("#upperCameraSelect") ?? null;
    this.fullSelect = this.root?.querySelector("#fullCameraSelect") ?? null;
    this.testButton = this.root?.querySelector("#testAnalysisCameras") ?? null;
    this.calibrateButton = this.root?.querySelector("#calibrateAnalysis") ?? null;
    this.continueButton = this.root?.querySelector("#continueToScenarios") ?? null;
    this.upperPreview = this.root?.querySelector("#upperCameraPreview") ?? null;
    this.fullPreview = this.root?.querySelector("#fullCameraPreview") ?? null;
    this.upperStatus = this.root?.querySelector("#upperCameraStatus") ?? null;
    this.fullStatus = this.root?.querySelector("#fullCameraStatus") ?? null;
    this.backendStatus = this.root?.querySelector("#analysisBackendStatus") ?? null;
    this.message = this.root?.querySelector("#analysisSetupMessage") ?? null;
    this.calibrationProgress = this.root?.querySelector("#calibrationProgress") ?? null;
  }

  private registerHandlers(): void {
    this.createSessionButton?.addEventListener("click", () => {
      const participantCode = this.participantInput?.value.trim() ?? "";

      if (!/^[A-Za-z0-9_-]{2,40}$/.test(participantCode)) {
        this.showError("Ingresa un codigo pseudonimizado valido.");
        return;
      }

      void this.runAction(() => this.handlers.createSession(participantCode));
    });
    this.permissionButton?.addEventListener("click", () => {
      void this.runAction(async () => {
        await this.handlers.requestCameras();
        if (this.upperCameraActive) this.setMessage('Cámara conectada. Acomode rostro y hombros y pulse «3. Comprobar encuadre».');
      });
    });
    this.upperSelect?.addEventListener("change", () => {
      void this.runAction(() =>
        this.handlers.selectCamera("upper-body", this.upperSelect?.value || null)
      );
    });
    this.fullSelect?.addEventListener("change", () => {
      void this.runAction(() =>
        this.handlers.selectCamera("full-body", this.fullSelect?.value || null)
      );
    });
    this.testButton?.addEventListener("click", () => {
      void this.runAction(() => this.handlers.testCameras());
    });
    this.calibrateButton?.addEventListener("click", () => {
      this.calibrated = false;
      void this.runAction(() => this.handlers.calibrate());
    });
    this.continueButton?.addEventListener("click", () => {
      void this.runAction(() => this.handlers.continue());
    });
  }

  private async runAction(action: () => Promise<void>): Promise<void> {
    this.setBusy(true);

    try {
      await action();
    } catch (error) {
      this.showError(error instanceof Error ? error.message : "No se pudo completar la accion.");
    } finally {
      this.setBusy(false);
    }
  }

  private populateSelect(
    select: HTMLSelectElement | null,
    devices: PhysicalCameraManagerStatus["devices"],
    selectedId: string | null,
    allowEmpty: boolean
  ): void {
    if (!select) {
      return;
    }

    const previousOptions = [...select.options].map((option) => option.value).join("|");
    const nextOptions = [allowEmpty ? "" : null, ...devices.map((device) => device.deviceId)]
      .filter((value): value is string => value !== null)
      .join("|");

    if (previousOptions !== nextOptions) {
      select.replaceChildren();
      if (allowEmpty) {
        const empty = document.createElement("option");

        empty.value = "";
        empty.textContent = "No disponible";
        select.appendChild(empty);
      }
      devices.forEach((device) => {
        const option = document.createElement("option");

        option.value = device.deviceId;
        option.textContent = device.label;
        select.appendChild(option);
      });
    }

    select.value = selectedId ?? "";
  }

  private renderSlotStatus(
    element: HTMLElement | null,
    state: string,
    error: string | null
  ): void {
    if (!element) {
      return;
    }

    const labels: Record<string, string> = {
      idle: "Sin configurar",
      selected: "Seleccionada",
      starting: "Conectando",
      streaming: "Activa",
      unavailable: "No disponible",
      error: "Error"
    };

    element.textContent = error ?? labels[state] ?? state;
    element.title = error ?? "";
    element.dataset.tone =
      state === "error" || state === "unavailable" ? "danger" : "neutral";
  }

  private renderQuality(
    element: HTMLElement | null,
    adequate: boolean,
    message: string,
    partial = false
  ): void {
    if (!element) {
      return;
    }

    element.textContent = partial ? "Parcial" : adequate ? "Posición adecuada" : "Requiere ajuste";
    element.title = message;
    element.dataset.tone = partial ? "warning" : adequate ? "success" : "danger";
  }

  private setMessage(message: string, error = false): void {
    if (!this.message) {
      return;
    }

    this.message.textContent = message;
    this.message.dataset.tone = error ? "danger" : "neutral";
  }

  private getDefaultDisabledState(button: HTMLButtonElement): boolean {
    if (button === this.createSessionButton) {
      return this.sessionCreated || !!this.lab;
    }

    if (button === this.permissionButton) {
      return !this.sessionCreated;
    }

    if (button === this.continueButton) {
      return !this.calibrated || !this.framingChecked || !this.upperCameraActive || Boolean(this.selectedFull && !this.fullCameraActive);
    }

    if (button === this.calibrateButton) return !this.upperCameraActive || !this.framingChecked;
    if (button === this.testButton) {
      return !this.sessionCreated || !this.upperCameraActive;
    }

    return false;
  }
}

function drawPreviewLandmarks(
  canvas: HTMLCanvasElement | null,
  video: HTMLVideoElement | null,
  pose: AnalysisDebugLandmarks["upperPose"],
  face: AnalysisDebugLandmarks["upperFace"],
  diagnostics: FullBodyPreviewDiagnostics | null = null,
  hands: HandDetection[] = [],
  head: HeadOrientation | null = null,
  debug = false,
  upperBodyOnly = false
): void {
  if (!canvas || !video) {
    return;
  }

  const displayWidth = canvas.clientWidth;
  const displayHeight = canvas.clientHeight;

  if (displayWidth <= 0 || displayHeight <= 0) {
    return;
  }

  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const targetWidth = Math.max(1, Math.round(displayWidth * pixelRatio));
  const targetHeight = Math.max(1, Math.round(displayHeight * pixelRatio));

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }

  const context = canvas.getContext("2d");

  if (!context) {
    return;
  }

  context.clearRect(0, 0, canvas.width, canvas.height);

  const detectionVisible = hasVisibleLandmarks(pose, face) || hands.length > 0;

  if (!detectionVisible) {
    context.fillStyle = "rgba(7, 19, 29, 0.72)";
    context.font = `${12 * pixelRatio}px Arial, sans-serif`;
    context.textAlign = "center";
    context.fillText(
      "Buscando deteccion...",
      canvas.width / 2,
      canvas.height / 2
    );
  }

  const sourceWidth = video.videoWidth || 4;
  const sourceHeight = video.videoHeight || 3;
  const sourceAspect = sourceWidth / sourceHeight;
  const canvasAspect = canvas.width / canvas.height;
  let viewportWidth = canvas.width;
  let viewportHeight = canvas.height;
  let viewportX = 0;
  let viewportY = 0;

  if (canvasAspect > sourceAspect) {
    viewportWidth = canvas.height * sourceAspect;
    viewportX = (canvas.width - viewportWidth) / 2;
  } else {
    viewportHeight = canvas.width / sourceAspect;
    viewportY = (canvas.height - viewportHeight) / 2;
  }

  if (detectionVisible) {
    drawLandmarks(
      context,
      pose,
      face,
      {
        x: viewportX,
        y: viewportY,
        width: viewportWidth,
        height: viewportHeight,
        mirrorX: true,
        upperBodyOnly
      },
      pixelRatio, hands, head, debug
    );
  }

  if (diagnostics) {
    drawFullBodyDiagnostics(context, diagnostics, pixelRatio);
  }
}

function drawFullBodyDiagnostics(
  context: CanvasRenderingContext2D,
  diagnostics: FullBodyPreviewDiagnostics,
  pixelRatio: number
): void {
  const lines = [
    `Pose: ${diagnostics.poseDetected ? "detected" : "not detected"}`,
    `FPS: ${diagnostics.detectCallsPerSecond.toFixed(1)}`,
    `Visible joints: ${diagnostics.visibleJointCount}/${diagnostics.landmarkCount || 33}`,
    `Quality: ${diagnostics.quality}`
  ];
  const fontSize = 11 * pixelRatio;
  const lineHeight = 15 * pixelRatio;
  const padding = 7 * pixelRatio;
  const width = 150 * pixelRatio;
  const height = padding * 2 + lineHeight * lines.length;

  context.save();
  context.fillStyle = "rgba(5, 15, 24, 0.82)";
  context.fillRect(padding, padding, width, height);
  context.font = `${fontSize}px Arial, sans-serif`;
  context.textAlign = "left";
  context.textBaseline = "top";
  context.fillStyle = diagnostics.poseDetected ? "#9ce7b4" : "#ffd08a";
  lines.forEach((line, index) => {
    context.fillText(
      line,
      padding * 2,
      padding * 2 + index * lineHeight
    );
  });
  context.restore();
}
