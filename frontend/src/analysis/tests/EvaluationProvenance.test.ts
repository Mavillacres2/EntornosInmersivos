import { describe, it, expect } from "vitest";
import { getEvaluationProvenance } from "../config/EvaluationProvenance";
import { ANALYSIS_CONFIG } from "../config/AnalysisConfig";
describe("evaluation provenance", () => {
  it("registra configuración sin incluir dirección de API ni afectar el procesamiento", () => {
    const before = JSON.stringify(ANALYSIS_CONFIG);
    const p = getEvaluationProvenance();
    expect(p.configuration.analysis.apiBaseUrl).toBeUndefined();
    expect(p.configuration.analysis.mediaPipe.faceModelUrl).toContain(
      "/float16/1/",
    );
    p.configuration.analysis.camera.idealWidth = 1;
    expect(JSON.stringify(ANALYSIS_CONFIG)).toBe(before);
  });
});
