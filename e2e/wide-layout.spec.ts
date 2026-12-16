import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// From 600 px the navigation rail takes width from every screen, while the
// screens' own breakpoints still go by the viewport. Nothing may scroll
// sideways, least of all just above a breakpoint (600 and 900 px).

const SCREENS = [
  '/home/inventory',
  '/home/ingredients',
  '/home/recipes',
  '/home/recipes/meal',
  '/home/meal-plan',
  '/home/meal-plan/shopping-list',
  '/home/nutrition',
  '/home/cart',
  '/home/settings',
  '/home/profile',
];

for (const width of [600, 768, 900, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('no /home screen scrolls sideways', async ({ authenticatedPage: page }) => {
      test.setTimeout(90_000);
      await openSeeded(page);
      const overflowing: string[] = [];
      for (const path of SCREENS) {
        await page.goto(path);
        await expect(page.locator('.home-content')).toBeVisible();
        // Seeded content, not an empty state, must be on the list screens.
        if (path === '/home/inventory') await expect(page.getByText('Tomatoes').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const sizes = await page.evaluate(() => {
          const content = document.querySelector('.home-content')!;
          return {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            content: content.scrollWidth - content.clientWidth,
          };
        });
        if (sizes.page > 0 || sizes.content > 0) overflowing.push(`${path}: page +${sizes.page}px, content +${sizes.content}px`);
      }
      expect(overflowing).toEqual([]);
    });
  });
}
