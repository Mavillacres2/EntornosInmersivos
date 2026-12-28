import { defineConfig } from "@playwright/test";
export default defineConfig({
  globalTeardown: "./tests/e2e/teardown.ts",
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60000,
  reporter: [
    ["list"],
    ["html", { open: "never" }],
    ["junit", { outputFile: "reports/e2e.xml" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    launchOptions: {
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
    },
  },
  webServer: [
    {
      command:
        "node backend/node_modules/tsx/dist/cli.mjs backend/integration/e2e-server.ts",
      url: "http://127.0.0.1:3101/api/health",
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command:
        "npm --prefix frontend run dev -- --host 127.0.0.1 --port 4173 --strictPort",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
      timeout: 30000,
      env: { VITE_ANALYSIS_API_URL: "http://127.0.0.1:3101/api" },
    },
  ],
});
