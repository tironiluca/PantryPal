import { Page } from '@playwright/test';
import { test, expect, openAuthenticated } from './fixtures';
import { openSeeded } from './seed';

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

// From 600 px a navigation rail on the left replaces the six-tab bottom bar
// (owner go-ahead 2026-12-16). Same six destinations; Settings and Profile stay
// in the account menu.
const RAIL = [
  ['Inventory', '/home/inventory'],
  ['Ingredients', '/home/ingredients'],
  ['Recipes', '/home/recipes'],
  ['Meal Plan', '/home/meal-plan'],
  ['Nutrition', '/home/nutrition'],
  ['Cart', '/home/cart'],
] as const;

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });

test.describe('navigation rail (1280 px)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const [name, path] of RAIL) {
    test(`the ${name} item opens ${path} in one click and is marked current`, async ({ authenticatedPage: page }) => {
      await openAuthenticated(page, '/home/settings');
      await mainNav(page).getByRole('link', { name, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(mainNav(page).getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    });
  }

  test('runs down the left edge, beside the content, from the toolbar to the bottom', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    await expect(mainNav(page)).toHaveCount(1);
    const rail = (await mainNav(page).boundingBox())!;
    const content = (await page.locator('.home-content').boundingBox())!;

    expect(rail.x).toBe(0);
    expect(rail.width).toBeLessThanOrEqual(96);
    expect(rail.x + rail.width).toBeLessThanOrEqual(content.x);
    expect(rail.y).toBeCloseTo(content.y, 0);
    expect(rail.y + rail.height).toBeCloseTo(800, 0);
  });

  test('marks the parent item current on a nested page', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/recipes/meal');
    await expect(mainNav(page).getByRole('link', { name: 'Recipes', exact: true })).toHaveAttribute('aria-current', 'page');

    await page.goto('/home/meal-plan/shopping-list');
    await expect(mainNav(page).getByRole('link', { name: 'Meal Plan', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('comes before the page content in keyboard order', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();

    let reached: 'rail' | 'content' | null = null;
    for (let i = 0; i < 20 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => {
        const el = document.activeElement;
        if (el?.closest('nav[aria-label="Main navigation"]')) return 'rail';
        if (el?.closest('.home-content')) return 'content';
        return null;
      });
    }
    expect(reached).toBe('rail');
  });

  test('leaves no bar for the add button to clear', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const fab = (await page.locator('pp-fab-menu button.mat-mdc-fab').boundingBox())!;
    // 24 px from the bottom corner, not 64 px higher.
    expect(800 - (fab.y + fab.height)).toBeCloseTo(24, 0);
  });

  for (const [language, navName, labels] of [
    ['English', 'Main navigation', ['Inventory', 'Ingredients', 'Recipes', 'Meal Plan', 'Nutrition', 'Cart']],
    ['Italian', 'Navigazione principale', ['Inventario', 'Ingredienti', 'Ricette', 'Piano Pasti', 'Nutrizione', 'Carrello']],
  ] as const) {
    test(`shows every ${language} label whole, at 12 px or more`, async ({ authenticatedPage: page }) => {
      if (language === 'Italian') await page.addInitScript(() => localStorage.setItem('pp-language', 'it'));
      await openAuthenticated(page, '/home/inventory');
      const labelEls = page.getByRole('navigation', { name: navName }).locator('.nav-label');
      await expect(labelEls).toHaveText([...labels]);

      const metrics = await labelEls.evaluateAll(els =>
        els.map(l => ({ size: parseFloat(getComputedStyle(l).fontSize), clipped: l.scrollWidth > l.clientWidth })));
      expect(metrics).toHaveLength(6);
      for (const m of metrics) {
        expect(m.size).toBeGreaterThanOrEqual(12);
        expect(m.clipped).toBe(false);
      }
    });
  }
});

test.describe('the 600 px switch', () => {
  for (const [width, kind] of [[599, 'bottom bar'], [600, 'rail']] as const) {
    test.describe(`${width} px`, () => {
      test.use({ viewport: { width, height: 900 } });

      test(`shows exactly one main navigation, the ${kind}`, async ({ authenticatedPage: page }) => {
        await openAuthenticated(page, '/home/inventory');
        await expect(mainNav(page)).toHaveCount(1);
        const nav = (await mainNav(page).boundingBox())!;
        if (kind === 'rail') {
          expect(nav.x).toBe(0);
          expect(nav.width).toBeLessThanOrEqual(96);
        } else {
          expect(nav.y + nav.height).toBeCloseTo(900, 0);
          expect(nav.width).toBe(width);
        }
      });
    });
  }
});

test.describe('navigation rail on a short landscape screen (844x390)', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('every item is on screen without scrolling', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const items = mainNav(page).getByRole('link');
    await expect(items).toHaveCount(6);
    for (const box of await items.evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))) {
      expect(box.bottom).toBeLessThanOrEqual(390);
      expect(box.height).toBeGreaterThanOrEqual(48);
    }
    await items.last().tap();
    await expect(page).toHaveURL(/\/home\/cart$/);
  });
});

test.describe('navigation rail on a very short touch screen (700x300)', () => {
  // An Android tablet: Material treats it as a touch platform.
  test.use({
    viewport: { width: 700, height: 300 },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  test('the rail scrolls, and a drag that starts on an item can scroll it', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const rail = page.locator('nav.rail');
    await expect(rail.getByRole('link')).toHaveCount(6);

    const scroll = await rail.evaluate(el => ({ overflowing: el.scrollHeight > el.clientHeight, overflowY: getComputedStyle(el).overflowY }));
    expect(scroll).toEqual({ overflowing: true, overflowY: 'auto' });
    // A tooltip's touch handling would set touch-action: none, so a drag on an item could not scroll the rail.
    const touchActions = await rail.getByRole('link').evaluateAll(els => els.map(e => getComputedStyle(e).touchAction));
    expect(touchActions).not.toContain('none');
  });
});

// The toolbar button is on every screen. Settings and Profile had copies of it.
test('the toolbar has the only theme control, and it says what it does', async ({ authenticatedPage: page }) => {
  await openSeeded(page, '/home/settings');
  await expect(page.locator('html')).toHaveClass(/dark-theme/);
  await expect(page.getByText(/dark theme/i)).toHaveCount(0);
  await page.goto('/home/profile');
  await expect(page.getByRole('heading', { name: 'Profile Settings' })).toBeVisible();
  await expect(page.getByText(/dark theme/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveClass(/light-theme/);
  await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible();
});
