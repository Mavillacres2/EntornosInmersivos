import { describe, expect, it } from "vitest";
import { HeadCalibrationCollector } from "../features/HeadCalibrationCollector";

describe("calibración con muestras nuevas y estables", () => {
  it("acepta una posición estable durante casi toda la ventana", () => {
    const collector = new HeadCalibrationCollector();
    for (let i = 0; i < 24; i++) collector.add({ yaw: 2 + (i % 2) * 0.3, pitch: -3, roll: 1 }, i * 125);
    const result = collector.finish(3000, 24);
    expect(result).toMatchObject({ baselinePitch: -3, sampleCount: 24 });
    expect(result.baselineYaw).toBeCloseTo(2.15);
  });

  it("rechaza repeticiones del mismo instante, pocos datos y detección intermitente", () => {
    const collector = new HeadCalibrationCollector();
    for (let i = 0; i < 24; i++) collector.add({ yaw: 0, pitch: 0, roll: 0 }, 0);
    expect(() => collector.finish(3000, 24)).toThrow("suficientes");
    const intermittent = new HeadCalibrationCollector();
    for (let i = 0; i < 10; i++) intermittent.add({ yaw: 0, pitch: 0, roll: 0 }, i * 300);
    expect(() => intermittent.finish(3000, 24)).toThrow("suficientes");
  });

  it("rechaza movimiento sostenido aunque el rostro siempre se detecte", () => {
    const collector = new HeadCalibrationCollector();
    for (let i = 0; i < 24; i++) collector.add({ yaw: -15 + i * 1.5, pitch: 0, roll: 0 }, i * 125);
    expect(() => collector.finish(3000, 24)).toThrow("cabeza se movió");
  });

  it("rechaza huecos prolongados y muestras que solo cubren el comienzo", () => {
    const collector = new HeadCalibrationCollector();
    for (let i = 0; i < 12; i++) collector.add({ yaw: 0, pitch: 0, roll: 0 }, i < 6 ? i * 100 : 2200 + i * 100);
    expect(() => collector.finish(3000, 12)).toThrow("continuas");
    const short = new HeadCalibrationCollector();
    for (let i = 0; i < 6; i++) short.add({ yaw: 0, pitch: 0, roll: 0 }, i * 100);
    expect(() => short.finish(3000, 6)).toThrow("continuas");
  });

  it("no confunde el cruce de 180 grados con un giro brusco", () => {
    const collector = new HeadCalibrationCollector();
    for (let i = 0; i < 24; i++) collector.add({ yaw: i % 2 ? -179.5 : 179.5, pitch: 0, roll: 0 }, i * 125);
    expect(Math.abs(collector.finish(3000, 24).baselineYaw)).toBe(180);
  });
});
