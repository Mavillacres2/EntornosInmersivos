import fs from "node:fs";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
const root = process.cwd();
fs.mkdirSync("reports", { recursive: true });
fs.mkdirSync("docs/testing/evidence", { recursive: true });
const npmCli = process.env.npm_execpath;
if (!npmCli) throw Error("Ejecutar mediante npm run verify:local");
const jobs = [
  ["config", ["run", "test:config"]],
  [
    "frontend-tests",
    [
      "--prefix",
      "frontend",
      "test",
      "--",
      "--reporter=default",
      "--reporter=junit",
      "--outputFile=reports/vitest.xml",
    ],
  ],
  ["frontend-typecheck", ["--prefix", "frontend", "run", "typecheck"]],
  ["frontend-build", ["--prefix", "frontend", "run", "build"]],
  ["backend-tests", ["--prefix", "backend", "test"]],
  ["backend-typecheck", ["--prefix", "backend", "run", "typecheck"]],
  ["backend-build", ["--prefix", "backend", "run", "build"]],
  ["mongo-integration", ["--prefix", "backend", "run", "test:integration"]],
  ["playwright", ["run", "test:e2e"]],
];
const report = {
  startedAt: new Date().toISOString(),
  node: process.version,
  baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  workingTree: "uncommitted implementation",
  checks: [],
};
let failed = false;
for (const [name, args] of jobs) {
  console.log("Verificando " + name + "...");
  const started = Date.now();
  const r = spawnSync(process.execPath, [npmCli, ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 40 * 1024 * 1024,
  });
  const output = (r.stdout ?? "") + (r.stderr ?? "");
  fs.writeFileSync(path.join("reports", name + ".log"), output);
  report.checks.push({
    name,
    command: "npm " + args.join(" "),
    status: r.status === 0 ? "passed" : "failed",
    exitCode: r.status,
    durationMs: Date.now() - started,
    evidence: "reports/" + name + ".log",
  });
  if (r.status !== 0) {
    failed = true;
    console.error(output.slice(-6000));
  }
  console.log(name + ": " + (r.status === 0 ? "aprobado" : "FALLÓ"));
}
const docker = spawnSync("docker", ["version"], { encoding: "utf8" });
report.checks.push({
  name: "docker-build-and-compose",
  status: docker.error?.code === "ENOENT" ? "blocked" : "not-run",
  reason:
    "Se requiere validación independiente con Docker; ver despliegue.md. No contar YAML como build.",
});
report.finishedAt = new Date().toISOString();
fs.writeFileSync(
  "docs/testing/evidence/local-validation.json",
  JSON.stringify(report, null, 2) + "\n",
);
process.exitCode = failed ? 1 : 0;
