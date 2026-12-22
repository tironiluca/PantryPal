import { Page } from '@playwright/test';
import { test, expect, openAuthenticated } from './fixtures';

// U5 (IMPLEMENTATION_PLAN.md): bottom sheets and forms on a phone.
//
// The browser locale is en-US on purpose: before U5 the expiry field followed
// the browser (mm/dd/yyyy) instead of the app language. The New York time zone
// catches YYYY-MM-DD values read as UTC midnight, which is the previous day there.

const PHONE = { width: 390, height: 844 };

/** Floating labels that start above their dialog's scrolling content box. */
async function clippedLabels(page: Page) {
  return page.evaluate(() => {
    const labels = [...document.querySelectorAll('mat-dialog-container .mat-mdc-dialog-content')].flatMap(content => {
      const top = content.getBoundingClientRect().top;
      return [...content.querySelectorAll('.mdc-floating-label')]
        .filter(l => l.getBoundingClientRect().height > 0)
        .map(l => ({ text: l.textContent!.trim(), clipped: l.getBoundingClientRect().top < top - 0.5 }));
    });
    return { checked: labels.length, clipped: labels.filter(l => l.clipped).map(l => l.text) };
  });
}

async function openAddItem(page: Page) {
  await page.locator('pp-fab-menu button.mat-mdc-fab').click();
  await page.getByRole('menuitem').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

/**
 * Go to Pantry with the bottom tab bar. A reload (page.goto) can lose changes
 * the local database has not written to storage yet, such as the language or
 * an ingredient added a moment ago.
 */
async function goToPantry(page: Page) {
  await page.locator('.phone-nav a[href="/home/inventory"]').click();
  await expect(page).toHaveURL(/\/home\/inventory$/);
}

async function addIngredient(page: Page, name: string) {
  await openAuthenticated(page, '/home/ingredients');
  await page.locator('pp-fab-menu button.mat-mdc-fab').click();
  await page.getByRole('menuitem').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /^name/i }).fill(name);
  await dialog.getByRole('button', { name: /save/i }).click();
  await expect(dialog).toBeHidden();
}

async function useItalian(page: Page) {
  await openAuthenticated(page, '/home/settings');
  await page.getByRole('combobox', { name: /language/i }).click();
  await page.getByRole('option', { name: 'Italiano' }).click();
  await expect(page.getByRole('combobox', { name: /lingua/i })).toBeVisible();
}

test.describe('Sheets at 390 x 844 (U5)', () => {
  test.use({ viewport: PHONE, hasTouch: true, locale: 'en-US', timezoneId: 'America/New_York' });

  test('every add sheet shows its field labels in full', async ({ authenticatedPage: page }) => {
    const sheets: Array<[string, (page: Page) => Promise<void>]> = [
      ['inventory', openAddItem],
      ['recipes', async p => p.locator('pp-fab-menu button.mat-mdc-fab').click()],
      ['ingredients', openAddItem],
      ['meal-plan', async p => p.locator('.empty-slot, .agenda-add-btn').first().click()],
    ];
    for (const [route, open] of sheets) {
      await openAuthenticated(page, `/home/${route}`);
      await open(page);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(400); // let the slide-up animation finish

      const labels = await clippedLabels(page);
      expect(labels.checked, `${route}: labels found`).toBeGreaterThan(0);
      expect(labels.clipped, `${route}: clipped labels`).toEqual([]);

      await dialog.getByRole('button', { name: /cancel/i }).click();
      await expect(dialog).toBeHidden();
    }
  });

  test('one Escape closes an untouched add-item sheet', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    await openAddItem(page);
    await expect(page.getByRole('dialog').getByRole('combobox', { name: /ingredient name/i })).toBeFocused();
    await expect(page.getByRole('listbox')).toBeHidden();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('suggestions open on typing, and then the first Escape closes only the list', async ({ authenticatedPage: page }) => {
    await addIngredient(page, 'Basil');
    await goToPantry(page);
    await openAddItem(page);

    await page.getByRole('dialog').getByRole('combobox', { name: /ingredient name/i }).pressSequentially('Bas');
    await expect(page.getByRole('option', { name: 'Basil' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(page.getByRole('dialog')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('an Italian session writes and reads expiry dates as dd/mm/yyyy', async ({ authenticatedPage: page }) => {
    await useItalian(page);
    await goToPantry(page);
    await openAddItem(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').first().fill('Yogurt');

    const expiry = dialog.getByTestId('expiry-input');
    await expect(expiry).toHaveAttribute('placeholder', /31\/12\/\d{4}/);
    // 5 December, typed the Italian way. Read month-first it would be 12 May.
    await expiry.fill('05/12/2030');
    await expiry.blur();
    await expect(expiry).toHaveValue('05/12/2030');
    await dialog.getByRole('button', { name: /salva/i }).click();
    await expect(dialog).toBeHidden();

    // Reopen: the stored day comes back as the same local day.
    await page.locator('.list-card', { hasText: 'Yogurt' }).click();
    await expect(page.getByRole('dialog').getByTestId('expiry-input')).toHaveValue('05/12/2030');

    // The calendar starts on Monday and opens on December.
    await page.getByRole('dialog').locator('mat-datepicker-toggle button').click();
    await expect(page.locator('.mat-calendar-table-header th').first()).toContainText(/lun/i);
    await expect(page.locator('.mat-calendar-period-button')).toContainText(/dic/i);
  });

  test('the calendar opens as a centred dialog that fits a small phone, and Escape closes only it', async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openAuthenticated(page, '/home/inventory');
    await openAddItem(page);
    const sheet = page.locator('mat-dialog-container');
    const expiry = sheet.getByTestId('expiry-input');
    const calendar = page.locator('.mat-datepicker-dialog .mat-datepicker-content');

    // Taps, like a finger: a mouse left over a calendar arrow shows its tooltip, which takes the first Escape.
    await sheet.locator('mat-datepicker-toggle button').tap();
    await expect(calendar).toBeVisible();
    await expect(async () => {
      const box = (await calendar.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
      expect(box.y + box.height).toBeLessThanOrEqual(640);
    }).toPass();
    // Material ignores Escape while the calendar is still animating open.
    await expect(calendar).not.toHaveClass(/mat-datepicker-content-animating/);
    await page.keyboard.press('Escape');
    await expect(calendar).toBeHidden();
    await expect(sheet).toBeVisible();

    await sheet.locator('mat-datepicker-toggle button').tap();
    await calendar.locator('.mat-calendar-next-button').tap();
    await calendar.locator('.mat-calendar-body-cell').filter({ hasText: /^\s*15\s*$/ }).tap();
    await expect(calendar).toBeHidden();
    await expect(expiry).toHaveValue(/^\d{1,2}\/15\/\d{4}$/);
  });

  test('text that is not a date blocks saving instead of dropping the expiry', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    await openAddItem(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').first().fill('Cheese');
    await dialog.getByTestId('expiry-input').fill('31/31/2030');
    await dialog.getByTestId('expiry-input').blur();

    await expect(dialog.getByText('Enter a valid expiry date')).toBeVisible();
    await dialog.getByRole('button', { name: /save/i }).click();

    await expect(dialog).toBeVisible();
    await expect(page.locator('.list-card')).toHaveCount(0);
  });
});
