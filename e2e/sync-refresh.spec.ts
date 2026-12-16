import { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openSeeded, seedRemote, SeedRows } from './seed';

// Open screens show what a sync pulls, without navigating away and back.
// Before this fix a new device's first screen stayed empty after the sign-in
// sync, and a housemate's edit only showed up on the next navigation.

/** Each screen as it is first opened, and seeded content it must show once the sign-in sync has run. */
const FIRST_SCREENS: Array<{ name: string; path: string; ready: (page: Page) => Locator }> = [
  { name: 'inventory', path: '/home/inventory', ready: page => page.locator('.list-card').filter({ hasText: 'Tomatoes' }) },
  {
    name: 'use-it-up banner',
    path: '/home/inventory',
    ready: page => page.getByRole('alert').filter({ hasText: 'Tomatoes' }),
  },
  // Category names come from a table that is pulled separately from the ingredients.
  {
    name: 'ingredients and their categories',
    path: '/home/ingredients',
    ready: page => page.locator('.list-card').filter({ hasText: 'Milk' }).filter({ hasText: 'Dairy' }),
  },
  { name: 'recipes', path: '/home/recipes', ready: page => page.locator('.list-card').filter({ hasText: 'Tomato pasta' }) },
  { name: 'meal of the day', path: '/home/recipes/meal', ready: page => page.locator('.meal-card').filter({ hasText: 'Tomato pasta' }) },
  { name: 'meal plan', path: '/home/meal-plan', ready: page => page.getByText('Rice pudding').first() },
  { name: 'shopping list', path: '/home/meal-plan/shopping-list', ready: page => page.getByRole('checkbox', { name: 'Milk' }) },
  { name: 'cart', path: '/home/cart', ready: page => page.getByRole('checkbox', { name: /Milk/ }).first() },
];

/** Changes a served row the way a housemate's edit would: new content, later timestamp, next version. */
function editRemote(rows: SeedRows, table: string, id: string, changes: Record<string, unknown>): void {
  const row = rows[table].find(r => r['id'] === id);
  if (!row) throw new Error(`No seeded ${table} row ${id}`);
  Object.assign(row, changes, { updated_at: new Date().toISOString(), version: Number(row['version']) + 1 });
}

/**
 * Pulls the seed rows on one page load, then opens `path` on a fresh one, which reads them from the
 * local database. The sync on that load must finish first, or it could swallow the manual sync.
 */
async function openWithSyncedRows(page: Page, path: string): Promise<SeedRows> {
  const rows = await openSeeded(page);
  await page.goto(path);
  await expect(page.getByRole('button', { name: /last synced/i })).toBeVisible({ timeout: 15_000 });
  return rows;
}

/** The button reads "Last synced…" only between syncs, so the manual sync is never a no-op. */
async function syncNow(page: Page): Promise<void> {
  await page.getByRole('button', { name: /last synced/i }).click();
}

test.describe('lists refresh after a sync', () => {
  for (const { name, path, ready } of FIRST_SCREENS) {
    test(`${name} shows pulled rows when it is the first screen opened`, async ({ authenticatedPage: page }) => {
      await seedRemote(page);
      await page.goto(path);
      await expect(ready(page)).toBeVisible({ timeout: 15_000 });
    });
  }

  test('an open inventory shows a remote edit after a manual sync', async ({ authenticatedPage: page }) => {
    const rows = await openWithSyncedRows(page, '/home/inventory');
    const tomatoes = page.locator('.list-card').filter({ hasText: 'Tomatoes' });
    await expect(tomatoes.locator('.qty-chip')).toHaveText(/^4\s/);

    editRemote(rows, 'inventory', 'seed-inv-tomatoes', { quantity: 9 });
    await syncNow(page);

    await expect(tomatoes.locator('.qty-chip')).toHaveText(/^9\s/);
  });

  test('the meal of the day keeps its suggestion and shows its remote edit', async ({ authenticatedPage: page }) => {
    const rows = await openWithSyncedRows(page, '/home/recipes/meal');
    const card = page.locator('.meal-card');
    await expect(card).toContainText('Tomato pasta');

    editRemote(rows, 'recipes', 'seed-rec-pasta', { name: 'Tomato penne' });
    await syncNow(page);

    await expect(card).toContainText('Tomato penne');
  });
});
