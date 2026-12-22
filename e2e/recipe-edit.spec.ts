import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// Saving an edit used to fail whenever the recipe kept one of its ingredients, and left it with none.
test('an edited recipe keeps its ingredients', async ({ authenticatedPage: page }) => {
  await openSeeded(page);
  await page.goto('/home/recipes');
  const card = page.locator('.list-card').filter({ hasText: 'Tomato pasta' });
  const edit = card.getByRole('button', { name: /edit/i });
  const dialog = page.getByRole('dialog');
  const quantities = () => dialog.locator('input[formcontrolname="quantity"]').evaluateAll(
    inputs => inputs.map(input => (input as HTMLInputElement).value).sort()
  );

  await edit.click();
  await expect.poll(quantities).toEqual(['2', '200']);
  await dialog.locator('input[formcontrolname="quantity"]').first().fill('250');
  await dialog.getByRole('button', { name: /save|update/i }).click();
  await expect(page.getByText('Recipe "Tomato pasta" updated successfully!')).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await edit.click();
  await expect.poll(quantities).toEqual(expect.arrayContaining(['250']));
  expect(await quantities()).toHaveLength(2);
});
