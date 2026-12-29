import { test, expect } from "@playwright/test";

test("Museo: solo registra imágenes renderizadas y audio iniciado durante el ensayo", async ({ page }) => {
  await page.goto("/e2e/harness.html");
  await page.locator("body").click();
  const r = await page.evaluate(async () => {
    const path = "/e2e/museumCues.ts";
    return (await import(path)).probeMuseum();
  });
  expect(r.pending).toMatchObject({distractorActive:false, plannedOnsetOffsetMs:50, actualOnsetOffsetMs:null});
  expect(r.cancelled).toBe(0);
  expect(r.beforeRender.distractorActive).toBe(false);
  expect(r.visual.distractorId).toBe("sideScreenGlow");
  expect(r.auditory.distractorId).toBe("distantConversation");
  expect(r.combined.distractorType).toBe("combined");
  expect(r.muted.distractorActive).toBe(false);
  expect(r.partial.distractorActive).toBe(false);
  expect(r.replay).toHaveLength(12);
  for (const channel of ["visual", "auditory", "combined"]) {
    expect(r.replay.filter((row: unknown[]) => row[0] === channel)).toHaveLength(4);
  }
  for (const [planned, actual, delay, onset] of r.replay) {
    expect(actual).toBe(planned);
    expect(delay).toBeGreaterThanOrEqual(100);
    expect(delay).toBeLessThanOrEqual(180);
    expect(onset).not.toBeNull();
  }
  expect(r.events).toEqual(["visual","auditory","combined"]);
});
