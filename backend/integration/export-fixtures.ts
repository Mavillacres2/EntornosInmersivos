import { writeFileSync } from "node:fs";
import { createSample } from "./fixtures.js";
writeFileSync(
  new URL("../../frontend/e2e/features.json", import.meta.url),
  JSON.stringify(createSample("01", 100, 2, true), null, 2) + "\n",
);
