import fs from "node:fs";
import assert from "node:assert/strict";
import YAML from "yaml";
const version = fs.readFileSync("VERSION", "utf8").trim();
assert.match(version, /^\d+\.\d+\.\d+$/);
for (const directory of [".", "frontend", "backend"])
  for (const file of ["package.json", "package-lock.json"]) {
    const p = JSON.parse(fs.readFileSync(directory + "/" + file, "utf8"));
    assert.equal(p.version, version);
    if (p.packages) assert.equal(p.packages[""].version, version);
  }
for (const file of [
  ".github/workflows/ci.yml",
  ".github/workflows/cd.yml",
  "docker-compose.yml",
]) {
  const document = YAML.parseDocument(fs.readFileSync(file, "utf8"));
  assert.deepEqual(document.errors, [], file);
}
const ci = YAML.parse(fs.readFileSync(".github/workflows/ci.yml", "utf8"));
assert(ci.on.push === null && ci.on.pull_request === null);
assert.equal(ci.jobs["ci-required"].if, "always()");
const compose = YAML.parse(fs.readFileSync("docker-compose.yml", "utf8"));
assert(!compose.services.mongo.ports);
assert(!compose.services.backend.ports);
assert.equal(compose.networks.persistence.internal, true);
console.log(
  "Versiones y sintaxis YAML verificadas. Esto no sustituye docker compose config ni GitHub Actions.",
);
