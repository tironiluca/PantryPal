import { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// U8: a list card's title is its button, and the button's hit area covers the
// card, so a click on a chip or on the card's padding still opens it.

async function expectOpens(page: Page, click: () => Promise<void>) {
  await click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

for (const [label, use] of [
  ['desktop', { viewport: { width: 1280, height: 800 }, hasTouch: false }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true }],
] as const) {
  test.describe(`card hit area (${label})`, () => {
    test.use(use);

    for (const [path, name, chip] of [
      ['/home/inventory', 'Tomatoes', /pcs|pieces/],
      ['/home/ingredients', 'Milk', 'Dairy'],
      ['/home/recipes', 'Tomato pasta', /ingredients/i],
    ] as const) {
      test(`a click on a chip or the padding of the ${name} card on ${path} opens it`, async ({ authenticatedPage: page }) => {
        await openSeeded(page, path);
        await page.goto(path);
        const card = page.locator('.list-card').filter({ hasText: name });
        await expect(card).toBeVisible();

        // Real clicks at a point, like a user's: the chip itself is under the card's button layer.
        const clickAt = async (box: { x: number; y: number; width: number; height: number } | null, dx?: number, dy?: number) => {
          if (!box) throw new Error('not on screen');
          const x = box.x + (dx ?? box.width / 2);
          const y = box.y + (dy ?? box.height / 2);
          if (use.hasTouch) await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
        };
        const chipBox = await card.locator('mat-chip').filter({ hasText: chip }).first().boundingBox();
        await expectOpens(page, () => clickAt(chipBox));
        await expectOpens(page, async () => clickAt(await card.boundingBox(), 6, 6));
      });
    }
  });
}
