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
      await page.getByRole("button", {name:"¡Vamos!",exact:true}).click({timeout:30000});
      const snapshot = () =>
        page.evaluate(() => (window as any).sceneTest.snapshot());
      const expectExploration = async (generation: number) => {
        // Escape rebuilds the whole scene. CI software rendering can keep the
        // first browser evaluation busy beyond Playwright's default five seconds.
        await expect.poll(snapshot, { timeout: 30000,
          message: "Escape debe reconstruir el escenario y permitir seguir explorando" })
          .toMatchObject({ generation, active: false, ready: false, checkpoint: true,
            scenes: 1, state: "ACTIVITY_EXPLORATION" });
      };
      expect((await snapshot()).checkpoint).toBe(true);
      expect((await snapshot()).active).toBe(false);
      await page.evaluate(() => (window as any).sceneTest.move(true));
      for (let i=0; i<2; i++) {
        await page.locator('.guideOverlay [data-action="written"]').click({timeout:30000});
        await page.locator('.guideOverlay [data-action="next"]').click();
      }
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
      const firstGeneration = (await snapshot()).generation;
      await page.keyboard.press("Escape");
      await expect(page.locator('.activityExit')).toHaveAttribute('data-warning','true');
      expect((await snapshot()).active).toBe(true);
      await page.keyboard.press("Escape");
      await expectExploration(firstGeneration + 1);
      const outsideFrame = await page.evaluate(() => (window as any).sceneTest.move(false));
      // Observe a real frame outside the trigger volume; a fixed sleep does not
      // guarantee that the checkpoint has rearmed on a slow rendering machine.
      await expect.poll(async () => (await snapshot()).renderedFrames, { timeout: 30000 })
        .toBeGreaterThan(outsideFrame);
      await page.evaluate(() => (window as any).sceneTest.move(true));
      for (let i=0; i<2; i++) {
        await page.locator('.guideOverlay [data-action="written"]').click({timeout:30000});
        await page.locator('.guideOverlay [data-action="next"]').click();
      }
      await expect
        .poll(async () => (await snapshot()).ready, { timeout: 60000 })
        .toBe(true);
      expect((await snapshot()).generation).toBe(firstGeneration + 1);
      expect(
        (await snapshot()).events.some(
          (e: any) => e.reason === "checkpoint-exit",
        ),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.locator('.activityExit')).toHaveAttribute('data-warning','true');
      expect((await snapshot()).active).toBe(true);
      await page.keyboard.press("Escape");
      await expectExploration(firstGeneration + 2);
      expect((await snapshot()).events.filter((event: { reason?: string }) => event.reason === "checkpoint-exit"))
        .toHaveLength(2);
    },
  );
