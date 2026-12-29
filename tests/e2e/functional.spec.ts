import { test, expect, type Page } from "@playwright/test";
const api = "http://127.0.0.1:3101/api";

async function singleCameraSetup(page: Page): Promise<void> {
  // Camera pixels and Worker replies are synthetic; no participant data is saved.
  await page.route("**/api/**", route => route.fulfill({ json: {} }));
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
  expect(frames.updates.filter(([face]) => face)).toHaveLength(3);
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
  await expect(page.locator("#hipCheck")).toBeVisible();
  await expect(page.locator("#hipCheck")).toContainText("medición parcial");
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
  await page.evaluate(() => (window as any).sink.onStateChange("practice"));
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
  // Logout reloads the application; wait for that navigation before checking its UI.
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.getByRole("button", { name: "Cerrar sesión", exact: true }).click(),
  ]);
  await expect(page.locator("#applicationLogin")).toBeVisible({ timeout: 20000 });
  await expect(page.locator("#specialistApp")).toHaveCount(0);
});
