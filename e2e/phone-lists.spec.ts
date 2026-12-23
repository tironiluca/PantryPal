import { Page } from '@playwright/test';
import { test, expect, openAuthenticated } from './fixtures';

// U4 (IMPLEMENTATION_PLAN.md): on a phone the list comes first, not the controls.
//
// "Controls" are measured from the bottom of the app toolbar to the top of the
// first item card, inside the scrolling content panel, with no "Use it up"
// banner (the seeded items have no expiry date).

const PHONE = { width: 390, height: 844 };

async function addItem(page: Page, name: string) {
  await page.locator('pp-fab-menu button.mat-mdc-fab, .fab-group button[mat-fab]').first().click();
  // With a FAB menu, pick the manual entry; with the old FAB stack the click opened the dialog.
  const manual = page.getByRole('menuitem', { name: /add inventory item/i });
  if (await manual.isVisible().catch(() => false)) await manual.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: /ingredient name/i }).fill(name);
  await page.keyboard.press('Tab');
  await dialog.getByRole('button', { name: /save/i }).click();
  await expect(dialog).toBeHidden();
}

async function seedInventory(page: Page) {
  await openAuthenticated(page, '/home/inventory');
  for (const name of ['Milk', 'Pasta', 'Rice']) await addItem(page, name);
  await expect(page.locator('.list-card')).toHaveCount(3);
  // Let the add toasts pass so they do not move the FABs during measurement.
  await expect(page.locator('.mat-mdc-snack-bar-container')).toHaveCount(0, { timeout: 10000 });
}

test.describe('Inventory at 390 x 844 (U4)', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('controls above the list take at most 140 px, and two cards are fully visible', async ({ authenticatedPage: page }) => {
    await seedInventory(page);
    const geometry = await page.evaluate(() => {
      const rect = (el: Element | null) => el!.getBoundingClientRect();
      const panel = rect(document.querySelector('.home-content'));
      const toolbar = rect(document.querySelector('.app-toolbar'));
      const cards = [...document.querySelectorAll('.list-card')].map(c => rect(c));
      return {
        controls: Math.round(cards[0].top - toolbar.bottom),
        fullyVisible: cards.filter(c => c.top >= panel.top && c.bottom <= panel.bottom).length,
      };
    });
    console.log('U4 geometry', JSON.stringify(geometry));

    expect(geometry.controls).toBeLessThanOrEqual(140);
    expect(geometry.fullyVisible).toBeGreaterThanOrEqual(2);
  });

  test('with the list scrolled to its end, no FAB covers a card action', async ({ authenticatedPage: page }) => {
    await seedInventory(page);
    await page.locator('.home-content').evaluate(panel => panel.scrollTo(0, panel.scrollHeight));
    await page.waitForTimeout(300);

    const overlaps = await page.evaluate(() => {
      const fabs = [...document.querySelectorAll('pp-fab-menu button, .fab-group button')]
        .map(b => b.getBoundingClientRect())
        .filter(r => r.width > 0);
      const actions = [...document.querySelectorAll('.list-card__actions button')].map(b => b.getBoundingClientRect());
      const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return actions.filter(a => fabs.some(f => hit(a, f))).length;
    });

    expect(overlaps).toBe(0);
  });

  test('location, expiry and sort live behind a Filters button that opens a sheet', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    await page.getByRole('button', { name: /^filters/i }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('combobox', { name: /location/i })).toBeVisible();
    await expect(sheet.getByRole('combobox', { name: /sort by/i })).toBeVisible();

    // Choosing a filter counts it on the button, and Escape closes the sheet without clearing it.
    await sheet.getByRole('combobox', { name: /location/i }).click();
    await page.getByRole('option', { name: /fridge/i }).click();
    // Let the dropdown finish closing, or Escape goes to it instead of the sheet.
    await expect(page.getByRole('listbox')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: /^filters/i })).toContainText('1');
  });

  test('the add button offers labelled actions, manual entry first', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    await page.locator('pp-fab-menu button.mat-mdc-fab').click();
    const items = page.getByRole('menuitem');
    await expect(items).toHaveText([/add inventory item/i, /scan barcode/i, /scan expiry/i, /import receipt/i]);
  });

  test('Recipes keeps the labels of its header actions', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/recipes');
    for (const name of [/meal of the day/i, /import recipe/i]) {
      const button = page.locator('pp-page-header').getByRole('button', { name });
      await expect(button).toBeVisible();
      await expect(button).toContainText(name);
    }
  });
});

test.describe('Inventory at 1280 px (U4)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('keeps search, location, expiry and sort inline in one row', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const tops = await Promise.all(
      [/search/i, /location/i, /expiration/i, /sort by/i].map(async name =>
        Math.round((await page.getByRole(name.source === 'search' ? 'textbox' : 'combobox', { name }).first().boundingBox())!.y)
      )
    );
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(8);
    await expect(page.getByRole('button', { name: /^filters/i })).toHaveCount(0);
  });
});
