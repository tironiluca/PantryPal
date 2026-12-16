import { Page } from '@playwright/test';
import { test, expect, openAuthenticated } from './fixtures';

// U6 (IMPLEMENTATION_PLAN.md): the meal plan on a phone.
//
// The month grid is unreadable at 390px (42px-wide days), so a phone opens on
// the week. Day and month names follow the app language, and the week starts
// where the language's locale starts it: Sunday for US English, Monday for Italian.

const PHONE = { width: 390, height: 844 };

async function useItalian(page: Page) {
  await openAuthenticated(page, '/home/settings');
  await page.getByRole('combobox', { name: /language/i }).click();
  await page.getByRole('option', { name: 'Italiano' }).click();
  await expect(page.getByRole('combobox', { name: /lingua/i })).toBeVisible();
}

/**
 * Go to the meal plan with the bottom tab bar. A reload (page.goto) can lose a
 * language change the local database has not written to storage yet.
 */
async function goToMealPlan(page: Page) {
  await page.locator('.phone-nav a[href="/home/meal-plan"]').click();
  await expect(page).toHaveURL(/\/home\/meal-plan$/);
}

function weekDays(page: Page) {
  return page.locator('.week-list .agenda-day');
}

test.describe('Meal plan at 390 x 844 (U6)', () => {
  test.use({ viewport: PHONE, hasTouch: true, locale: 'en-US', timezoneId: 'Europe/Rome' });

  test('opens on this week, every day listed, titled with its dates', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/meal-plan');

    await expect(page.getByRole('radio', { name: 'Week', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(weekDays(page)).toHaveCount(7);
    await expect(page.locator('.calendar-grid')).toHaveCount(0);
    await expect(page.locator('.week-list .today-badge')).toHaveCount(1);

    // US English weeks start on Sunday.
    await expect(weekDays(page).first().locator('.agenda-weekday')).toHaveText('Sun');
    await expect(weekDays(page).last().locator('.agenda-weekday')).toHaveText('Sat');

    const first = await weekDays(page).first().locator('.agenda-day-num').innerText();
    const last = await weekDays(page).last().locator('.agenda-day-num').innerText();
    await expect(page.locator('pp-meal-plan-calendar h2')).toHaveText(new RegExp(`\\b${first}\\b.*\\b${last}\\b`));
  });

  test('steps a week at a time', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/meal-plan');
    const firstDate = () => weekDays(page).first().getAttribute('data-date');
    const start = new Date(`${await firstDate()}T12:00:00`);
    const shifted = (days: number) => {
      const d = new Date(start);
      d.setDate(d.getDate() + days);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(weekDays(page).first()).toHaveAttribute('data-date', shifted(7));
    await expect(weekDays(page)).toHaveCount(7);

    await page.getByRole('button', { name: 'Previous week' }).click();
    await page.getByRole('button', { name: 'Previous week' }).click();
    await expect(weekDays(page).first()).toHaveAttribute('data-date', shifted(-7));

    await page.getByRole('button', { name: 'Today' }).click();
    await expect(weekDays(page).first()).toHaveAttribute('data-date', shifted(0));
  });

  test('Italian names the days and month in Italian and starts the week on Monday', async ({
    authenticatedPage: page,
  }) => {
    await useItalian(page);
    await goToMealPlan(page);

    await expect(weekDays(page).first().locator('.agenda-weekday')).toHaveText('lun');
    await expect(weekDays(page).last().locator('.agenda-weekday')).toHaveText('dom');
    await expect(page.locator('pp-meal-plan-calendar h2')).toHaveText(/\b(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)\b/);

    await page.getByRole('radio', { name: 'Mese', exact: true }).click();
    await expect(page.locator('.day-header')).toHaveText(['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom']);
    const month = new Intl.DateTimeFormat('it', { month: 'long', year: 'numeric', timeZone: 'Europe/Rome' }).format(
      new Date()
    );
    await expect(page.locator('pp-meal-plan-calendar h2')).toHaveText(month);
    await expect(page.getByRole('button', { name: 'Mese successivo' })).toBeVisible();
  });

  test('every toolbar control has a name and the toolbar fits the card down to 360px', async ({
    authenticatedPage: page,
  }) => {
    await openAuthenticated(page, '/home/meal-plan');
    const toolbar = page.locator('pp-meal-plan-calendar .header-content');

    for (const name of ['Previous week', 'Next week', 'Today', 'Shopping List', 'Add Meal']) {
      await expect(toolbar.getByRole('button', { name, exact: true })).toBeVisible();
    }
    for (const name of ['Month', 'Week', 'Agenda']) {
      await expect(toolbar.getByRole('radio', { name, exact: true })).toBeVisible();
    }

    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 740 });
      const layout = await page.evaluate(() => {
        const card = document.querySelector('pp-meal-plan-calendar mat-card')!.getBoundingClientRect();
        const controls = [...document.querySelectorAll('pp-meal-plan-calendar .header-content button')];
        return {
          unnamed: controls.filter(b => !b.getAttribute('aria-label')).length,
          outside: controls
            .filter(b => b.getBoundingClientRect().right > card.right + 0.5)
            .map(b => b.getAttribute('aria-label')),
        };
      });
      expect(layout.unnamed, `${width}px: unnamed toolbar buttons`).toBe(0);
      expect(layout.outside, `${width}px: buttons past the card edge`).toEqual([]);
    }
  });
});
