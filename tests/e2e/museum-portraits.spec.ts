import { test, expect } from "@playwright/test";

test("Museo: cada trío conserva dos retratos idénticos y uno distinto", async ({ page }) => {
  await page.goto("/e2e/harness.html");
  const failures = await page.evaluate(async () => {
    const folder = "/src/activities/visual-discrimination/";
    const { VisualDiscriminationController } = await import(folder + "VisualDiscriminationController.ts");
    const { FaceStimulusGenerator } = await import(folder + "FaceStimulusGenerator.ts");
    const generator = new FaceStimulusGenerator();
    const painter = Object.create(VisualDiscriminationController.prototype);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 416;
    const ctx = canvas.getContext("2d")!;
    const failures = [];
    for (let seed = 1; seed <= 48; seed++) {
      const index = seed % 3;
      const set = generator.generateFaceSet(seed, index, ["easy", "medium", "hard"][Math.floor((seed-1)/16)]);
      painter.currentFaceSet = set;
      const images = set.faces.map((face: unknown) => {
        ctx.clearRect(0, 0, 416, 416);
        painter.drawFace(ctx, face, 208, 208);
        return canvas.toDataURL();
      });
      if (images[index] === images[(index+1)%3] || images[(index+1)%3] !== images[(index+2)%3]) failures.push(seed);
    }
    return failures;
  });
  expect(failures).toEqual([]);
});

test("Exploración: se pueden decodificar los tres ambientes", async ({ page }) => {
  await page.goto("/e2e/harness.html");
  const durations = await page.evaluate(async () => {
    const context = new OfflineAudioContext(1, 1, 24000);
    return Promise.all(["ambient/aula-ambiente.mp3", "space/ambient/station-hum.mp3", "ambient/museum-gallery.wav"].map(async path => {
      const response = await fetch("/assets/audio/" + path);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      return buffer.getChannelData(0).some(value => Math.abs(value) > 0.001) ? buffer.duration : 0;
    }));
  });
  expect(durations.every(duration => duration > 1)).toBe(true);
});
