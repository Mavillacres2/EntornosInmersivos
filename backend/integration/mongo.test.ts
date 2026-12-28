import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { MongoDatabase } from "../src/database/MongoDatabase.js";
import { AnalysisRepository } from "../src/repositories/AnalysisRepository.js";
import { AnalysisService } from "../src/services/AnalysisService.js";
import { createApp } from "../src/app.js";
import { passwordHash } from "../src/middleware/SpecialistAuth.js";
import { createSample, createEvent, sessionId } from "./fixtures.js";

test("Mongo real: API, persistencia, idempotencia, finalización y reconexión", async (t) => {
  const config = {
    port: 0,
    mongodbUri: process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
    mongodbDbName: "entornos_test_" + randomUUID().replaceAll("-", ""),
    corsOrigins: [],
    maxBatchSize: 50,
    mongodbConnectTimeoutMs: 1500,
    production: false,
    specialistPasswordHash: await passwordHash("synthetic-test-password"),
  };
  const database = new MongoDatabase(config);
  assert.equal(
    await database.ping(),
    true,
    "MongoDB real obligatorio; no se omite esta prueba",
  );
  const repository = new AnalysisRepository(database);
  await repository.initializeIndexes();
  const server = createApp(
    config,
    database,
    new AnalysisService(repository),
  ).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
    await (await database.connect()).dropDatabase();
    await database.close();
  });
  const base =
    "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api";
  const post = (p: string, body: unknown) =>
    fetch(base + p, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const provenance = {
    version: "0.1.0",
    commit: "synthetic",
    dirty: true,
    builtAt: "test",
    mediaPipeVersion: "synthetic",
    protocolSourceCommit: "synthetic",
    configuration: { synthetic: true },
  };
  const session = {
    sessionId,
    participantCode: "SYNTHETIC_ONLY",
    startedAt: new Date(0).toISOString(),
    cameraConfiguration: {
      upperBodyCameraConfigured: true,
      fullBodyCameraConfigured: true,
    },
    provenance,
  };
  assert.equal((await post("/sessions", session)).status, 201);
  assert.equal(
    (
      await post("/sessions", {
        ...session,
        provenance: { ...provenance, version: "9.9.9" },
      })
    ).status,
    201,
  );
  assert.equal((await fetch(base + "/sessions")).status, 401);
  assert.equal(
    (
      await post("/sessions/" + sessionId + "/finish", {
        finishedAt: new Date().toISOString(),
        scenariosCompleted: [],
      })
    ).status,
    409,
  );
  const sample = createSample("01", 100, 2, true),
    event = createEvent("01", 100, "RETURN_TO_TASK", { latencyMs: 50 });
  for (let n = 0; n < 2; n++) {
    assert.equal(
      (
        await post("/sessions/" + sessionId + "/behavior/batch", {
          samples: [sample],
        })
      ).status,
      202,
    );
    assert.equal(
      (
        await post("/sessions/" + sessionId + "/events/batch", {
          events: [event],
        })
      ).status,
      202,
    );
  }
  const db = await database.connect();
  assert.equal(
    await db.collection("behavior_samples").countDocuments({ sessionId }),
    1,
  );
  assert.equal(
    await db.collection("behavior_events").countDocuments({ sessionId }),
    1,
  );
  assert.equal(
    (await db.collection("evaluation_sessions").findOne({ sessionId }))
      ?.provenance.version,
    "0.1.0",
  );
  for (const [scenarioId, activityId] of [
    ["classroom", "go-no-go"],
    ["space-station", "cpt"],
    ["interactive-museum", "visual-discrimination"],
  ]) {
    const result = {
      resultId: randomUUID(),
      scenarioId,
      activityId,
      completedAt: new Date().toISOString(),
      result: { synthetic: true, totalTrials: 4 },
    };
    for (let n = 0; n < 2; n++)
      assert.equal(
        (await post("/sessions/" + sessionId + "/activity-results", result))
          .status,
        202,
      );
  }
  assert.equal(
    await db.collection("activity_results").countDocuments({ sessionId }),
    3,
  );
  await database.close(); // exercise the production reconnect path, not a mocked repository
  assert.equal((await fetch(base + "/health")).status, 200);
  const finish = {
    finishedAt: new Date().toISOString(),
    scenariosCompleted: [],
  };
  for (let n = 0; n < 2; n++)
    assert.equal(
      (await post("/sessions/" + sessionId + "/finish", finish)).status,
      200,
    );
  const login = await post("/auth/login", { username: "especialista", password: "synthetic-test-password",
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const response = await fetch(base + "/sessions/" + sessionId, {
    headers: { cookie },
  });
  assert.equal(response.status, 200);
  const result = (await response.json()) as {
    session: { status: string; summary: { sampleCount: number } };
  };
  assert.equal(result.session.status, "finished");
  assert.equal(result.session.summary.sampleCount, 1);
  const reopened = await database.connect();
  assert.equal(
    await reopened
      .collection("session_summaries")
      .countDocuments({ sessionId }),
    1,
  );
  assert.equal(
    (
      await post("/sessions/" + sessionId + "/behavior/batch", {
        samples: [{ ...sample, image: "data:image/png;base64,TEST" }],
      })
    ).status,
    400,
  );
});

test("Mongo inaccesible: health degradado y escritura rechazada, sin éxito ficticio", async (t) => {
  const config = {
    port: 0,
    mongodbUri: "mongodb://127.0.0.1:1",
    mongodbDbName: "entornos_test_unreachable",
    corsOrigins: [],
    maxBatchSize: 50,
    mongodbConnectTimeoutMs: 100,
    production: false,
  };
  const database = new MongoDatabase(config);
  const server = createApp(
    config,
    database,
    new AnalysisService(new AnalysisRepository(database)),
  ).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await database.close();
  });
  const base =
    "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api";
  assert.equal((await fetch(base + "/health")).status, 503);
  const response = await fetch(base + "/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sessionId,
      participantCode: "SYNTHETIC",
      startedAt: new Date().toISOString(),
      cameraConfiguration: {
        upperBodyCameraConfigured: true,
        fullBodyCameraConfigured: false,
      },
    }),
  });
  assert.equal(response.status, 500); // Existing API contract: database write failure is HTTP 500.
});
