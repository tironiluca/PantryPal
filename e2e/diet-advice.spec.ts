import AxeBuilder from '@axe-core/playwright';
import { Page } from '@playwright/test';
import { test, expect, settle } from './fixtures';
import { seedRemote } from './seed';

async function noSeriousIssue(page: Page): Promise<void> {
  const axe = await new AxeBuilder({ page }).include('main').analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
}

test('diet advice on a phone, in Italian, appears with the first goals and is about one serving', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await seedRemote(page);
  // 200 g for a recipe that makes 2: 100 g of pasta each.
  const pasta = rows['ingredients'].find(row => row['id'] === 'seed-ing-pasta')!;
  Object.assign(pasta, { energy_kcal: 1351, protein_g: 113.5, carbs_g: 171.5, fat_g: 111.5 });

  await page.goto('/home/settings');
  await expect(page.getByRole('button', { name: /last synced/i })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('combobox', { name: /language/i }).click();
  await page.getByRole('option', { name: 'Italiano' }).click();
  await expect(page.getByRole('combobox', { name: /lingua/i })).toBeVisible();
  await page.waitForTimeout(500); // Local writes reach the disk in batches.

  await page.goto('/home/nutrition');
  await page
    .getByRole('button', { name: /imposta/i })
    .first()
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('progressbar', { name: 'Proteine' })).toBeVisible();
  await settle(page);
  await noSeriousIssue(page);
  await page.getByRole('tab', { name: 'Consigli' }).click();

  const card = page.locator('.recipe-card').filter({ hasText: 'Tomato pasta' });
  await expect(card).toContainText('a porzione');
  await expect(card.locator('.recipe-nutrition')).toContainText(/1\.?351 kcal/);
  await settle(page);

  const outside = await card.locator('.recipe-nutrition span').evaluateAll(spans => {
    const right = spans[0].closest('.recipe-card')!.getBoundingClientRect().right;
    return spans.filter(
      span => span.getBoundingClientRect().right > right || span.scrollWidth > span.clientWidth + 1
    ).length;
  });
  expect(outside).toBe(0);
  await noSeriousIssue(page);
});
