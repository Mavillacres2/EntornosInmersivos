import { test, expect, type Page } from "@playwright/test";
const api = "http://127.0.0.1:3101/api";

async function singleCameraSetup(page: Page, lab=false): Promise<void> {
  // Camera pixels and Worker replies are synthetic; no participant data is saved.
  await page.route("**/api/**", route => route.fulfill({ json: {} }));
  await page.route("**/api/sessions?*", route => route.fulfill({ json: {items:[],pagination:{totalPages:0}} }));
  await page.evaluate(async () => {
    const state = window as any;
    state.cameraOnlyInitializations = [];
    state.cameraOnlyModes = [];
    state.evaluationFrames = new Set<number>();
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 480;
    canvas.getContext("2d")!.fillRect(0, 0, 640, 480);
    state.cameraOnlyCanvas = canvas;
    state.cameraOnlyDrawTimer = setInterval(() => canvas.getContext("2d")!.fillRect(0, 0, 640, 480), 40);
    const devices = new EventTarget() as any;
    devices.getUserMedia = async () => {
      const stream = canvas.captureStream(24);
      // The synthetic device must report the same identifier as enumerateDevices.
      // Keep the production check that rejects a different physical camera.
      for (const track of stream.getVideoTracks()) {
        const originalSettings = track.getSettings.bind(track);
        Object.defineProperty(track, "getSettings", {
          value: () => ({ ...originalSettings(), deviceId: "only-cam1" })
        });
      }
      return stream;
    };
    devices.enumerateDevices = async () => [{ kind: "videoinput", deviceId: "only-cam1", groupId: "g1", label: "CAM1 sintética" }];
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: devices });
    state.Worker = class {
      onmessage: ((event: any) => void) | null = null;
      postMessage(request: any) {
        if (request.type === "initialize") {
          if (request.role === "body") {
            queueMicrotask(() => this.onmessage?.({data:{id:request.id,type:"ready"}}));
            return;
          }
          state.cameraOnlyInitializations.push((error?: string) => this.onmessage?.({ data: error
            ? { id: request.id, type: "error", message: error }
            : { id: request.id, type: "ready" } }));
          return;
        }
        let response: any = { id: request.id, type: "ready" };
        if (request.type === "analyze") {
          state.cameraOnlyModes.push(request.mode);
          if (request.mode === "upper-staggered" && request.image) {
            state.evaluationFrames.add(request.currentTime);
          }
          response = { id: request.id, type: "frame", diagnostics: {}, frame: {
            timestampMs: request.timestampMs, headOrientation: { yaw: 0, pitch: 0, roll: 0 },
            faceLandmarks: [], faceDetected: true, faceUpdated: true,
            poseLandmarks: Array.from({ length: 33 }, (_,i) => ({ x: 0.5, y: i===23 ? 1.2 : 0.5, z: 0, visibility: 1 })),
            poseUpdated: true, poseQuality: "good", quality: "good"
          } };
        }
        queueMicrotask(() => this.onmessage?.({ data: response }));
      }
      terminate() {}
    };
    const moduleUrl = "/src/analysis/AnalysisApplicationController.ts";
    const { AnalysisApplicationController } = await import(moduleUrl);
    state.cameraOnlyController = new AnalysisApplicationController({ getFps: () => 60 });
    state.cameraOnlyController.initialize(() => { state.cameraOnlyContinued = true; });
  });
  if (lab) {
    await page.locator("#cameraLab summary").click();
    await page.locator("#labToggle").click();
    await expect.poll(()=>page.evaluate(()=>(window as any).cameraOnlyInitializations.length)).toBe(1);
    await page.evaluate(()=>(window as any).cameraOnlyInitializations[0]());
    await expect(page.locator("#labStats")).toContainText("Hombros");
    await expect(page.locator("#createAnalysisSession")).toBeDisabled();
    await expect(page.locator("#calibrateAnalysis")).toBeDisabled();
    await page.locator("#labReset").click();
    await page.locator("#labToggle").click();
    await expect(page.locator("#createAnalysisSession")).toBeEnabled();
    await expect(page.locator("#labStats")).toBeEmpty();
    await expect(page.locator("#requestCameraPermission")).toBeDisabled();
    return;
  }
  await page.locator("#participantCode").fill("SYNTHETIC_CAM1_E2E");
  await page.locator("#createAnalysisSession").click();
  await expect(page.locator("#requestCameraPermission")).toBeEnabled();
  await page.locator("#requestCameraPermission").click();
  await expect(page.locator("#analysisSetupMessage")).toContainText("Cargando detectores uno a uno");
  await expect.poll(() => page.evaluate(() => (window as any).cameraOnlyInitializations.length)).toBe(1);
}
test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/harness.html");
  await expect(page.locator("#output")).toHaveText("ready");
});

test("CAM1 con Worker y modelos reales sobre video sintético", async ({ page }) => {
  test.skip(process.env.TEST_MEDIAPIPE !== "1", "Requiere descargar los modelos de MediaPipe");
  test.setTimeout(120000);
  const frames = await page.evaluate(async () => {
    const managerPath = "/src/analysis/mediapipe/MediaPipeManager.ts";
    const configPath = "/src/analysis/config/AnalysisConfig.ts";
    const { MediaPipeManager } = await import(managerPath);
    const { ANALYSIS_CONFIG } = await import(configPath);
    const manager = new MediaPipeManager(ANALYSIS_CONFIG);
    const canvas = document.createElement("canvas");
    const video = document.createElement("video");
    const stream = canvas.captureStream(24);
    video.muted = true;
    video.srcObject = stream;
    const draw = setInterval(() => canvas.getContext("2d")!.fillRect(0, 0, 300, 150), 40);
    try {
      await video.play();
      await manager.initialize();
      await manager.analyzeUpperBody(video, performance.now());
      manager.resetUpperBodyAnalysis();
      const updates = [];
      for (let i = 0; i < 6; i++) {
        await new Promise(resolve => video.requestVideoFrameCallback(resolve));
        const frame = await manager.analyzeUpperBodyStaggered(video, performance.now());
        updates.push([frame.faceUpdated, frame.poseUpdated]);
      }
      return { execution: manager.getPerformanceDiagnostics().execution, updates };
    } finally {
      clearInterval(draw);
      stream.getTracks().forEach(track => track.stop());
      manager.dispose();
    }
  });
  expect(frames.execution).toBe("worker");
  expect(frames.updates.filter(([face]) => face).length).toBeGreaterThanOrEqual(3);
  expect(frames.updates.filter(([, pose]) => pose)).toHaveLength(3);
});

test("CAM1 sola: muestra carga, comprueba encuadre, calibra y permite continuar", async ({ page }) => {
  await singleCameraSetup(page);
  await expect(page.locator("#testAnalysisCameras")).toBeDisabled();
  await expect(page.locator("#calibrateAnalysis")).toBeDisabled();
  await expect(page.locator("#continueToScenarios")).toBeDisabled();
  await expect(page.locator("#calibrationProgress")).not.toHaveAttribute("value");
  await expect(page.locator("#calibrationProgress")).toHaveAccessibleName("Cargando detectores");
  await page.evaluate(() => (window as any).cameraOnlyInitializations[0]());
  await expect(page.locator("#testAnalysisCameras")).toBeEnabled();
  await expect(page.locator("#analysisSetupMessage")).not.toContainText("Cargando detectores");
  await page.locator("#testAnalysisCameras").click();
  await expect(page.locator("#analysisSetupMessage")).toContainText("Encuadre comprobado");
  await expect(page.locator("#fullCameraStatus")).toContainText("No utilizada");
  await expect(page.locator("#upperCheck")).toBeVisible();
  await expect(page.locator("#upperCheck")).toContainText("hombros visibles");
  await expect(page.locator("#calibrateAnalysis")).toBeEnabled();
  await page.locator("#calibrateAnalysis").click();
  await expect(page.locator("#continueToScenarios")).toBeEnabled({ timeout: 10000 });
  await expect(page.locator("#calibrationProgress")).toHaveAttribute("value", "100");
  await expect(page.locator("#calibrationProgress")).toHaveAccessibleName("Progreso de calibración");
  await page.locator("#continueToScenarios").click();
  expect(await page.evaluate(() => (window as any).cameraOnlyContinued)).toBe(true);
  await page.evaluate(() => {
    const state = window as any;
    state.evaluationFrames.clear();
    state.sink = state.cameraOnlyController.setActiveScenario("classroom","go-no-go","demo");
    state.sink.onStateChange("instructions");
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).evaluationFrames.size)).toBe(0);
  for (const phase of ["practice","practice-feedback","countdown"]) {
    await page.evaluate(phase => (window as any).sink.onStateChange(phase), phase);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).evaluationFrames.size)).toBe(0);
  }
  await page.evaluate(() => (window as any).sink.onStateChange("running-block"));
  await expect.poll(() => page.evaluate(() => (window as any).evaluationFrames.size),
    { timeout: 5000 }).toBeGreaterThan(12);
  const beforePause = await page.evaluate(() => {
    const state = window as any;
    state.cameraOnlyController.cameraManager.getVideoElement("upper-body").pause();
    return state.evaluationFrames.size;
  });
  await expect.poll(() => page.evaluate(() => (window as any).evaluationFrames.size),
    { timeout: 5000 }).toBeGreaterThan(beforePause + 12);
  const stopped = await page.evaluate(() => {
    const state = window as any;
    state.cameraOnlyController.interruptActivity("exit-requested");
    state.sink.onStateChange("running-block");
    return state.evaluationFrames.size;
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).evaluationFrames.size)).toBe(stopped);
  await page.evaluate(() => (window as any).cameraOnlyController.setActiveScenario("interactive-museum","visual-discrimination","next").onStateChange("running-block"));
  await expect.poll(() => page.evaluate(() => (window as any).evaluationFrames.size)).toBeGreaterThan(stopped);
  const probe = await page.evaluate(() => {
    const state = window as any;
    const result = { modes: state.cameraOnlyModes,
      cameras: state.cameraOnlyController.getPerformanceProbeSnapshot().cameras };
    state.cameraOnlyController.dispose();
    clearInterval(state.cameraOnlyDrawTimer);
    return result;
  });
  expect(probe.modes).toContain("upper");
  expect(probe.modes).not.toContain("body");
  expect(probe.cameras["full-body"].active).toBe(false);
});

test("CAM1 sola: una carga fallida muestra el error y permite reintentar", async ({ page }) => {
  await singleCameraSetup(page);
  await page.evaluate(() => (window as any).cameraOnlyInitializations[0]("Fallo de carga simulado"));
  await expect(page.locator("#analysisSetupMessage")).toContainText("Fallo de carga simulado");
  await expect(page.locator("#calibrationProgress")).toHaveAttribute("value", "0");
  await expect(page.locator("#testAnalysisCameras")).toBeEnabled();
  await page.locator("#testAnalysisCameras").click();
  await expect(page.locator("#analysisSetupMessage")).toContainText("Cargando detectores uno a uno");
  await expect.poll(() => page.evaluate(() => (window as any).cameraOnlyInitializations.length)).toBe(2);
  await expect(page.locator("#testAnalysisCameras")).toBeDisabled();
  await page.evaluate(() => (window as any).cameraOnlyInitializations[1]());
  await expect(page.locator("#analysisSetupMessage")).toContainText("Encuadre comprobado");
  await expect(page.locator("#calibrateAnalysis")).toBeEnabled();
  await page.evaluate(() => {
    (window as any).cameraOnlyController.dispose();
    clearInterval((window as any).cameraOnlyDrawTimer);
  });
});
test("PF-01/11: sesión real y recuperación tras fallo temporal de red", async ({
  page,
}) => {
  await page.route("**/api/sessions", (route) => route.abort());
  expect(
    await page.evaluate(async () => {
      const h = (window as any).testHarness;
      const s = await h.sessionManager.createSession("SYNTHETIC_E2E");
      return s.remoteCreated;
    }),
  ).toBe(false);
  await page.unroute("**/api/sessions");
  expect(
    await page.evaluate(async () => {
      const h = (window as any).testHarness;
      return h.sessionManager.ensureRemoteSession();
    }),
  ).toBe(true);
  await page.evaluate(() => {
    (window as any).testHarness.sessionManager.dispose();
  });
});
test("PF-02/10/15: cámaras simuladas independientes, desconexión y liberación", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const h = (window as any).testHarness;
    await h.cameras.requestPermission();
    h.cameras.setUpperBodyCamera("cam1");
    h.cameras.setFullBodyCamera("cam2");
    await h.cameras.startAll();
    const status = h.cameras.getStatus();
    h.tracks.at(-1).end();
    await Promise.resolve();
    h.cameras.stopAll();
    return {
      status,
      disconnects: h.disconnects,
      stopped: h.tracks.every((t: any) => t.stopped),
    };
  });
  expect(result.status.upperBody.selectedDeviceId).toBe("cam1");
  expect(result.status.fullBody.selectedDeviceId).toBe("cam2");
  expect(result.disconnects).toContain("full-body");
  expect(result.stopped).toBe(true);
});
test("PF-02 negativo: permisos rechazados y mismo dispositivo", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const h = (window as any).testHarness;
    h.devices.denied = true;
    let denied = false;
    try {
      await h.cameras.requestPermission();
    } catch {
      denied = true;
    }
    h.devices.denied = false;
    await h.cameras.requestPermission();
    h.cameras.setUpperBodyCamera("cam1");
    let duplicate = false;
    try {
      h.cameras.setFullBodyCamera("cam1");
    } catch {
      duplicate = true;
    }
    return { denied, duplicate, status: h.cameras.getStatus() };
  });
  expect(result.denied).toBe(true);
  expect(
    result.duplicate || result.status.fullBody.selectedDeviceId !== "cam1",
  ).toBe(true);
});
for (const [kind, id] of [
  ["classroom", "PF-04"],
  ["space", "PF-05"],
  ["museum", "PF-06"],
])
  test(
    id + ": cálculo real con respuestas conocidas (" + kind + ")",
    async ({ page }) => {
      const r = await page.evaluate(
        (kind) => (window as any).testHarness.cognitive(kind),
        kind,
      );
      if (kind === "museum") {
        expect(r.hits).toBe(1);
        expect(r.errors).toBe(1);
        expect(r.omissions).toBe(1);
        expect(r.meanRtMs).toBe(300);
        expect(r.accuracy).toBeCloseTo(100 / 3);
      } else {
        expect(r.totalTrials).toBe(4);
        expect(r.omissions).toBe(1);
        expect(r.commissionErrors).toBe(1);
        expect(r.accuracyPercentage).toBe(50);
        expect(r.averageReactionTimeMs).toBe(300);
      }
    },
  );
test("PF-07/08 parcial: extractores reales con orientación y landmarks sintéticos; oclusión", async ({
  page,
}) => {
  const r = await page.evaluate(() => (window as any).testHarness.features());
  expect(r.frontal.offTaskStarted).toBe(true);
  expect(r.body.features.available).toBe(true);
  expect(r.body.features.globalMotorActivity).toBeGreaterThan(0);
  expect(r.missing.features.available).toBe(false);
  expect(r.missing.features.globalMotorActivity).toBeNull();
});
test("PF-14/16: API real exige autenticación y rechaza multimedia/datos inválidos", async ({
  request,
}) => {
  expect((await request.get(api + "/sessions")).status()).toBe(401);
  expect(
    (
      await request.post(api + "/sessions", {
        data: { image: "data:image/png;base64,SYNTHETIC" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post(api + "/sessions", { data: { sessionId: "invalid" } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post(api + "/auth/login", {
        data: { username: "especialista", password: "wrong-synthetic" },
      })
    ).status(),
  ).toBe(401);
  expect(
    (
      await request.post(api + "/auth/login", {
        data: { username: "especialista", password: "synthetic-e2e-password" },
      })
    ).status(),
  ).toBe(200);
  expect((await request.get(api + "/sessions")).status()).toBe(200);
});
test("Interfaz principal carga sin sesión de especialista", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("body")).toContainText(
    /evaluación|evaluacion|especialista/i,
  );
});

test("PF-03: calibración real con orientaciones sintéticas y duración original", async ({
  page,
}) => {
  const r = await page.evaluate(() => (window as any).testHarness.calibrate());
  expect(r.sampleCount).toBeGreaterThanOrEqual(6);
  expect(r.baselineYaw).toBe(2);
  expect(r.baselinePitch).toBe(-1);
});
test("PF-03 negativo: sin detección no se inventa calibración", async ({
  page,
}) => {
  const error = await page.evaluate(async () => {
    try {
      await (window as any).testHarness.calibrate(false);
      return "";
    } catch (e) {
      return String(e);
    }
  });
  expect(error).toContain("imágenes nuevas y continuas del rostro");
});
test("PF-04/05/06/09/12/14/15/16: cálculo → sincronización → API → Mongo → panel real", async ({
  page,
}) => {
  const payloads: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.postData())
      payloads.push(request.postDataJSON());
  });
  const r = await page.evaluate(() =>
    (window as any).testHarness.runEvaluation(),
  );
  expect(r.flushed).toBe(true);
  expect(r.result.sessionFinished).toBe(true);
  expect(r.contexts).toHaveLength(3);
  for (const c of r.contexts) {
    expect(c.trialNumber).toBe(1);
    expect(c.distractorActive).toBe(true);
    expect(c.elapsedSessionTimeMs).toBeGreaterThanOrEqual(0);
    expect(c.attemptId).toBeTruthy();
  }
  await page.evaluate(
    (id) => (window as any).testHarness.openResults(id),
    r.sessionId,
  );
  await expect(page.locator(".sessionViewContent")).toContainText(
    "SYNTHETIC_COMPLETE",
  );
  const detail = await page.evaluate(async (id) => {
    const r = await fetch("http://127.0.0.1:3101/api/sessions/" + id, {
      credentials: "include",
    });
    return r.json();
  }, r.sessionId);
  expect(detail.session.activityResults).toHaveLength(3);
  expect(detail.session.summary.sampleCount).toBe(3);
  expect(detail.session.provenance.version).toBe("0.1.0");
  for (const payload of payloads)
    expect(
      await page.evaluate(
        (p) => (window as any).testHarness.containsMediaPayload(p),
        payload,
      ),
    ).toBe(false);
});
test("CAM2 ausente: permite CAM1 y rechaza seleccionar dispositivo inexistente", async ({
  page,
}) => {
  const r = await page.evaluate(async () => {
    const h = (window as any).testHarness;
    h.devices.ids = ["cam1"];
    await h.cameras.requestPermission();
    await h.cameras.startAll();
    let rejected = false;
    try {
      h.cameras.setFullBodyCamera("missing");
    } catch {
      rejected = true;
    }
    const status = h.cameras.getStatus();
    h.cameras.stopAll();
    return { status, rejected };
  });
  expect(r.status.upperBody.state).toBe("streaming");
  expect(r.status.fullBody.selectedDeviceId).toBeNull();
  expect(r.rejected).toBe(true);
});

test("PF-11: resultado pendiente sobrevive a API caída y se guarda al reintentar", async ({
  page,
}) => {
  await page.route("**/api/sessions/*/activity-results", (route) =>
    route.abort(),
  );
  const id = await page.evaluate(() =>
    (window as any).testHarness.preparePendingResult(),
  );
  expect(
    await page.evaluate(() => (window as any).testHarness.flushPendingResult()),
  ).toBe(false);
  await page.unroute("**/api/sessions/*/activity-results");
  expect(
    await page.evaluate(() => (window as any).testHarness.flushPendingResult()),
  ).toBe(true);
  await page.evaluate((id) => (window as any).testHarness.openResults(id), id);
  await expect(page.locator(".sessionViewContent")).toContainText(
    "SYNTHETIC_BUFFER_RECOVERY",
  );
  const detail = await page.evaluate(
    async (id) =>
      (
        await fetch("http://127.0.0.1:3101/api/sessions/" + id, {
          credentials: "include",
        })
      ).json(),
    id,
  );
  expect(detail.session.activityResults).toHaveLength(1);
  expect(detail.session.provisional).toBe(true);
  expect(detail.session.status).toBe("active");
  expect(detail.session.summary.evaluationOnly.sampleCount).toBeGreaterThanOrEqual(0);
  await expect(page.locator(".resultsDashboard")).toContainText("Resultados parciales");
  await page.evaluate(() => (window as any).testHarness.disposePendingResult());
});

test("Login inicial valida credenciales y permite cerrar sesión", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#applicationLogin")).toBeVisible();
  await expect(page.locator("#specialistApp")).toHaveCount(0);
  await expect(page.locator("#renderCanvas")).toHaveCount(0);
  await page.getByLabel("Usuario", { exact: true }).fill("otro");
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill("synthetic-e2e-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".applicationLoginStatus")).toContainText(
    "incorrectos",
  );
  await page.getByLabel("Usuario", { exact: true }).fill("especialista");
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill("synthetic-e2e-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator("#specialistApp")).toBeVisible();
  await expect(page.locator("#applicationLogin")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#specialistApp")).toBeVisible();
  const nav = page.locator(".specialistNav");
  await expect(nav.locator("button")).toHaveText(["Inicio", "Participantes", "Nueva evaluación", "Historial y resultados", "Investigación", "Biblioteca"]);
  await nav.getByText("Participantes").click();
  await expect(page.locator(".participantDirectory input")).toBeEnabled();
  await nav.getByText("Biblioteca").click();
  await expect(page.getByRole("dialog", {name:"Biblioteca de indicadores"})).toBeVisible();
  await page.keyboard.press("Escape");
  await nav.getByText("Historial y resultados").click();
  await expect(page.locator(".sessionFilters")).toBeVisible();
  // Logout reloads the application; wait for that navigation before checking its UI.
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.getByRole("button", { name: "Cerrar sesión", exact: true }).click(),
  ]);
  await expect(page.locator("#applicationLogin")).toBeVisible({ timeout: 20000 });
  await expect(page.locator("#specialistApp")).toHaveCount(0);
});

test("CAM1 y CAM2 se analizan solo durante bloques puntuables", async ({page}) => {
  const transitions = await page.evaluate(async () => {
    const moduleUrl = "/src/analysis/AnalysisApplicationController.ts";
    const { AnalysisApplicationController } = await import(moduleUrl);
    const app = new AnalysisApplicationController({getFps:()=>60});
    const trace: string[] = [];
    app.sessionManager.setState = () => {};
    app.cameraManager.getStatus = () => ({fullBody:{streamActive:true}});
    app.trackingManager.start = () => trace.push("start");
    app.trackingManager.pause = () => trace.push("pause");
    app.dataSyncManager.recordBehaviorEvent = () => {};
    const sink = app.setActiveScenario("classroom","go-no-go","dual");
    for (const phase of ["instructions","practice","practice-feedback","countdown","running-block","resting","running-block","finished"]) {
      sink.onStateChange(phase);
    }
    app.dispose();
    return trace.slice(0,8);
  });
  expect(transitions).toEqual(["pause","pause","pause","pause","start","pause","start","pause"]);
});
test("F8 fotos locales cifradas, máximo y exclusión de práctica y descanso", async ({page})=>{
  await page.route("**/auth/session",route=>route.fulfill({json:{authorized:true}}));
  const result=await page.evaluate(async ()=>{
    const path="/src/analysis/PhotoEvidence.ts";
    const {PhotoEvidence,storedPhotos,readPhotos}=await import(path);
    const photos=new PhotoEvidence(), id=crypto.randomUUID(), key=crypto.randomUUID();
    const canvas=document.createElement("canvas");
    canvas.getContext("2d")!.fillRect(0,0,50,50);
    const add=(value:number,activityState="running-block",attemptId="a")=>photos.consider({
      sessionId:id,attemptId,scenarioId:"classroom",activityState,blockNumber:1,elapsedSessionTimeMs:value*100
    },"head",value,canvas);
    add(10);
    await photos.enable(id,key);
    add(6,"practice");add(7,"resting");add(1);add(3);add(2);
    const extra={sessionId:id,attemptId:"a",scenarioId:"classroom",activityState:"running-block",blockNumber:1,elapsedSessionTimeMs:400};
    photos.consider(extra,"motor",1,canvas);
    photos.consider(extra,"motor",5);
    photos.consider(extra,"motor",4,canvas);
    add(8,"running-block","b");photos.discard("b");photos.save("b");photos.save("a");
    await photos.finish();
    const panelPath="/src/specialist/PhotoPanel.ts";
    const {attachPhotos}=await import(panelPath);
    for (const [value,time,expected] of [[3,300,"Coincide con"],[3,301,"Revisar discrepancia"],[3.00001,300,"Revisar discrepancia"]] as const) {
      const chart=document.createElement("section");
      document.body.append(chart);
      await attachPhotos(chart,id,[{attemptId:"a",scenarioId:"classroom"}],[{attempt:"a",signal:"head",value,times:[time]}]);
      chart.querySelector("details")!.open=true;
      chart.querySelector("input")!.value=key;
      await chart.querySelector("button")!.onclick!.call(chart.querySelector("button")!,new MouseEvent("click"));
      if (!chart.textContent?.includes(expected)) throw Error("Falló la comparación del pico "+value+" a "+time);
      chart.remove();
    }
    const denied=await readPhotos(id,"incorrecta").then(()=>false,()=>true);
    const rows=await readPhotos(id,key);
    const bitmap=await createImageBitmap(rows[0].image);
    const clock=Date.now;
    Date.now=()=>clock()+86400001;
    try { return [rows.length,rows[0].value,rows[0].time,bitmap.width,denied,(await storedPhotos(id)).length]; }
    finally { Date.now=clock;bitmap.close();await storedPhotos(id,true); }
  });
  expect(result).toEqual([1,3,300,300,true,0]);
});

test("F8 reanuda solo resultados confirmados del código exacto",async ({page})=>{
  const session={participantCode:"SYN123",sessionId:"synthetic",status:"active",startedAt:new Date().toISOString(),
    summary:{interruptions:[{attemptId:"b"}]},activityResults:[
      {scenarioId:"classroom",activityId:"go-no-go",attemptId:"a",result:{}},
      {scenarioId:"interactive-museum",activityId:"visual-discrimination",attemptId:"b",result:{}}]};
  await page.route("**/api/sessions**",route=>route.fulfill({json:route.request().url().includes("?")?
    {items:[{participantCode:"SYN1234"},session],pagination:{totalPages:1}}:{session}}));
  expect(await page.evaluate(async ()=>{
    const path="/src/analysis/AnalysisApplicationController.ts";
    const {AnalysisApplicationController}=await import(path);
    const controller=new AnalysisApplicationController({getFps:()=>60});
    try {await controller.createSession(" syn123 ");return controller.getCompletedScenarios();}
    finally {controller.dispose();}
  })).toEqual(["classroom"]);
});
test("F8 conserva los tres picos al guardar en otro turno de cámara",async({page})=>{
  const values=await page.evaluate(async()=>{
    const tracking="/src/analysis/tracking/BehaviorTrackingManager.ts", config="/src/analysis/config/AnalysisConfig.ts", evidence="/src/analysis/PhotoEvidence.ts";
    const {BehaviorTrackingManager}=await import(tracking);
    const {ANALYSIS_CONFIG}=await import(config);
    const {readPhotos,storedPhotos}=await import(evidence);
    const id=crypto.randomUUID(),password=crypto.randomUUID();
    const context={sessionId:id,scenarioId:"interactive-museum",attemptId:"sample",activityState:"running-block",blockNumber:1};
    const video={srcObject:{active:true,getVideoTracks:()=>[{readyState:"live"}]},videoWidth:640,videoHeight:480,readyState:4,paused:false,currentTime:0};
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d")!;
    const samples:number[][]=[];
    const send=async (color:string,observe:(image:ImageBitmap)=>void)=>{
      ctx.fillStyle=color;
      ctx.fillRect(0,0,300,150);
      const image=await createImageBitmap(canvas);
      observe(image);image.close();
    };
    const media={
      analyzeUpperBodyStaggered:async(_:unknown,t:number,_debug:boolean,observe:(image:ImageBitmap)=>void)=>{
        await send(t===1100?"red":"blue",observe);
        return {faceUpdated:t===1100,poseUpdated:t!==1100,headOrientation:null,poseLandmarks:null,quality:"good"};
      },
      analyzeFullBody:async(_:unknown,_t:number,observe:(image:ImageBitmap)=>void)=>{
        await send("lime",observe);
        return {poseUpdated:true,hands:[],diagnostics:{},poseLandmarks:null,quality:"good"};
      }
    };
    const manager=new BehaviorTrackingManager(ANALYSIS_CONFIG,{getStatus:()=>({fullBody:{},devices:[]}),getVideoElement:()=>video},media,
      {recordBehaviorEvent:()=>{},recordFeatures:(v:any,c:any)=>samples.push([c.elapsedSessionTimeMs,v.head.movementMagnitude,v.trunk.movementMagnitude,v.fullBody.globalMotorActivity])},
      {getContext:(t:number)=>({...context,elapsedSessionTimeMs:t})});
    manager.state="analyzing";
    manager.analysisPreferredRole="upper-body";
    manager.lastStorageSampleAt=1000;
    manager.lastUpperAnalysisAt=1000;
    manager.lastFullBodyAnalysisAt=1000;
    manager.headExtractor.extract=()=>({features:{available:true,movementMagnitude:8}});
    manager.trunkExtractor.extract=()=>({features:{available:true,movementMagnitude:6}});
    manager.fullBodyExtractor.extract=()=>({features:{available:true,globalMotorActivity:4}});
    await manager.photos.enable(id,password);
    try{
      for(const t of [1100,1140,1210]){
        video.currentTime=t/1000;
        await manager.processFrame(t,manager.analysisGeneration);
      }
      manager.photos.save("sample");
      await manager.photos.finish();
      const rows=await readPhotos(id,password);
      const peaks=[];
      for(const row of rows){
        const bitmap=await createImageBitmap(row.image);
        ctx.drawImage(bitmap,0,0);bitmap.close();
        const rgb=Array.from(ctx.getImageData(5,5,1,1).data).slice(0,3);
        peaks.push([row.signal,row.value,row.sourceTime,row.time,rgb.indexOf(Math.max(...rgb))]);
      }
      return {samples,peaks};
    }finally{await storedPhotos(id,true);}
  });
  expect(values.samples).toEqual([[1210,8,6,4]]);
  expect(values.peaks).toEqual([["head",8,1100,1210,0],["motor",4,1140,1210,1],["trunk",6,1210,1210,2]]);
});

test("F8.9 nuevas fotos locales requieren acceso activo sin frase adicional",async({page})=>{
  let authorized=false;
  await page.route("**/auth/session",route=>route.fulfill({json:{authorized}}));
  const session=await page.evaluate(async()=>{
    const path="/src/analysis/PhotoEvidence.ts", panel="/src/specialist/PhotoPanel.ts";
    const {PhotoEvidence}=await import(path);
    const {attachPhotos}=await import(panel);
    const id=crypto.randomUUID(),photos=new PhotoEvidence();
    await photos.enable(id);
    photos.consider({sessionId:id,attemptId:"a",scenarioId:"classroom",activityState:"running-block",blockNumber:1,elapsedSessionTimeMs:300},"head",3,document.createElement("canvas"));
    photos.save("a");await photos.finish();
    const chart=document.createElement("section");document.body.append(chart);
    await attachPhotos(chart,id,[{attemptId:"a",scenarioId:"classroom"}],[{attempt:"a",signal:"head",value:3,times:[300]}]);
    chart.querySelector("details")!.open=true;
    return id;
  });
  const panel=page.locator(".privatePhotos");
  await expect(panel.locator("input")).toBeHidden();
  await panel.getByText("Ver durante un minuto").click();
  await expect(panel).toContainText("iniciar sesión");
  await expect(panel.locator("img")).toHaveCount(0);
  authorized=true;
  await panel.getByText("Ver durante un minuto").click();
  await expect(panel).toContainText("Coincide con el máximo");
  await page.evaluate(async id=>{const path="/src/analysis/PhotoEvidence.ts";await (await import(path)).storedPhotos(id,true);},session);
});

test("F8.8 laboratorio sin sesión ni envío de datos",async({page})=>{
  const writes:string[]=[];
  page.on("request",req=>{if(req.method()==="POST" && req.url().includes("/api/")) writes.push(req.url());});
  await singleCameraSetup(page,true);
  expect(writes).toEqual([]);
});
