import { test, expect, openAuthenticated } from './fixtures';

// U2 (IMPLEMENTATION_PLAN.md): a fresh account never dead-ends. Every list
// screen's empty state offers an action, and the action does something.
// Each test gets a new browser context, so the local database starts empty.

test.describe('empty states on a fresh account', () => {
  test('Inventory shows how to start, and "Add Inventory Item" opens the add dialog', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const empty = page.locator('pp-welcome');
    await empty.getByRole('button', { name: /add inventory item/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('Recipes offers adding and importing a recipe', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/recipes');
    const empty = page.locator('pp-empty-state');
    await expect(empty.getByRole('button', { name: /import recipe/i })).toBeVisible();
    await empty.getByRole('button', { name: /add recipe/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('Cart says the pantry is empty, not that it is fully stocked, and links to Inventory', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/cart');
    const empty = page.locator('pp-empty-state');
    await expect(empty).toContainText('Your pantry is empty');
    await expect(page.locator('body')).not.toContainText('fully stocked');
    await empty.getByRole('link', { name: /go to inventory/i }).click();
    await expect(page).toHaveURL(/\/home\/inventory$/);
  });

  test('the meal-plan shopping list links back to the meal plan, with its icon inside the button', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/meal-plan/shopping-list');
    const link = page.locator('pp-empty-state').getByRole('link', { name: /go to meal plan/i });
    await expect(link).toBeVisible();

    // The old empty state drew a 64 px icon over this button.
    const [linkBox, iconBox] = await Promise.all([link.boundingBox(), link.locator('mat-icon').boundingBox()]);
    expect(iconBox!.height).toBeLessThanOrEqual(24);
    expect(iconBox!.y).toBeGreaterThanOrEqual(linkBox!.y);
    expect(iconBox!.y + iconBox!.height).toBeLessThanOrEqual(linkBox!.y + linkBox!.height);

    await link.click();
    await expect(page).toHaveURL(/\/home\/meal-plan$/);
  });
});
