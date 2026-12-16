import AxeBuilder from '@axe-core/playwright';
import { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// U8 (IMPLEMENTATION_PLAN.md): axe reports no serious or critical issue on any
// /home screen, in both themes. Runs on the desktop `chromium` project and the
// `mobile` (Pixel 7) project. The screens show seeded data (e2e/seed.ts), so
// cards, chips and their actions are scanned, not just empty states.

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface Screen {
  path: string;
  /** Something seeded that must be on screen, so the scan never runs on an empty page. */
  ready: (page: Page) => Locator;
  /** Puts the screen in a state worth scanning too, e.g. an item ticked off. */
  prepare?: (page: Page) => Promise<void>;
}

const SCREENS: Screen[] = [
  { path: '/home/inventory', ready: page => page.locator('.list-card').filter({ hasText: 'Tomatoes' }) },
  { path: '/home/ingredients', ready: page => page.locator('.list-card').filter({ hasText: 'Basil' }) },
  { path: '/home/recipes', ready: page => page.locator('.list-card').filter({ hasText: 'Tomato pasta' }) },
  { path: '/home/recipes/meal', ready: page => page.locator('.meal-card').filter({ hasText: /Tomato pasta|Rice pudding/ }) },
  { path: '/home/meal-plan', ready: page => page.getByText('Tomato pasta').first() },
  {
    path: '/home/meal-plan/shopping-list',
    ready: page => page.getByText('Milk').first(),
    prepare: page => page.getByRole('checkbox', { name: 'Milk' }).check(),
  },
  { path: '/home/nutrition', ready: page => page.getByRole('tab', { name: 'Today' }) },
  {
    path: '/home/cart',
    ready: page => page.getByText('Milk').first(),
    // Ticked-off items are styled differently: scan both kinds.
    prepare: page => page.getByRole('checkbox', { name: /Milk/ }).first().click(),
  },
  { path: '/home/settings', ready: page => page.getByRole('combobox').first() },
  { path: '/home/profile', ready: page => page.getByRole('heading', { name: 'Profile' }) },
];

/** Waits until nothing is mid-transition, so colour checks see final colours. Endless loops (spinners) are ignored. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity)
  );
}

/** Serious and critical violations on the page, one line per element. */
async function scan(page: Page, where: string, include?: string): Promise<string[]> {
  await settle(page);
  const builder = new AxeBuilder({ page }).withTags(WCAG);
  if (include) builder.include(include);
  const { violations } = await builder.analyze();
  return violations
    .filter(v => v.impact === 'serious' || v.impact === 'critical')
    .flatMap(v => v.nodes.map(n => `${where}  ${v.id} (${v.impact})  ${n.target.join(' ')}\n    ${n.failureSummary?.split('\n')[1]?.trim() ?? v.help}`));
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`accessibility, ${theme} theme`, () => {
    test.beforeEach(async ({ authenticatedPage: page }) => {
      await page.addInitScript(t => localStorage.setItem('pp-theme', t), theme);
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('every /home screen has no serious or critical axe issue', async ({ authenticatedPage: page }) => {
      test.setTimeout(120_000);
      await openSeeded(page);
      const problems: string[] = [];
      for (const { path, ready, prepare } of SCREENS) {
        await page.goto(path);
        await expect(ready(page), `seeded content on ${path}`).toBeVisible();
        await prepare?.(page);
        problems.push(...(await scan(page, path)));
      }
      expect(problems, problems.join('\n')).toEqual([]);
    });

    test('the edit sheets and dialogs have no serious or critical axe issue', async ({ authenticatedPage: page }) => {
      test.setTimeout(90_000);
      await openSeeded(page, '/home/inventory');
      const problems: string[] = [];
      const open = async (path: string, card: string, what: string) => {
        await page.goto(path);
        await page.locator('.list-card').filter({ hasText: card }).getByRole('button', { name: card, exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        problems.push(...(await scan(page, what, 'mat-dialog-container, mat-bottom-sheet-container')));
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      };
      await open('/home/inventory', 'Tomatoes', 'inventory edit');
      await open('/home/ingredients', 'Basil', 'ingredient edit');
      await open('/home/recipes', 'Tomato pasta', 'recipe edit');
      expect(problems, problems.join('\n')).toEqual([]);
    });
  });
}
