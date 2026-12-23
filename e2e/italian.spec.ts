import { Page } from '@playwright/test';
import { test, expect, openAuthenticated } from './fixtures';
import { seedRemote, storeRowWithoutOwner } from './seed';

// U7 (IMPLEMENTATION_PLAN.md): an Italian session shows no English. Each check
// below was English, or lost, before the i18n sweep.

const toast = '.mat-mdc-snack-bar-container';

async function useItalian(page: Page) {
  await openAuthenticated(page, '/home/settings');
  await page.getByRole('combobox', { name: /language/i }).click();
  await page.getByRole('option', { name: 'Italiano' }).click();
  await expect(page.getByRole('combobox', { name: /lingua/i })).toBeVisible();
}

test.describe('Italian session (U7)', () => {
  test.use({ viewport: { width: 1280, height: 800 }, locale: 'it-IT' });

  test('the account menu, the page title and the document language are Italian', async ({
    authenticatedPage: page,
  }) => {
    await useItalian(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');

    // The sync button kept its first language until its status changed.
    await expect(page.locator('.sync-button')).toHaveAttribute('aria-label', /sincronizza/i);

    await page.getByRole('button', { name: 'Menu utente' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Profilo' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Impostazioni' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Esci' })).toBeVisible();

    await menu.getByRole('menuitem', { name: 'Profilo' }).click();
    await expect(page).toHaveURL(/\/home\/profile$/);
    await expect(page).toHaveTitle('Profilo - PantryPal');
  });

  test('a household load error follows a language switch', async ({ authenticatedPage: page }) => {
    let lastLoad = 0;
    await page.route('**/rest/v1/household_members**', route => {
      lastLoad = Date.now();
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' });
    });
    await openAuthenticated(page, '/home/settings');
    const error = page.getByTestId('household-load-error');
    await expect(error).toContainText('Failed to load household. Please try again.');
    // The start-up sync loads the household again, which would translate the text by itself.
    await expect.poll(() => Date.now() - lastLoad, { timeout: 15_000 }).toBeGreaterThan(2_500);
    const loadedAt = lastLoad;

    await page.getByRole('combobox', { name: /language/i }).click();
    await page.getByRole('option', { name: 'Italiano' }).click();
    await expect(error).toContainText('Caricamento del nucleo familiare non riuscito. Riprova.');
    expect(lastLoad, 'the text changed without another request').toBe(loadedAt);
  });

  test('an ingredient card, its delete dialog and the toast read in Italian', async ({ authenticatedPage: page }) => {
    // The ingredient that devices started with until 2026-12-22; accounts from before still have it.
    const rows = await seedRemote(page);
    rows['ingredients'].push({ ...rows['ingredients'][0], id: 'ing-eggs', name: 'Eggs', category_id: 'cat-fridge' });
    await useItalian(page);
    // In-app navigation: a reload is covered by its own test below.
    await page.locator('a[href="/home/ingredients"]').first().click();
    await expect(page).toHaveURL(/\/home\/ingredients$/);

    const card = page.locator('.list-card', { hasText: 'Eggs' });
    // The demo row's category has no table row: it used to show its id, "cat-fridge".
    await expect(card.locator('.category-chip')).toHaveText('Frigo');
    // Plural-aware reminder copy, instead of "inizio: 3g · ripeti: 1g".
    await expect(card.locator('.notify-chip')).toContainText('Avvisa 3 giorni prima, poi ogni giorno');

    await card.locator('button', { has: page.locator('mat-icon', { hasText: /^delete$/ }) }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Elimina Ingrediente');
    await expect(dialog).toContainText('Sei sicuro di voler eliminare "Eggs"?');
    await dialog.getByRole('button', { name: 'Conferma' }).click();

    const deleted = page.locator(toast).filter({ hasText: 'Ingrediente eliminato con successo' });
    await expect(deleted).toBeVisible();
    await expect(deleted.getByRole('button', { name: 'Chiudi' })).toBeVisible();
  });

  test('date pickers and their calendars are labelled in Italian', async ({ authenticatedPage: page }) => {
    await useItalian(page);
    // Material's own labels ("Open calendar", "Previous month") are English;
    // each component that shows a datepicker provides translated ones.

    // A sheet (a dialog component).
    await page.locator('a[href="/home/inventory"]').first().click();
    await page.locator('pp-fab-menu button.mat-mdc-fab').click();
    await page.getByRole('menuitem').first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('mat-datepicker-toggle button')).toHaveAttribute('aria-label', 'Apri calendario');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // A page, and the calendar it opens.
    await page.goto('/home/meal-plan/shopping-list');
    const toggles = page.locator('mat-datepicker-toggle button');
    await expect(toggles).toHaveCount(2);
    await expect(toggles.first()).toHaveAttribute('aria-label', 'Apri calendario');
    await toggles.first().click();
    await expect(page.locator('.mat-calendar-previous-button')).toHaveAttribute('aria-label', 'Mese precedente');
    await expect(page.locator('.mat-calendar-period-button')).toHaveAttribute('aria-label', 'Scegli mese e anno');
  });

  test('a session that starts in Italian shows its first toast in Italian', async ({ authenticatedPage: page }) => {
    // The device remembers Italian; nothing is switched in the UI.
    await page.addInitScript(key => localStorage.setItem(key, 'it'), 'pp-language');
    await openAuthenticated(page, '/home/inventory');
    // Opened first by a version that gave each new device an "Eggs" without an owner.
    await storeRowWithoutOwner(page);
    await page.reload();

    // The startup "items migrated" toast used to show its raw key, before the
    // translations had loaded.
    const migrated = page.locator(toast).filter({ hasText: /trasferit[oi] sul tuo account/ });
    await expect(migrated).toBeVisible();
    await expect(migrated.getByRole('button', { name: 'Chiudi' })).toBeVisible();
    await expect(page.locator(toast)).not.toContainText(/\b[a-z]+\.[a-z]+(\.[a-z]+)*\b/);
  });

  test('the language survives an immediate reload', async ({ authenticatedPage: page }) => {
    await useItalian(page);
    // The user_settings row is written by a debounced save, so it may not be
    // on disk yet; the device's choice in localStorage must carry the language.
    await page.reload();
    await expect(page.getByRole('combobox', { name: /lingua/i })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  });

  test('decimal quantities use a comma', async ({ authenticatedPage: page }) => {
    await page.addInitScript(key => localStorage.setItem(key, 'it'), 'pp-language');
    const rows = await seedRemote(page);
    Object.assign(rows['inventory'].find(r => r['id'] === 'seed-inv-milk')!, { quantity: 1.5, min_restock: 2.25 });
    await page.goto('/home/inventory');

    const card = page.locator('.list-card').filter({ hasText: 'Milk' });
    await expect(card).toContainText('1,5 L');
    await expect(card).toContainText('2,25 L');
  });
});
