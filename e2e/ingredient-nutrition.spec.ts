import AxeBuilder from '@axe-core/playwright';
import { test, expect, settle } from './fixtures';
import { openSeeded } from './seed';

// The form used to close as if it had saved, without creating the ingredient.
test('a new ingredient keeps the nutrition chosen before it was saved, by keyboard', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSeeded(page, '/home/ingredients');
  await page.route('https://world.openfoodfacts.org/cgi/search.pl**', route =>
    route.fulfill({
      json: {
        products: [
          {
            product_name: 'Rolled oats',
            nutriments: { 'energy-kcal_100g': 370, proteins_100g: 13 },
          },
        ],
      },
    })
  );

  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add Ingredient' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Oats');
  await page.getByRole('button', { name: /nutrition/i }).click();

  const dialog = page.getByRole('dialog', { name: /nutrition.*oats/i });
  await dialog.getByRole('button', { name: 'Search' }).press('Enter');
  const result = dialog.getByRole('button', { name: /Rolled oats/ });
  await result.focus();
  await settle(page);
  const axe = await new AxeBuilder({ page }).include('pp-nutrition-edit-dialog').analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  await result.press('Enter');
  await expect(dialog.locator('.selected-preview')).toContainText('370 kcal');
  // Still a new one, though the nutrition form already gave it an id.
  await expect(
    page.getByRole('heading', { name: 'Add Ingredient', includeHidden: true })
  ).toBeAttached();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.list-card').filter({ hasText: 'Oats' })).toBeVisible();
  await page.waitForTimeout(500); // the write to disk is batched
  await page.reload();
  await page
    .locator('.list-card')
    .filter({ hasText: 'Oats' })
    .getByRole('button', { name: 'Oats', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText('370');

  // Typed by hand: this tab had no working Save.
  await page.getByRole('button', { name: /nutrition/i }).click();
  await dialog.getByRole('tab', { name: 'Manual' }).click();
  await dialog.getByRole('spinbutton', { name: /kcal/ }).fill('389');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('dialog')).toContainText('389');
});
