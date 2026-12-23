import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// "3 eggs" and "Pasta 320 g" used to be saved as 1 piece of an ingredient called "3 eggs" or "Pasta 320 g".
test('importing a recipe keeps its amounts and uses the ingredients that are there', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = {
    '@type': ['Recipe', 'NewsArticle'],
    name: 'Grandma&#39;s pasta',
    recipeYield: '4 servings',
    cookTime: 'P0DT25M',
    recipeIngredient: ['Pasta 320 g', '3 eggs', '1½ cups flour', 'Basil to taste'],
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Boil &amp; mix.' }],
  };
  await page.route('**/functions/v1/recipe-proxy', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: JSON.stringify({
        html: `<script type=application/ld+json>${JSON.stringify(data)}</script>`,
      }),
    })
  );
  await openSeeded(page, '/home/recipes');

  await page.getByRole('button', { name: 'Import Recipe' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog
    .locator('input[type="url"], input[formcontrolname="url"]')
    .fill('https://www.example.com/pasta');
  await dialog.getByRole('button', { name: /fetch/i }).click();
  await expect(dialog.getByRole('heading', { name: "Grandma's pasta" })).toBeVisible();
  await expect(dialog.locator('.recipe-meta')).toContainText('25');
  await expect(dialog.locator('.instructions')).toContainText('1. Boil & mix.');
  await dialog.getByRole('button', { name: /map ingredients/i }).click();

  const card = (line: string) => dialog.locator('.mapping-card').filter({ hasText: line });
  await expect(card('Pasta 320 g').locator('.quantity-unit')).toHaveText(/320 g/);
  await expect(card('Pasta 320 g').getByRole('combobox')).toContainText('Pasta');
  await expect(card('3 eggs').locator('.quantity-unit')).toHaveText(/3 (pcs|pieces)/);
  await expect(card('3 eggs').getByRole('combobox')).toContainText('Create New Ingredient');
  await expect(card('Basil to taste').locator('.quantity-unit')).toHaveText('To taste');
  await dialog.getByRole('button', { name: /save recipe/i }).click();
  await expect(dialog).toBeHidden();

  await page
    .locator('.list-card')
    .filter({ hasText: "Grandma's pasta" })
    .getByRole('button', { name: 'Cook' })
    .click();
  const lines = page.getByRole('dialog', { name: "Grandma's pasta" }).locator('ul li');
  await expect(lines).toHaveCount(4);
  await expect(lines.filter({ hasText: 'Pasta' })).toContainText(
    'You have 500 g, 180 g will be left'
  );
  await expect(lines.filter({ hasText: 'Eggs' })).toContainText('Not in your inventory');
  await expect(lines.filter({ hasText: 'Flour' })).toContainText('1.5 cup');
  await expect(lines.filter({ hasText: 'Basil' })).toContainText('To taste');

  // Planned for today, the shopping list asks for basil although no amount is known.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500); // Local writes reach the disk in batches.
  await page.goto('/home/meal-plan');
  await page
    .getByRole('button', { name: /add meal/i })
    .first()
    .click();
  const plan = page.getByRole('dialog');
  await plan.getByRole('combobox', { name: /recipe/i }).click();
  await page.getByRole('option', { name: /Grandma's pasta/ }).click();
  await plan
    .getByRole('button', { name: /^(add|save)/i })
    .last()
    .click();
  await expect(plan).toBeHidden();
  await page.waitForTimeout(500);
  await page.goto('/home/meal-plan/shopping-list');
  const basil = page.locator('.list-item').filter({ hasText: 'Basil' });
  await expect(basil).toContainText('Need to Buy');
  await expect(basil).toContainText('To taste');
});
