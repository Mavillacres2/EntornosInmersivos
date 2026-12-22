import { ANALYSIS_CONFIG, VISION_CONFIG } from "./AnalysisConfig";
import { DEFAULT_GO_NO_GO_SESSION_CONFIG } from "../../activities/GoNoGoTypes";
import { DEFAULT_CPT_SESSION_CONFIG } from "../../activities/CPTTypes";
import { DEFAULT_VISUAL_DISCRIMINATION_CONFIG } from "../../activities/visual-discrimination/VisualDiscriminationConfig";
// Snapshot records the actual configuration without changing any measurement.
export function getEvaluationProvenance() {
  const build =
    typeof __APP_BUILD__ === "undefined"
      ? {
          version: "0.1.0",
          commit: "test-or-unknown",
          dirty: true,
          builtAt: "unknown",
          mediaPipeVersion: "unknown",
        }
      : __APP_BUILD__;
  const { apiBaseUrl: _api, debug: _debug, ...analysis } = ANALYSIS_CONFIG;
  return {
    ...build,
    configuration: JSON.parse(
      JSON.stringify({
        analysis,
        vision: VISION_CONFIG,
        protocols: {
          goNoGo: DEFAULT_GO_NO_GO_SESSION_CONFIG,
          cpt: DEFAULT_CPT_SESSION_CONFIG,
          visualDiscrimination: DEFAULT_VISUAL_DISCRIMINATION_CONFIG,
        },
      }),
    ),
    protocolSourceCommit: build.commit,
  };
}
