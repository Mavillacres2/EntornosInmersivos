import express from "express";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { MongoDatabase } from "../src/database/MongoDatabase.js";
import { AnalysisRepository } from "../src/repositories/AnalysisRepository.js";
import { AnalysisService } from "../src/services/AnalysisService.js";
import { passwordHash } from "../src/middleware/SpecialistAuth.js";
const config = {
  port: 3101,
  mongodbUri: process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
  mongodbDbName: "entornos_e2e_" + randomUUID().replaceAll("-", ""),
  corsOrigins: ["http://127.0.0.1:4173"],
  maxBatchSize: 50,
  mongodbConnectTimeoutMs: 1500,
  production: false,
  specialistPasswordHash: await passwordHash("synthetic-e2e-password"),
};
const database = new MongoDatabase(config);
const repo = new AnalysisRepository(database);
await repo.initializeIndexes();
// This endpoint exists only in this isolated test server, never in src/server.ts.
const application = express();
application.post("/__test-cleanup", async (_request, response, next) => {
  try {
    await (await database.connect()).dropDatabase();
    response.json({ cleaned: true });
  } catch (error) {
    next(error);
  }
});
application.use(createApp(config, database, new AnalysisService(repo)));
const server = application.listen(3101, "127.0.0.1");
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    server.close(() => {
      void database
        .connect()
        .then((db) => db.dropDatabase())
        .finally(() => database.close())
        .finally(() => process.exit(0));
    });
  });
