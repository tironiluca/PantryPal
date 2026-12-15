import { test, expect, openAuthenticated } from './fixtures';

// U1 (IMPLEMENTATION_PLAN.md): on a phone every screen is reachable from
// visible navigation in at most two taps, and the current section is marked.

const PRIMARY = [
  ['Inventory', '/home/inventory'],
  ['Recipes', '/home/recipes'],
  ['Meal Plan', '/home/meal-plan'],
  ['Cart', '/home/cart'],
] as const;

const UNDER_MORE = [
  ['Ingredients', '/home/ingredients'],
  ['Nutrition', '/home/nutrition'],
  ['Settings', '/home/settings'],
  ['Profile', '/home/profile'],
] as const;

test.describe('phone navigation (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [name, path] of PRIMARY) {
    test(`the ${name} tab opens ${path} in one tap`, async ({ authenticatedPage: page }) => {
      await openAuthenticated(page, '/home/settings');
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      await nav.getByRole('link', { name, exact: true }).tap();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    });
  }

  for (const [name, path] of UNDER_MORE) {
    test(`More > ${name} opens ${path} in two taps`, async ({ authenticatedPage: page }) => {
      await openAuthenticated(page, '/home/inventory');
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      await nav.getByRole('button', { name: 'More' }).tap();
      await page.getByRole('menuitem', { name, exact: true }).tap();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      // The bar stays on screen, and More shows that the current page lives under it.
      await expect(nav.getByRole('button', { name: 'More' })).toHaveAttribute('data-active', 'true');
    });
  }

  test('marks the parent tab as current on a nested page', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/recipes/meal');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link', { name: 'Recipes', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('button', { name: 'More' })).not.toHaveAttribute('data-active', 'true');
  });

  test('uses labels of at least 12 px', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const labels = page.getByRole('navigation', { name: 'Main navigation' }).locator('.nav-label');
    // evaluateAll does not wait, so wait for the bar to render first.
    await expect(labels).toHaveCount(5);
    const sizes = await labels.evaluateAll(els => els.map(l => parseFloat(getComputedStyle(l).fontSize)));
    expect(sizes.length).toBe(5);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(12);
  });

  test('the old profile address still works', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/auth/profile');
    await expect(page).toHaveURL(/\/home\/profile$/);
  });

  test('the wordmark goes home', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/settings');
    await page.getByRole('link', { name: 'PantryPal home' }).tap();
    await expect(page).toHaveURL(/\/home\/inventory$/);
  });
});

test.describe('wide-screen navigation (1280 px)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const [name, path] of [...PRIMARY, ['Ingredients', '/home/ingredients'], ['Nutrition', '/home/nutrition']] as const) {
    test(`${name} is one click away`, async ({ authenticatedPage: page }) => {
      await openAuthenticated(page, '/home/settings');
      await page.locator(`a[href="${path}"]:visible`).first().click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    });
  }
});
