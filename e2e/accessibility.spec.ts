import AxeBuilder from '@axe-core/playwright';
import { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openSeeded, SEEDED_SCREENS } from './seed';

// U8 (IMPLEMENTATION_PLAN.md): axe reports no serious or critical issue on any
// /home screen, in both themes. Runs on the desktop `chromium` project and the
// `mobile` (Pixel 7) project. The screens show seeded data (e2e/seed.ts), so
// cards, chips and their actions are scanned, not just empty states.

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Puts a screen in a state worth scanning too, e.g. an item ticked off. */
const PREPARE: Record<string, (page: Page) => Promise<void>> = {
  '/home/meal-plan/shopping-list': page => page.getByRole('checkbox', { name: 'Milk' }).check(),
  // Ticked-off items are styled differently: scan both kinds.
  '/home/cart': page => page.getByRole('checkbox', { name: /Milk/ }).first().click(),
};

/**
 * Waits for the fonts, because axe reads an icon's ligature ("kitchen") as visible text until the
 * icon font has loaded. Then waits until nothing is mid-transition, so colour checks see final
 * colours. Endless loops (spinners) are ignored.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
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
      for (const { path, ready } of SEEDED_SCREENS) {
        await page.goto(path);
        await expect(ready(page), `seeded content on ${path}`).toBeVisible();
        await PREPARE[path]?.(page);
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

/** Screens for signed-out users, outside the /home shell. */
const AUTH_SCREENS = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password'];

for (const theme of ['dark', 'light'] as const) {
  test(`signed-out screens have no serious or critical axe issue, ${theme} theme`, async ({ page }) => {
    await page.addInitScript(t => localStorage.setItem('pp-theme', t), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const problems: string[] = [];
    for (const path of AUTH_SCREENS) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(path));
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      problems.push(...(await scan(page, path)));
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

// Screen reader users jump between headings, so every screen names itself in
// one h1 and never skips a level below it.
test('every /home screen has one h1, and its headings do not skip a level', async ({ authenticatedPage: page }) => {
  test.setTimeout(90_000);
  await openSeeded(page);
  const problems: string[] = [];
  for (const { path, ready } of SEEDED_SCREENS) {
    await page.goto(path);
    await expect(ready(page), `seeded content on ${path}`).toBeVisible();
    const headings = await page.locator('.home-content').getByRole('heading').evaluateAll(els =>
      els.map(el => ({ level: Number(el.tagName[1]), text: el.textContent!.trim() }))
    );
    const outline = headings.map(h => `h${h.level} "${h.text}"`).join(', ') || 'none';
    const skips = headings.some((h, i) => h.level > (i === 0 ? 1 : headings[i - 1].level + 1));
    if (headings.filter(h => h.level === 1).length !== 1 || skips) problems.push(`${path}: ${outline}`);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
