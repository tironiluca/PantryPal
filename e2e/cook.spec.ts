import AxeBuilder from '@axe-core/playwright';
import { test, expect, settle } from './fixtures';
import { keepPushes, openSeeded } from './seed';

// F10 (IMPLEMENTATION_PLAN.md): scale a recipe, see what it takes from the inventory, and take it.

test('"Cook" scales a recipe and takes what it needs from the inventory', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await openSeeded(page, '/home/recipes');
  await keepPushes(page, rows, 'inventory');

  // It needs 2 l of milk and there is 1 l. It used to say "Ready to cook!", because there was some.
  const pudding = page.locator('.list-card').filter({ hasText: 'Rice pudding' });
  await expect(pudding).not.toContainText('Ready to cook');
  const pasta = page.locator('.list-card').filter({ hasText: 'Tomato pasta' });
  await expect(pasta).toContainText('Ready to cook');

  await pasta.getByRole('button', { name: 'Cook Tomato pasta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tomato pasta' });
  const line = dialog.locator('ul li').filter({ hasText: 'Pasta' });
  await expect(dialog.locator('.amount')).toContainText('2 servings');
  await expect(line).toContainText('200 g Pasta');
  await expect(line).toContainText('You have 500 g, 300 g will be left');

  await dialog.getByRole('button', { name: 'More' }).click();
  await expect(dialog.locator('.amount')).toContainText('3 servings');
  await expect(line).toContainText('300 g Pasta');
  await settle(page);
  const axe = await new AxeBuilder({ page }).include('pp-cook-dialog').analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  await dialog.getByRole('button', { name: 'Take from inventory' }).click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Inventory' })
    .click();
  await expect(page.locator('.list-card').filter({ hasText: 'Pasta' })).toContainText('200 g');

  await page.locator('.sync-button').click();
  await expect
    .poll(() => rows['inventory'].find(r => r['ingredient_id'] === 'seed-ing-pasta')?.['quantity'])
    .toBe(200);
});

test('a planned meal shows what it takes first, and Escape changes nothing', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSeeded(page, '/home/meal-plan');
  const meal = page.locator('.agenda-meal-card').filter({ hasText: 'Rice pudding' }).first();
  const dialog = page.getByRole('dialog', { name: 'Rice pudding' });

  await meal.getByRole('button', { name: 'Mark Complete' }).click();
  await expect(dialog.locator('.amount')).toContainText('4 servings');
  await expect(dialog.locator('ul li').filter({ hasText: 'Milk' })).toContainText('missing');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(meal.getByRole('button', { name: 'Mark Complete' })).toBeVisible();

  await meal.getByRole('button', { name: 'Mark Complete' }).click();
  await dialog.getByRole('button', { name: 'Only mark complete' }).click();
  await expect(meal.getByRole('button', { name: 'Mark Incomplete' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Inventory' })
    .click();
  await expect(page.locator('.list-card').filter({ hasText: 'Rice' })).toContainText('1 kg');
});

test('a new meal starts with the recipe\'s servings, and fewer people take less', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSeeded(page, '/home/meal-plan');
  await page.locator('.add-btn').click();
  const form = page.getByRole('dialog', { name: 'Add Meal to Plan' });
  const servings = form.getByRole('spinbutton', { name: 'Servings' });
  const choose = async (recipe: string) => {
    await form.getByRole('combobox', { name: 'Recipe' }).click();
    await page.getByRole('option', { name: recipe }).click();
    await expect(page.getByRole('listbox')).toBeHidden(); // else the next click finds the closing list
  };

  await choose('Rice pudding');
  await expect(servings).toHaveValue('4');
  await expect(form).toContainText('The recipe makes 4.');
  await choose('Tomato pasta');
  await expect(servings).toHaveValue('2');
  await servings.fill('1');
  await choose('Rice pudding');
  await expect(servings).toHaveValue('1');
  await form.getByRole('button', { name: 'Add to Plan' }).click();

  // A quarter of a recipe that asks for 200 g of rice.
  const meal = page.locator('.agenda-meal-card').filter({ hasText: '1 serving' });
  await meal.getByRole('button', { name: 'Mark Complete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rice pudding' });
  await expect(dialog.locator('.amount')).toContainText('1 serving');
  await expect(dialog.locator('ul li').filter({ hasText: 'Rice' })).toContainText('50 g Rice');
});
