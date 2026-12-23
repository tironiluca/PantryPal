import { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// U8 (IMPLEMENTATION_PLAN.md): every card and slot can be reached with Tab and
// opened with Enter (or toggled with Space), like with a mouse. axe checks names
// and contrast; it does not press keys, so this spec does.

/** Presses Tab until `target` has focus, starting from the top of the page. */
async function tabTo(page: Page, target: Locator, maxTabs = 60): Promise<void> {
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate(el => el === document.activeElement)) return;
  }
  throw new Error(`${target} was not reached in ${maxTabs} Tab presses`);
}

test.describe('keyboard (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const [path, name] of [
    ['/home/inventory', 'Tomatoes'],
    ['/home/ingredients', 'Basil'],
    ['/home/recipes', 'Tomato pasta'],
  ] as const) {
    test(`the ${name} card on ${path} opens with Enter`, async ({ authenticatedPage: page }) => {
      await openSeeded(page, path);
      await page.goto(path);
      const card = page.locator('.list-card').filter({ hasText: name }).getByRole('button', { name, exact: true });

      await tabTo(page, card);
      await expect(card).toBeFocused();
      await page.keyboard.press('Enter');

      await expect(page.getByRole('dialog')).toBeVisible();
    });
  }

  test('a card\'s edit and delete buttons are named after the item', async ({ authenticatedPage: page }) => {
    await openSeeded(page, '/home/inventory');
    await page.goto('/home/inventory');

    await tabTo(page, page.getByRole('button', { name: 'Edit Tomatoes' }));
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Delete Tomatoes' })).toBeFocused();
  });

  test('a planned meal opens with Enter, and its menu with Enter on its actions button', async ({ authenticatedPage: page }) => {
    await openSeeded(page, '/home/meal-plan');
    await page.goto('/home/meal-plan');
    const meal = page.locator('.meal-item').filter({ hasText: 'Tomato pasta' });

    await tabTo(page, meal.getByRole('button', { name: 'Tomato pasta', exact: true }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // The actions button is hidden until hover; keyboard focus shows it too.
    const actions = meal.getByRole('button', { name: 'Actions for Tomato pasta' });
    await tabTo(page, actions);
    await expect(actions).toHaveCSS('opacity', '1');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeVisible();
  });

  test('the month grid keeps empty slots out of the Tab order; "Add Meal" is the keyboard path', async ({ authenticatedPage: page }) => {
    await openSeeded(page, '/home/meal-plan');
    await page.goto('/home/meal-plan');
    const slot = page.locator('.calendar-day.today').getByRole('button', { name: /^Add Breakfast on / });
    await expect(slot).toHaveAttribute('tabindex', '-1');

    // A mouse still uses the slot.
    await slot.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // The keyboard reaches "Add Meal" within the toolbar, before the grid.
    const add = page.getByRole('button', { name: 'Add Meal', exact: true });
    await tabTo(page, add, 30);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('arrow keys move between days in the month grid, and Enter plans a meal on that day', async ({ authenticatedPage: page }) => {
    await openSeeded(page, '/home/meal-plan');
    await page.goto('/home/meal-plan');
    const days = page.locator('button[data-day]');
    await expect(days).toHaveCount(42);
    await expect(page.locator('button[data-day][tabindex="0"]')).toHaveCount(1);

    const now = new Date();
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const iso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const expectOn = (date: Date) => expect(page.locator(`button[data-day="${iso(date)}"]`)).toBeFocused();

    // One Tab stop for the grid: today. The other days are reached with the arrows.
    await tabTo(page, page.locator('button[data-day][aria-current="date"]'));
    await expectOn(now);
    await page.keyboard.press('ArrowRight');
    await expectOn(new Date(y, m, d + 1));
    // Two weeks on can be next month: the grid follows, and focus stays on the day.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expectOn(new Date(y, m, d + 15));
    await expect(page.locator('button[data-day][tabindex="0"]')).toHaveCount(1);

    await page.keyboard.press('PageDown');
    const target = new Date(y, m, d + 15);
    const last = new Date(target.getFullYear(), target.getMonth() + 2, 0).getDate();
    const next = new Date(target.getFullYear(), target.getMonth() + 1, Math.min(target.getDate(), last));
    await expectOn(next);
    await expect(page.locator('pp-meal-plan-calendar h2')).toHaveText(
      new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(next)
    );

    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Date')).toHaveValue(new Intl.DateTimeFormat('en-US').format(next));
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expectOn(next);
  });

  test('a cart item is a checkbox that Space ticks off, keeping focus on it', async ({ authenticatedPage: page }) => {
    await openSeeded(page, '/home/cart');
    await page.goto('/home/cart');
    const milk = () => page.getByRole('checkbox', { name: /Milk/ }).first();

    await tabTo(page, milk());
    await expect(milk()).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Space');

    await expect(page.locator('.cart-card.checked').filter({ hasText: 'Milk' }).first()).toBeFocused();
    await expect(page.locator('.cart-card.checked').filter({ hasText: 'Milk' }).first()).toHaveAttribute('aria-checked', 'true');
  });
});

test.describe('keyboard (voice overlay)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the overlay takes focus, keeps Tab inside, and Escape closes it and returns focus', async ({ authenticatedPage: page }) => {
    // Headless Chromium has no speech recognition: a stand-in that never hears anything.
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>)['SpeechRecognition'] = class {
        start() {}
        stop() {}
        abort() {}
      };
    });
    await openSeeded(page, '/home/inventory');
    const mic = page.getByRole('button', { name: 'Voice commands' });
    await mic.click();

    const overlay = page.getByRole('dialog', { name: 'Listening...' });
    await expect(overlay).toBeVisible();
    await expect(overlay.getByRole('button', { name: 'Stop listening' })).toBeFocused();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      expect(await overlay.evaluate(el => el.contains(document.activeElement))).toBe(true);
    }

    // Escape closes the innermost thing first: the tooltip that keyboard focus shows, then the overlay.
    const tooltips = page.locator('.mat-mdc-tooltip');
    // In the page is not enough: Escape is only the tooltip's once it shows, a moment after it is added.
    await expect(page.locator('.mat-mdc-tooltip-show')).toHaveText('Stop listening');
    await expect(tooltips).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(tooltips).toHaveCount(0);
    await expect(overlay).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overlay).toBeHidden();
    await expect(mic).toBeFocused();
  });
});
