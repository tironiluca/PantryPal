import AxeBuilder from '@axe-core/playwright';
import { Page } from '@playwright/test';
import { test, expect, settle } from './fixtures';
import { seedRemote } from './seed';

// What was eaten goes in the nutrition log from the cooking dialog (F10).

async function noSeriousIssue(page: Page, part: string): Promise<void> {
  await settle(page);
  const axe = await new AxeBuilder({ page }).include(part).analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
}

async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await seedRemote(page);
  const set = (id: string, nutrition: Record<string, number>) =>
    Object.assign(
      rows['ingredients'].find(row => row['id'] === id)!,
      nutrition
    );
  // 200 g of each, for 2 servings of pasta and 4 of pudding. Tomatoes come in pieces, milk has no data.
  set('seed-ing-pasta', { energy_kcal: 350, protein_g: 12, carbs_g: 70, fat_g: 2 });
  set('seed-ing-rice', { energy_kcal: 360, protein_g: 7, carbs_g: 80, fat_g: 1 });
  await page.goto('/home/settings');
  await expect(page.getByRole('button', { name: /last synced/i })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500); // Local writes reach the disk in batches.
  await page.goto(path);
}

const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name });

test('cooking a recipe logs what I ate of it, and a wrong entry can be removed', async ({
  authenticatedPage: page,
}) => {
  await open(page, '/home/nutrition');
  const log = page.locator('pp-nutrition-log');
  await expect(log).toContainText('Nothing logged today');

  await nav(page, 'Recipes').click();
  await page.getByRole('button', { name: 'Cook Tomato pasta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tomato pasta' });
  await expect(dialog.getByRole('button', { name: 'Only log the meal' })).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: 'Log what I ate' }).check();
  await expect(dialog.locator('.portion')).toContainText('1 serving');
  await expect(dialog.locator('.total')).toContainText('350 kcal');
  await expect(dialog.locator('.log')).toContainText('Not counted: Tomatoes');
  await dialog.getByRole('button', { name: 'I ate more' }).click();
  await expect(dialog.locator('.total')).toContainText('525 kcal');
  await dialog.getByRole('radio', { name: 'Lunch' }).click();
  await noSeriousIssue(page, 'pp-cook-dialog');
  await dialog.getByRole('button', { name: 'Take from inventory' }).click();
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(500); // Local writes reach the disk in batches.

  await page.goto('/home/nutrition');
  await expect(log.locator('li')).toHaveText(/Tomato pasta\s*Lunch ·\s*1\.5 servings\s*· 525 kcal/);
  await noSeriousIssue(page, 'main');
  const icons = await page
    .locator('.nutrient-item mat-icon')
    .evaluateAll(all => all.map(icon => icon.getBoundingClientRect().width));
  expect(icons).toEqual([24, 24, 24]); // Not squeezed by the amount next to it.

  const calories = page.locator('.stat-card').filter({ hasText: 'Calories' });
  await expect(calories).toContainText('525');
  await log.getByRole('button', { name: 'Remove Tomato pasta from the log' }).click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(log).toContainText('Nothing logged today');
  // The totals follow without a reload.
  await expect(calories).not.toContainText('525');
  await expect(calories).toContainText(/\b0\s*kcal/);
});

test('a completed meal is logged once, and taken out when it is not complete after all', async ({
  authenticatedPage: page,
}) => {
  await open(page, '/home/meal-plan');
  const meal = page.locator('.agenda-meal-card').filter({ hasText: 'Rice pudding' }).first();
  const dialog = page.getByRole('dialog', { name: 'Rice pudding' });
  const complete = async () => {
    await meal.getByRole('button', { name: 'Mark Complete' }).click();
    await dialog.getByRole('checkbox', { name: 'Log what I ate' }).check();
    await expect(dialog.locator('.log')).toContainText('Logged as');
    await dialog.getByRole('button', { name: 'Mark Complete' }).click();
    await expect(dialog).toBeHidden();
  };

  await complete();
  await expect(page.getByText('Marked as complete. Meal logged')).toBeVisible();
  await meal.getByRole('button', { name: 'Mark Incomplete' }).click();
  await expect(page.getByText('taken out of your nutrition log')).toBeVisible();
  await complete();
  await page.waitForTimeout(500); // Local writes reach the disk in batches.

  await page.goto('/home/nutrition');
  await expect(page.locator('pp-nutrition-log li')).toHaveCount(1);
  // 200 g of rice for 4 people, and one of them ate.
  await expect(page.locator('pp-nutrition-log li')).toContainText(
    /Rice pudding\s*Dinner ·\s*1 serving\s*· 180 kcal/
  );
});
