import { defineConfig } from "vite";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
function git(...args: string[]): string {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}
const version = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
).version;
const verifiedCommit = /^[0-9a-f]{40}$/.test(process.env.BUILD_COMMIT ?? "");
const info = {
  version,
  commit: process.env.BUILD_COMMIT ?? git("rev-parse", "HEAD"),
  dirty: verifiedCommit ? false : git("status", "--porcelain") !== "",
  builtAt: new Date().toISOString(),
  mediaPipeVersion: JSON.parse(
    readFileSync(new URL("./package-lock.json", import.meta.url), "utf8"),
  ).packages["node_modules/@mediapipe/tasks-vision"].version,
};
export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(info) },
  plugins: [
    {
      name: "build-provenance",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "build-info.json",
          source: JSON.stringify(info, null, 2),
        });
      },
    },
  ],
});
