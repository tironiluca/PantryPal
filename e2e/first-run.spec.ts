import AxeBuilder from '@axe-core/playwright';
import { test, expect, openAuthenticated, settle } from './fixtures';
import { keepPushes, seedRemote } from './seed';

// F6 (IMPLEMENTATION_PLAN.md): a new account is shown how to start, and can look around with sample data.

test('a new account gets a guide, can try sample data and take it out again', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await seedRemote(page);
  for (const table of Object.keys(rows)) {
    if (table !== 'users') rows[table].length = 0;
  }
  await keepPushes(page, rows, 'ingredients');
  await openAuthenticated(page, '/home/inventory');

  const guide = page.locator('pp-welcome');
  await expect(guide.getByRole('heading', { name: 'Welcome to PantryPal' })).toBeVisible();
  await expect(page.locator('.list-card')).toHaveCount(0);
  await settle(page);
  const axe = await new AxeBuilder({ page }).include('pp-welcome').analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  await guide.getByRole('button', { name: 'Add sample data' }).click();
  await expect(page.locator('.list-card')).toHaveCount(7);
  await expect(guide).toHaveCount(0);
  await expect(page.locator('pp-sample-notice .notice')).toBeFocused();
  await expect(page.locator('pp-sample-notice')).toBeInViewport();

  // The samples make a point on other screens too.
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('link', { name: 'Recipes' }).click();
  await expect(page.locator('.list-card').filter({ hasText: 'Tomato pasta' })).toBeVisible();
  await nav.getByRole('link', { name: 'Cart' }).click();
  await expect(page.getByText('Olive oil').first()).toBeVisible();

  // The server gets ids of this account's own.
  await page.locator('.sync-button').click();
  await expect.poll(() => rows['ingredients'].length).toBe(7);
  expect(rows['ingredients'].every(r => String(r['id']).endsWith(String(r['user_id'])))).toBe(true);

  await nav.getByRole('link', { name: 'Inventory' }).click();
  await page.getByRole('button', { name: 'Remove sample data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove sample data' }).click();
  await expect(page.locator('.list-card')).toHaveCount(0);
  await expect(guide.getByRole('heading', { name: 'Welcome to PantryPal' })).toBeFocused();
});

test('a new device never calls a real pantry empty while it is on its way', async ({
  authenticatedPage: page,
}) => {
  await seedRemote(page);
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route(/\/rest\/v1\/ingredients\?/, async route => {
    await held;
    await route.fallback();
  });
  await openAuthenticated(page, '/home/inventory');

  await expect(page.getByText('Getting your pantry from your account')).toBeVisible();
  await expect(page.getByText('Welcome to PantryPal')).toHaveCount(0);

  release();
  await expect(page.locator('.list-card').filter({ hasText: 'Tomatoes' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('pp-welcome')).toHaveCount(0);
  await expect(page.locator('pp-sample-notice')).toHaveCount(0);
});

test('an account with recipes but no items gets the plain empty list', async ({
  authenticatedPage: page,
}) => {
  const rows = await seedRemote(page);
  rows['inventory'].length = 0;
  await page.goto('/home/inventory');
  await expect(page.locator('pp-empty-state')).toContainText('No items yet', { timeout: 15_000 });
  await expect(page.locator('pp-welcome')).toHaveCount(0);
});
