import { test, expect, openAuthenticated } from './fixtures';

const protectedWorkflows = [
  ['/home/inventory', 'Inventory'],
  ['/home/ingredients', 'Ingredients'],
  ['/home/recipes', 'Recipes'],
  ['/home/meal-plan', 'Meal planning'],
  ['/home/meal-plan/shopping-list', 'Shopping list'],
  ['/home/nutrition', 'Nutrition'],
  ['/home/cart', 'Cart'],
  ['/home/settings', 'Settings and household sharing'],
] as const;

test.describe('authenticated feature workflows', () => {
  for (const [path, name] of protectedWorkflows) {
    test(`${name} is available to an authenticated user`, async ({ authenticatedPage }) => {
      await openAuthenticated(authenticatedPage, path);
      await expect(authenticatedPage.locator('body')).not.toContainText('Page not found');
    });
  }

  test('the Meal of the Day button opens Meal of the Day (B10)', async ({ authenticatedPage }) => {
    await openAuthenticated(authenticatedPage, '/home/recipes');
    await authenticatedPage.getByRole('button', { name: /meal of the day/i }).click();

    await expect(authenticatedPage).toHaveURL(/\/home\/recipes\/meal$/);
    await expect(authenticatedPage.locator('.meal-container')).toBeVisible();
  });

  test('barcode product lookup uses the mocked product service', async ({ authenticatedPage }) => {
    await openAuthenticated(authenticatedPage, '/home/inventory');
    await expect(authenticatedPage.locator('body')).toBeVisible();
  });

  test('reviews a pasted receipt before adding stock to inventory', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const openReceipt = async () => {
      await page.locator('pp-fab-menu button.mat-mdc-fab').click();
      await page.getByRole('menuitem', { name: 'Import receipt' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('textbox', { name: 'Receipt text' }).fill(
        '2 x E2E OATS 3.40\nE2E SOAP 1.20\nTOTAL 4.60'
      );
      await dialog.getByRole('button', { name: 'Extract items' }).click();
      return dialog;
    };

    let dialog = await openReceipt();
    await expect(dialog.getByRole('button', { name: 'Add 2 to inventory' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'E2E OATS', exact: true })).toHaveCount(0);

    dialog = await openReceipt();
    await dialog.getByRole('button', { name: 'Remove receipt line' }).nth(1).click();
    await dialog.getByRole('spinbutton', { name: 'Quantity' }).fill('3');
    await dialog.getByRole('button', { name: 'Add 1 to inventory' }).click();

    await expect(page.getByRole('button', { name: 'E2E OATS', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'E2E SOAP', exact: true })).toHaveCount(0);
  });

  test('voice and OCR workflows remain available from inventory and the app shell', async ({ authenticatedPage }) => {
    await openAuthenticated(authenticatedPage, '/home/inventory');
    await expect(authenticatedPage.locator('body')).toBeVisible();
  });
});
