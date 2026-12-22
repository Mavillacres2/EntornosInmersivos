import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import { passwordHash } from "../backend/dist/middleware/SpecialistAuth.js";

// Only this unique, synthetic Compose project is stopped and removed.
const project = "entornos-check-" + Date.now();
const database = "entornos_test_" + randomUUID().replaceAll("-", "");
const password = randomUUID() + randomUUID();
const port = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const p = server.address().port;
    server.close(() => resolve(p));
  });
});
const executable =
  process.env.DOCKER_BINARY ??
  (process.platform === "win32"
    ? path.join(
        process.env.ProgramFiles,
        "Docker/Docker/resources/bin/docker.exe",
      )
    : "docker");
const environment = {
  ...process.env,
  FRONTEND_IMAGE: "entornos-frontend:local",
  BACKEND_IMAGE: "entornos-backend:local",
  FRONTEND_PORT: String(port),
  MONGODB_DB_NAME: database,
  SPECIALIST_PASSWORD_HASH: await passwordHash(password),
};
const report = {
  startedAt: new Date().toISOString(),
  scope:
    "Isolated production Docker images; synthetic data and credentials; no physical cameras",
  project,
  checks: [],
};
fs.mkdirSync("reports", { recursive: true });
const log = fs.openSync("reports/docker-validation.log", "w");
function compose(...args) {
  const r = spawnSync(executable, ["compose", "-p", project, ...args], {
    env: environment,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  fs.writeSync(log, (r.stdout ?? "") + (r.stderr ?? ""));
  if (r.status !== 0)
    throw Error(
      "Compose failed: " +
        args.join(" ") +
        " (see reports/docker-validation.log)",
    );
  return r.stdout;
}
const record = (name) => {
  report.checks.push({ name, status: "passed" });
  console.log("Aprobado: " + name);
};
const base = "http://localhost:" + port;
const get = (p) => fetch(base + p);
const post = (p, body) =>
  fetch(base + p, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
async function waitForApi() {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const r = await get("/api/health");
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw Error("API did not recover within 60 seconds");
}
let browser;
let browserPage;
const browserErrors = [];
try {
  compose("config", "--quiet");
  record("Compose configuration");
  compose("up", "-d", "--no-build", "--wait", "--wait-timeout", "180");
  record("Three healthy containers");
  assert.equal((await get("/healthz")).status, 200);
  assert.equal((await get("/")).status, 200);
  assert.equal((await get("/api/health")).status, 200);
  record("Frontend and Nginx API proxy");
  assert.equal(
    (await (await get("/build-info.json")).json()).version,
    fs.readFileSync("VERSION", "utf8").trim(),
  );
  record("Production build version");
  assert.equal((await get("/api/sessions")).status, 401);
  assert.equal(
    (await post("/api/sessions", { image: "data:image/png;base64,SYNTHETIC" }))
      .status,
    400,
  );
  record("Authorization and media rejection");
  const sessionId = randomUUID();
  const session = {
    sessionId,
    participantCode: "DOCKER_SYNTHETIC",
    startedAt: new Date().toISOString(),
    cameraConfiguration: {
      upperBodyCameraConfigured: true,
      fullBodyCameraConfigured: true,
    },
  };
  assert.equal((await post("/api/sessions", session)).status, 201);
  assert.equal((await post("/api/sessions", session)).status, 201);
  assert.equal(
    (
      await post("/api/sessions/" + sessionId + "/finish", {
        finishedAt: new Date().toISOString(),
        scenariosCompleted: [],
      })
    ).status,
    409,
  );
  record("Session creation and incomplete finish rejection");
  const sample = JSON.parse(
    fs.readFileSync("frontend/e2e/features.json", "utf8"),
  );
  sample.sessionId = sessionId;
  sample.sampleId = randomUUID();
  sample.capturedAt = new Date().toISOString();
  const event = {
    eventId: randomUUID(),
    sessionId,
    elapsedMs: 100,
    occurredAt: new Date().toISOString(),
    type: "RETURN_TO_TASK",
    scenarioId: "classroom",
    activityId: "go-no-go",
    blockNumber: 1,
    condition: "baseline",
    trialNumber: 1,
    details: { latencyMs: 50 },
  };
  for (let n = 0; n < 2; n++) {
    assert.equal(
      (
        await post("/api/sessions/" + sessionId + "/behavior/batch", {
          samples: [sample],
        })
      ).status,
      202,
    );
    assert.equal(
      (
        await post("/api/sessions/" + sessionId + "/events/batch", {
          events: [event],
        })
      ).status,
      202,
    );
  }
  for (const [scenarioId, activityId] of [
    ["classroom", "go-no-go"],
    ["space-station", "cpt"],
    ["interactive-museum", "visual-discrimination"],
  ]) {
    const payload = {
      resultId: randomUUID(),
      scenarioId,
      activityId,
      completedAt: new Date().toISOString(),
      result: { dockerSmokeTest: true },
    };
    for (let n = 0; n < 2; n++)
      assert.equal(
        (
          await post(
            "/api/sessions/" + sessionId + "/activity-results",
            payload,
          )
        ).status,
        202,
      );
  }
  record("Synthetic samples, events and results upload");
  compose("stop", "backend");
  assert([502, 504].includes((await get("/api/health")).status));
  compose("start", "backend");
  await waitForApi();
  record("Recovery after API interruption");
  compose("stop", "mongo");
  assert.equal((await get("/api/health")).status, 503);
  compose("start", "mongo");
  await waitForApi();
  record("Recovery after real MongoDB interruption");
  const finish = {
    finishedAt: new Date().toISOString(),
    scenariosCompleted: [],
  };
  for (let n = 0; n < 2; n++)
    assert.equal(
      (await post("/api/sessions/" + sessionId + "/finish", finish)).status,
      200,
    );
  record("Idempotent session completion");
  const query =
    "const q={sessionId:" +
    JSON.stringify(sessionId) +
    "};JSON.stringify({sessions:db.evaluation_sessions.countDocuments(q),samples:db.behavior_samples.countDocuments(q),events:db.behavior_events.countDocuments(q),results:db.activity_results.countDocuments(q),summaries:db.session_summaries.countDocuments(q)})";
  const counts = JSON.parse(
    compose(
      "exec",
      "-T",
      "mongo",
      "mongosh",
      "--quiet",
      "mongodb://127.0.0.1:27017/" + database,
      "--eval",
      query,
    ).trim(),
  );
  assert.deepEqual(counts, {
    sessions: 1,
    samples: 1,
    events: 1,
    results: 3,
    summaries: 1,
  });
  report.counts = counts;
  record("Real MongoDB persistence without duplicate records");
  browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  browserPage = page;
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("requestfailed", (request) =>
    browserErrors.push(
      request.method() +
        " " +
        request.url() +
        " " +
        request.failure()?.errorText,
    ),
  );
  await page.goto(base);
  // Cold software rendering on shared Linux runners can take longer than 30s.
  // Require the real login and dashboard rather than accepting generic page text.
  await page
    .locator("#applicationLogin")
    .waitFor({ state: "visible", timeout: 60000 });
  record("Production login renders in Chromium");
  await page.locator("#loginUsername").fill("especialista");
  await page.locator("#loginPassword").fill(password);
  const submit = page.locator(".applicationLoginSubmit");
  await page.waitForFunction(
    () => !document.querySelector(".applicationLoginSubmit")?.disabled,
  );
  await submit.click();
  await page
    .locator("#specialistApp")
    .waitFor({ state: "visible", timeout: 60000 });
  record("Production login form opens specialist dashboard");
  const detail = await page.evaluate(async (id) => {
    const r = await fetch("/api/sessions/" + id, { credentials: "include" });
    return { status: r.status, body: await r.json() };
  }, sessionId);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.session.status, "finished");
  assert.equal(detail.body.session.summary.sampleCount, 1);
  assert.equal(detail.body.session.activityResults.length, 3);
  const cookies = await context.cookies();
  const specialist = cookies.find((c) => c.name === "neuroexplora_specialist");
  assert(specialist?.httpOnly && specialist.secure);
  record(
    "Production specialist authentication with Secure HttpOnly cookie on localhost",
  );
  assert.equal(
    await page.evaluate(async () => {
      await fetch("/api/auth/lock", { method: "POST", credentials: "include" });
      return (await fetch("/api/sessions", { credentials: "include" })).status;
    }),
    401,
  );
  record("Specialist lock revokes access");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.browserErrors = browserErrors;
  if (browserPage) {
    try {
      await browserPage.screenshot({
        path: "reports/docker-browser-failure.png",
      });
      fs.writeFileSync(
        "reports/docker-browser-failure.html",
        await browserPage.content(),
      );
    } catch {
      /* Preserve the original test failure. */
    }
  }
  report.error = String(error);
  process.exitCode = 1;
  console.error(String(error));
} finally {
  await browser?.close();
  try {
    compose("down", "--volumes", "--remove-orphans");
    report.cleanup = "passed";
  } catch (error) {
    report.cleanup = "failed";
    report.cleanupError = String(error);
    process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString();
  fs.closeSync(log);
  fs.mkdirSync("docs/testing/evidence", { recursive: true });
  fs.writeFileSync(
    "docs/testing/evidence/docker-validation.json",
    JSON.stringify(report, null, 2) + "\n",
  );
}
