import { Locator, Page } from '@playwright/test';
import initSqlJs from 'sql.js';
import { expect, testUser } from './fixtures';

// Realistic data for e2e checks that need full screens (U8 accessibility gate).
//
// The rows are served by the mocked Supabase REST API, so the app's own
// sign-in sync pulls them into the local database: no UI seeding, and every
// screen sees the same data. Dates are relative to today, so the expiry states
// (expired, expiring soon, fine) and the meal plan's week never go stale.

const DAY = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in local time, `offset` days from today. */
function day(offset: number): string {
  const d = new Date(Date.now() + offset * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function seedRows(): Record<string, object[]> {
  const stamp = new Date(Date.now() - DAY).toISOString();
  const owned = { user_id: testUser.id, version: 1, is_deleted: 0, created_at: stamp, updated_at: stamp };
  const ingredient = (id: string, name: string, categoryId: string | null) => ({
    id, name, category_id: categoryId, default_shelf_life_days: 7, notify_start_days: 3, notify_repeat_days: 1, ...owned,
  });
  const item = (id: string, ingredientId: string, rest: object) => ({
    id, ingredient_id: ingredientId, barcode: null, expiry: null, ...rest, ...owned,
  });

  return {
    // Not synced: the profile page reads it. Without it the page shows its error state.
    users: [
      {
        id: testUser.id, email: testUser.email, display_name: 'E2E User', avatar_url: null,
        created_at: '2026-01-05T14:30:00.000Z', updated_at: stamp, last_sync_at: '2026-02-06T09:15:00.000Z',
      },
    ],
    ingredient_categories: [
      { id: 'seed-cat-dairy', name: 'Dairy', ...owned },
      { id: 'seed-cat-dry', name: 'Dry goods', ...owned },
    ],
    ingredients: [
      ingredient('seed-ing-milk', 'Milk', 'seed-cat-dairy'),
      ingredient('seed-ing-tomatoes', 'Tomatoes', null),
      ingredient('seed-ing-pasta', 'Pasta', 'seed-cat-dry'),
      ingredient('seed-ing-rice', 'Rice', 'seed-cat-dry'),
      ingredient('seed-ing-basil', 'Basil', null),
    ],
    inventory: [
      // Expired and below its restock level: on the cart twice over.
      item('seed-inv-milk', 'seed-ing-milk', { quantity: 1, unit: 'L', min_restock: 2, expiry: day(-1), location: 'fridge' }),
      item('seed-inv-tomatoes', 'seed-ing-tomatoes', { quantity: 4, unit: 'pcs', min_restock: 0, expiry: day(2), location: 'fridge' }),
      item('seed-inv-pasta', 'seed-ing-pasta', {
        quantity: 500, unit: 'g', min_restock: 0, expiry: day(200), location: 'pantry', barcode: '8001234567890',
      }),
      item('seed-inv-rice', 'seed-ing-rice', { quantity: 1, unit: 'kg', min_restock: 0, location: 'pantry' }),
    ],
    recipes: [
      {
        id: 'seed-rec-pasta', name: 'Tomato pasta', servings: 2, prep_time: 10, cook_time: 15,
        steps: JSON.stringify(['Boil the pasta.', 'Toss with the tomatoes.']), ...owned,
      },
      {
        id: 'seed-rec-pudding', name: 'Rice pudding', servings: 4, prep_time: 5, cook_time: 40,
        steps: JSON.stringify(['Simmer the rice in the milk.']), ...owned,
      },
    ],
    recipe_ingredients: [
      { recipe_id: 'seed-rec-pasta', ingredient_id: 'seed-ing-pasta', quantity: 200, unit: 'g', ...owned },
      { recipe_id: 'seed-rec-pasta', ingredient_id: 'seed-ing-tomatoes', quantity: 2, unit: 'pcs', ...owned },
      // More milk than the pantry holds: this one cannot be cooked.
      { recipe_id: 'seed-rec-pudding', ingredient_id: 'seed-ing-milk', quantity: 2, unit: 'L', ...owned },
      { recipe_id: 'seed-rec-pudding', ingredient_id: 'seed-ing-rice', quantity: 200, unit: 'g', ...owned },
    ],
    meal_plans: [
      { id: 'seed-meal-1', date: day(0), meal_type: 'lunch', recipe_id: 'seed-rec-pasta', servings: 2, notes: null, completed: 1, ...owned },
      { id: 'seed-meal-2', date: day(0), meal_type: 'dinner', recipe_id: 'seed-rec-pudding', servings: 1, notes: null, completed: 0, ...owned },
      { id: 'seed-meal-3', date: day(1), meal_type: 'breakfast', recipe_id: 'seed-rec-pudding', servings: 1, notes: null, completed: 0, ...owned },
    ],
  };
}

/** Remote rows by table name (snake_case, as Supabase returns them). */
export type SeedRows = Record<string, Array<Record<string, unknown>>>;

/**
 * Serves the seed rows from the mocked REST API. Call before the first
 * navigation; routes added here take precedence over the fixture's empty `[]`.
 * Returns the served rows: change one (and bump its `updated_at` and `version`)
 * to make the next sync pull it as a remote edit. Cursor filters are ignored,
 * so every pull re-reads every row and the app skips the unchanged ones.
 */
export async function seedRemote(page: Page): Promise<SeedRows> {
  const rows = seedRows() as SeedRows;
  await page.route(/\/rest\/v1\/(\w+)\?/, async route => {
    const table = /\/rest\/v1\/(\w+)\?/.exec(route.request().url())?.[1] ?? '';
    if (route.request().method() !== 'GET' || !(table in rows)) {
      await route.fallback();
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows[table]) });
  });
  return rows;
}

/** Makes the mocked server keep what the app pushes to a table, so later pulls return it. */
export async function keepPushes(page: Page, rows: SeedRows, table: string): Promise<void> {
  await page.route(new RegExp(`/rest/v1/${table}\\?`), async route => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    for (const pushed of route.request().postDataJSON() as Array<Record<string, unknown>>) {
      const row = rows[table].find(r => r['id'] === pushed['id']);
      if (row) Object.assign(row, pushed);
      else rows[table].push(pushed);
    }
    await route.fulfill({ status: 201, body: '' });
  });
}

/**
 * Opens the app once so the sign-in sync pulls the seed rows into the local
 * database. Screens opened afterwards read them from there.
 */
export async function openSeeded(page: Page, path = '/home/settings'): Promise<SeedRows> {
  const rows = await seedRemote(page);
  await page.goto(path);
  await expect(page).not.toHaveURL(/\/auth\/login/);
  await expect(page.getByRole('button', { name: /last synced/i })).toBeVisible({ timeout: 15_000 });
  return rows;
}

/** A /home screen, and seeded content that shows once its data has loaded. */
export interface SeededScreen {
  path: string;
  /** Something seeded that must be on screen, so no check runs on an empty or loading page. */
  ready: (page: Page) => Locator;
}

/** Every /home screen, with what shows on it after `openSeeded` (English session). */
export const SEEDED_SCREENS: SeededScreen[] = [
  { path: '/home/inventory', ready: page => page.locator('.list-card').filter({ hasText: 'Tomatoes' }) },
  { path: '/home/ingredients', ready: page => page.locator('.list-card').filter({ hasText: 'Basil' }) },
  { path: '/home/recipes', ready: page => page.locator('.list-card').filter({ hasText: 'Tomato pasta' }) },
  { path: '/home/recipes/meal', ready: page => page.locator('.meal-card').filter({ hasText: /Tomato pasta|Rice pudding/ }) },
  // Any visible copy of the meal: in a narrow month grid the name itself can be 0 px wide, but its actions button shows.
  {
    path: '/home/meal-plan',
    ready: page => page.getByText('Tomato pasta')
      .or(page.getByRole('button', { name: 'Actions for Tomato pasta' }))
      .filter({ visible: true }).first(),
  },
  { path: '/home/meal-plan/shopping-list', ready: page => page.getByText('Milk').first() },
  { path: '/home/nutrition', ready: page => page.getByRole('tab', { name: 'Today' }) },
  { path: '/home/cart', ready: page => page.getByText('Milk').first() },
  { path: '/home/settings', ready: page => page.getByRole('combobox').first() },
  { path: '/home/profile', ready: page => page.getByRole('heading', { name: 'Profile Settings' }) },
];

/**
 * Puts the "Eggs" that devices started with until 2026-12-22 in the page's stored database, and forgets
 * that this account's local data was already claimed. The next load claims the row and says so.
 */
export async function storeRowWithoutOwner(page: Page): Promise<void> {
  const file = 'pantrypal.db';
  const read = () =>
    page.evaluate(async name => {
      const dir = await navigator.storage.getDirectory();
      const handle = await dir.getFileHandle(name).catch(() => null);
      return handle ? [...new Uint8Array(await (await handle.getFile()).arrayBuffer())] : [];
    }, file);
  await expect.poll(async () => (await read()).length).toBeGreaterThan(0);

  const SQL = await initSqlJs();
  const db = new SQL.Database(Uint8Array.from(await read()));
  db.run("INSERT INTO ingredients (id, name, categoryId) VALUES ('ing-eggs', 'Eggs', 'cat-fridge')");
  const bytes = [...db.export()];
  db.close();

  await page.evaluate(
    async ([name, content]) => {
      const dir = await navigator.storage.getDirectory();
      const writable = await (await dir.getFileHandle(name)).createWritable();
      await writable.write(Uint8Array.from(content));
      await writable.close();
      localStorage.removeItem('pantrypal_migration_status');
    },
    [file, bytes] as const
  );
}
