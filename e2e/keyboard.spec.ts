import { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// U8 (IMPLEMENTATION_PLAN.md): every card and slot can be reached with Tab and
// opened with Enter (or toggled with Space), like with a mouse. axe checks names
// and contrast; it does not press keys, so this spec does.

/**
 * Presses Tab until `target` has focus, starting from the top of the page. The
 * month grid has a button per empty meal slot, so a day can be far down the order.
 */
async function tabTo(page: Page, target: Locator, maxTabs = 300): Promise<void> {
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

  test('an empty meal slot is a labelled button that opens the add dialog', async ({ authenticatedPage: page }) => {
    await openSeeded(page, '/home/meal-plan');
    await page.goto('/home/meal-plan');
    const slot = page.locator('.calendar-day.today').getByRole('button', { name: /^Add Breakfast on / });

    await tabTo(page, slot);
    // Empty slots are hidden until hover; keyboard focus shows them too.
    await expect(slot).toHaveCSS('opacity', '1');
    await page.keyboard.press('Enter');

    await expect(page.getByRole('dialog')).toBeVisible();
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
