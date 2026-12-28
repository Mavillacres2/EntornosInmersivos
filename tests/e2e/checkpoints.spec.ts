import { test, expect } from "@playwright/test";
for (const scenario of ["classroom", "space-station", "interactive-museum"])
  test(
    "Escenario real: checkpoint, Escape y reentrada — " + scenario,
    async ({ page }) => {
      test.setTimeout(120000);
      await page.goto("/e2e/scenes.html?scenario=" + scenario);
      await page.waitForFunction(() => Boolean((window as any).sceneTest));
      await page.locator(".hostSkip").click();
      await page
        .getByRole("button", {
          name:
            scenario === "classroom"
              ? "Entrar al aula"
              : scenario === "space-station"
                ? "Viajar a la estación"
                : "Descubrir el museo",
          exact: true,
        })
        .click();
      const snapshot = () =>
        page.evaluate(() => (window as any).sceneTest.snapshot());
      expect((await snapshot()).checkpoint).toBe(true);
      expect((await snapshot()).active).toBe(false);
      await page.evaluate(() => (window as any).sceneTest.move(true));
      await expect
        .poll(async () => (await snapshot()).ready, { timeout: 60000 })
        .toBe(true);
      expect((await snapshot()).active).toBe(true);
      if (scenario !== "interactive-museum") {
        const presentation = () => page.evaluate(() => (window as any).sceneTest.presentation());
        const assertReadablePanel = async () => {
          const panel = await presentation();
          expect(panel.right - panel.left).toBeGreaterThan(0.75);
          expect(panel.left).toBeGreaterThan(0);
          expect(panel.right).toBeLessThan(1);
          expect(panel.top).toBeGreaterThan(0);
          expect(panel.bottom).toBeLessThan(1);
          expect(panel.unlit).toBe(true);
          expect(panel.texture.width).toBeGreaterThanOrEqual(2048);
        };
        await assertReadablePanel();
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.waitForFunction(() => document.querySelector("canvas")!.width === 1024);
        await assertReadablePanel();
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.waitForFunction(() => document.querySelector("canvas")!.width === 1280);
        await assertReadablePanel();
      }
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await snapshot()).active).toBe(false);
      await page.evaluate(() => (window as any).sceneTest.move(false));
      // Allow the normal render loop to rearm after exiting the physical trigger volume.
      await page.waitForTimeout(250);
      await page.evaluate(() => (window as any).sceneTest.move(true));
      await expect
        .poll(async () => (await snapshot()).ready, { timeout: 60000 })
        .toBe(true);
      expect(
        (await snapshot()).events.some(
          (e: any) => e.reason === "checkpoint-exit",
        ),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await snapshot()).active).toBe(false);
    },
  );
