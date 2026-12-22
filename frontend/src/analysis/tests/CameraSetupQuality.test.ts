import { describe, expect, it } from "vitest";
import { EvaluationSetupView } from "../ui/EvaluationSetupView";
import type { PhysicalCameraManagerStatus } from "../cameras/CameraTypes";
import type { EvaluationSetupHandlers } from "../ui/EvaluationSetupView";

function status(fullActive = true): PhysicalCameraManagerStatus {
  return { permissionGranted: true, devices: [],
    upperBody: { role: "upper-body", selectedDeviceId: "cam1", streamActive: true, state: "streaming", error: null },
    fullBody: { role: "full-body", selectedDeviceId: "cam2", streamActive: fullActive, state: fullActive ? "streaming" : "error", error: null } };
}

describe("preparación con dos cámaras", () => {
  it("no habilita calibrar con CAM2 seleccionada pero sin encuadre válido", () => {
    const view = new EvaluationSetupView({} as EvaluationSetupHandlers);
    const calibrate = { disabled: false }, continueButton = { disabled: false };
    Object.assign(view, { calibrateButton: calibrate, continueButton });
    view.updateCameraStatus(status());
    view.showQualityReport({ upperBody: { adequate: true, quality: "good", message: "ok" }, fullBody: { adequate: false, quality: "low", message: "feet missing" } });
    view.setBusy(false);
    expect(calibrate.disabled).toBe(true);
    expect(continueButton.disabled).toBe(true);
  });

  it("invalida la preparación si se pierde CAM2 y permite elegir explícitamente una sola cámara", () => {
    const view = new EvaluationSetupView({} as EvaluationSetupHandlers);
    const continueButton = { disabled: true };
    Object.assign(view, { continueButton });
    const good = { adequate: true, quality: "good" as const, message: "ok" };
    view.updateCameraStatus(status());
    view.showQualityReport({ upperBody: good, fullBody: good });
    view.setCalibrated();
    expect(continueButton.disabled).toBe(false);
    view.updateCameraStatus(status(false));
    expect(continueButton.disabled).toBe(true);
    const single = status(false);
    single.fullBody.selectedDeviceId = null;
    view.updateCameraStatus(single);
    view.showQualityReport({ upperBody: good, fullBody: { ...good, adequate: false } });
    view.setCalibrated();
    expect(continueButton.disabled).toBe(false);
  });
});
