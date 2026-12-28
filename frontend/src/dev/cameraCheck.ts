import { CameraManager } from '../analysis/cameras/CameraManager';
import { ANALYSIS_CONFIG } from '../analysis/config/AnalysisConfig';
import { MediaPipeManager } from '../analysis/mediapipe/MediaPipeManager';
import { ActivityContextAdapter } from '../analysis/synchronization/ActivityContextAdapter';
import type { DataSyncManager } from '../analysis/synchronization/DataSyncManager';
import { BehaviorTrackingManager } from '../analysis/tracking/BehaviorTrackingManager';
import { EvaluationSetupView } from '../analysis/ui/EvaluationSetupView';
import { drawLandmarks } from '../analysis/ui/LandmarkOverlayRenderer';
import type { HeadCalibration } from '../analysis/types/AnalysisTypes';
import type { PhysicalCameraRole } from '../analysis/cameras/CameraTypes';
import '../style.css';

if (!import.meta.env.DEV) throw new Error('Comprobación disponible solo en desarrollo.');

// The production camera manager, models, scheduler and feature extractors are reused.
// This sink has no API, database, participant identity or media persistence.
const cameras = new CameraManager();
const media = new MediaPipeManager({ ...ANALYSIS_CONFIG, debug: true });
const context = new ActivityContextAdapter();
type Features = Parameters<DataSyncManager['recordFeatures']>[0];
const stages = ['Quieto mirando al centro', 'Girar cabeza a ambos lados', 'Mover ambos brazos y manos', 'Mover piernas y pies', 'Ocultar una parte y volver', 'Desconectar y reconectar CAM2'];
let stage = stages[0]!;
let latest: Features | null = null;
let running = false;
let calibration: HeadCalibration | null = null;
let quality: Awaited<ReturnType<BehaviorTrackingManager['checkCameraPosition']>> | null = null;
let rows: { stage: string; elapsedMs: number; features: Features }[] = [];
let dropped = 0;
const sink: Pick<DataSyncManager, 'start' | 'recordFeatures' | 'recordBehaviorEvent'> = {
  start() {},
  recordFeatures(features, capturedContext) {
    latest = features;
    // Structured copy: later expiration must not mutate a recorded observation.
    rows.push({ stage, elapsedMs: capturedContext?.elapsedSessionTimeMs ?? 0, features: structuredClone(features) });
    if (rows.length > 3000) { rows.shift(); dropped++; }
  },
  recordBehaviorEvent(type, details) {
    if (type === 'ANALYSIS_ERROR') message.textContent = String(details?.message ?? 'Error de análisis');
  }
};
const tracker = new BehaviorTrackingManager({ ...ANALYSIS_CONFIG, debug: true }, cameras, media, sink, context);
const panel = document.createElement('section');
panel.style.cssText = 'position:relative;z-index:1;width:min(1120px,94vw);margin:20px auto;padding:24px;background:#fff;color:#142d3a;border-radius:16px;font:16px system-ui;max-height:90vh;overflow:auto';
panel.innerHTML = `<h1>Comprobación técnica de las dos cámaras</h1>
<p>Use una sola persona en ambos encuadres. Esta prueba no crea una evaluación ni envía datos al API. Los modelos se descargan de las fuentes configuradas; las imágenes se procesan en el navegador.</p>
<p>Complete la preparación. Después mantenga cada acción unos 10 segundos y cambie la etiqueta antes de realizarla. Compare izquierda/derecha, quietud, movimientos y pérdida de detección.</p>
<label>Acción observada <select id="cameraCheckStage"></select></label>
<p><button id="cameraCheckStop">Detener cámaras</button> <button id="cameraCheckRestart" disabled>Volver a preparar</button> <button id="cameraCheckExport" disabled>Descargar informe técnico JSON</button></p>
<p role="status" id="cameraCheckMessage">Complete primero la preparación. Puede usar el código de prueba TEC01.</p>
<div id="cameraCheckPreviews" style="display:flex;gap:16px;flex-wrap:wrap"></div>
<p>El informe incluye indicadores derivados y disponibilidad, sin imágenes, landmarks ni identificadores de dispositivos. Consérvelo localmente. Las etiquetas describen acciones manuales, no certifican precisión.</p>
<pre id="cameraCheckMetrics" style="white-space:pre-wrap;font-size:13px">Esperando mediciones…</pre>`;
const message = panel.querySelector<HTMLElement>('#cameraCheckMessage')!;
const output = panel.querySelector<HTMLElement>('#cameraCheckMetrics')!;
const stageSelect = panel.querySelector<HTMLSelectElement>('select')!;
for (const label of stages) stageSelect.add(new Option(label, label));
stageSelect.addEventListener('change', () => { stage = stageSelect.value; });
const stopButton = panel.querySelector<HTMLButtonElement>('#cameraCheckStop')!;
const restartButton = panel.querySelector<HTMLButtonElement>('#cameraCheckRestart')!;
const exportButton = panel.querySelector<HTMLButtonElement>('#cameraCheckExport')!;

const previews = panel.querySelector<HTMLElement>('#cameraCheckPreviews')!;
const overlays = new Map<PhysicalCameraRole, HTMLCanvasElement>();
const setupHandlers = {
  async createSession() {
    context.startSession(crypto.randomUUID(), performance.now());
    setup.setSessionCreated('TEC01');
  },
  async requestCameras() {
    await cameras.requestPermission();
    setup.attachVideo('upper-body', cameras.getVideoElement('upper-body'));
    setup.attachVideo('full-body', cameras.getVideoElement('full-body'));
    await cameras.startAll();
    await tracker.startCameraPreview(frame => setup.updateLandmarks(frame));
  },
  async selectCamera(role: PhysicalCameraRole, id: string | null) {
    if (role === 'upper-body') {
      cameras.setUpperBodyCamera(id);
      if (id) await cameras.startUpperBodyCamera();
    } else {
      cameras.setFullBodyCamera(id);
      if (id) await cameras.startFullBodyCamera();
    }
  },
  async testCameras() { quality = await tracker.checkCameraPosition(); setup.showQualityReport(quality); },
  async calibrate() { calibration = await tracker.calibrateHead(progress => setup.setCalibrationProgress(progress)); setup.setCalibrated(); },
  async continue() {
    setup.remove();
    previews.replaceChildren(); overlays.clear();
    for (const role of ['upper-body', 'full-body'] as const) {
      const card = document.createElement('div');
      card.style.cssText = 'position:relative;width:min(480px,100%);aspect-ratio:4/3;background:#142d3a';
      const video = cameras.getVideoElement(role);
      video.style.cssText = 'position:absolute;width:100%;height:100%;object-fit:contain;transform:scaleX(-1)';
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      card.append(video, canvas); previews.append(card); overlays.set(role, canvas);
      video.setAttribute('aria-label', role === 'upper-body' ? 'CAM1' : 'CAM2');
    }
    rows = []; dropped = 0; latest = null;
    running = true;
    tracker.start();
    message.textContent = 'Captura técnica activa. Mantenga cada acción unos 10 segundos y compruebe las mediciones.';
    exportButton.disabled = false;
    restartButton.disabled = true;
    stopButton.disabled = false;
  }
};
let setup = new EvaluationSetupView(setupHandlers, true);

function showSetup(): void {
  setup.show();
  // No backend is involved. Override the reused badge so the page never claims otherwise.
  const badge = document.getElementById('analysisBackendStatus');
  if (badge) { badge.textContent = 'Prueba local · sin base de datos'; badge.removeAttribute('title'); }
  setup.updateCameraStatus(cameras.getStatus());
}
showSetup();
cameras.onStatusChange(status => setup.updateCameraStatus(status));
document.body.append(panel);
document.body.style.overflow = 'auto';

stopButton.addEventListener('click', () => {
  running = false;
  tracker.stop(); cameras.stopAll(); media.dispose(); setup.remove();
  message.textContent = 'Cámaras detenidas. Puede descargar las mediciones derivadas o volver a preparar.';
  restartButton.disabled = false; stopButton.disabled = true;
});
restartButton.addEventListener('click', () => {
  latest = null; calibration = null; quality = null;
  setup = new EvaluationSetupView(setupHandlers, true);
  stopButton.disabled = false; restartButton.disabled = true;
  showSetup();
});
exportButton.addEventListener('click', () => {
  const count = rows.length;
  const report = { purpose: 'technical-camera-check-not-clinical-validation', measurementVersion: 'camera-quality-v2',
    exportedAt: new Date().toISOString(), running, droppedRecords: dropped, calibration, framing: quality,
    count, availableStoredRecords: { head: rows.filter(row => row.features.head.available).length,
      trunk: rows.filter(row => row.features.trunk.available).length, body: rows.filter(row => row.features.fullBody.available).length }, rows };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'comprobacion-camaras.json'; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function finite(value: number | null | undefined): string { return value == null ? '—' : value.toFixed(3); }
const timer = window.setInterval(() => {
  const f = latest;
  const devices = cameras.getStatus();
  if (running) {
    const landmarks = tracker.getDebugLandmarks();
    for (const [role, canvas] of overlays) {
      const video = cameras.getVideoElement(role);
      if (!video.videoWidth || !video.videoHeight) continue;
      const ratio = video.videoWidth / video.videoHeight;
      canvas.parentElement!.style.aspectRatio = String(ratio);
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const drawing = canvas.getContext('2d');
      if (drawing) drawLandmarks(drawing, role === 'upper-body' ? landmarks.upperPose : landmarks.fullBodyPose,
        role === 'upper-body' ? landmarks.upperFace : null,
        { x: 0, y: 0, width: canvas.width, height: canvas.height, mirrorX: true, upperBodyOnly: role === 'upper-body' },
        1, role === 'full-body' ? landmarks.hands : [], role === 'upper-body' ? landmarks.headOrientation : null);
    }
  }
  output.textContent = [
    `Registros: ${rows.length} · captura: ${running ? 'activa' : 'detenida'} · acción: ${stage}`,
    `CAM1: ${devices.upperBody.state} · CAM2: ${devices.fullBody.state}`,
    ...(['upper-body', 'full-body'] as const).map(role => { const v = cameras.getVideoElement(role); return `${role}: ${v.videoWidth} × ${v.videoHeight}, estado de video ${v.readyState}`; }),
    `Cabeza disponible: ${f?.head.available ?? false} · yaw ${finite(f?.head.yaw)}° · pitch ${finite(f?.head.pitch)}° · roll ${finite(f?.head.roll)}°`,
    `Tronco disponible: ${f?.trunk.available ?? false} · magnitud ${finite(f?.trunk.movementMagnitude)} · velocidad ${finite(f?.trunk.movementVelocity)}`,
    `Cuerpo disponible: ${f?.fullBody.available ?? false} · magnitud ${finite(f?.fullBody.globalMotorActivity)}`,
    `Brazo izquierdo ${finite(f?.fullBody.leftArmMovement)} · derecho ${finite(f?.fullBody.rightArmMovement)}`,
    `Pierna izquierda ${finite(f?.fullBody.leftLegMovement)} · derecha ${finite(f?.fullBody.rightLegMovement)}`,
    `Pie izquierdo ${finite(f?.fullBody.leftFootMovement)} · derecho ${finite(f?.fullBody.rightFootMovement)}`,
    `Manos: ${f?.vision?.body?.hands.map(hand => hand.side).join(', ') || 'sin detección'}`,
    `Pestañeos observados: ${f?.vision?.face?.eyes?.blinkCount ?? '—'}`,
    `Pose CAM2: ${finite(f?.performance.fullBodyAnalysisFps)} detecciones/s`,
    '«—» indica dato no disponible. Magnitudes corporales relativas al ancho entre hombros, no metros.'
  ].join('\n');
}, 250);
window.addEventListener('beforeunload', () => { window.clearInterval(timer); tracker.dispose(); cameras.dispose(); media.dispose(); });
