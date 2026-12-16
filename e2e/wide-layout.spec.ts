import { test, expect } from './fixtures';
import { openSeeded, SEEDED_SCREENS } from './seed';

// From 600 px the navigation rail takes width from every screen, while the
// screens' own breakpoints still go by the viewport. Nothing may scroll
// sideways, least of all just above a breakpoint (600 and 900 px).

for (const width of [600, 768, 900, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('no /home screen scrolls sideways', async ({ authenticatedPage: page }) => {
      test.setTimeout(90_000);
      await openSeeded(page);
      const overflowing: string[] = [];
      for (const { path, ready } of SEEDED_SCREENS) {
        await page.goto(path);
        // Seeded content, not an empty or loading state, is what gets measured.
        await expect(ready(page), `seeded content on ${path}`).toBeVisible();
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
