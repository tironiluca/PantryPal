import { test, expect, openAuthenticated } from './fixtures';

// U3 (IMPLEMENTATION_PLAN.md): background work stays quiet, a manual sync
// confirms, and toasts never cover the navigation or the FABs.

const toast = '.mat-mdc-snack-bar-container';

test.describe('status and feedback', () => {
  test('the background sync after sign-in shows no toast', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    // The sign-in sync pushes the seeded row; the old code then announced
    // "Synced: 1 pushed, 0 pulled" for 3 s, about 2 s after load. Watch the
    // whole window instead of checking a single moment.
    // (A one-time "item migrated" toast for the seeded guest row may show; that is F6, not sync.)
    const seen: string[] = [];
    for (let elapsed = 0; elapsed < 6000; elapsed += 250) {
      seen.push(...(await page.locator(toast).allTextContents()));
      await page.waitForTimeout(250);
    }
    expect(seen.filter(text => /sync|pushed|pulled/i.test(text))).toEqual([]);
    // The sync did run: nothing is left unsynced.
    await expect(page.locator('pp-sync-status .mat-badge-content')).toBeHidden();
  });

  test('a manual sync confirms its result, and the sync button has a name', async ({ authenticatedPage: page }) => {
    await openAuthenticated(page, '/home/inventory');
    const syncButton = page.locator('pp-sync-status button');
    await expect(syncButton).toHaveAttribute('aria-label', /sync/i);

    await syncButton.click();
    await expect(page.locator(toast).filter({ hasText: /up to date|Synced:/ })).toBeVisible();
  });

  test.describe('on a wide screen', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('a toast sits at the bottom, clear of the navigation rail', async ({ authenticatedPage: page }) => {
      await openAuthenticated(page, '/home/inventory');
      await page.locator('pp-sync-status button').click();
      const syncToast = page.locator(toast).filter({ hasText: /up to date|Synced:/ });
      await expect(syncToast).toBeVisible();
      const toastBox = (await syncToast.locator('.mdc-snackbar__surface').boundingBox())!;
      const navBox = (await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox())!;

      // No bottom bar to rise above: the toast keeps its usual 8 px gap (plus Material's own margin).
      expect(800 - (toastBox.y + toastBox.height)).toBeLessThanOrEqual(32);
      expect(toastBox.x).toBeGreaterThanOrEqual(navBox.x + navBox.width);
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the FABs move above a toast instead of being covered', async ({ authenticatedPage: page }) => {
      await openAuthenticated(page, '/home/inventory');
      await page.locator('pp-sync-status button').click();
      const syncToast = page.locator(toast).filter({ hasText: /up to date|Synced:/ });
      await expect(syncToast).toBeVisible();
      const toastBox = await syncToast.locator('.mdc-snackbar__surface').boundingBox();
      // Wait for the FABs' move to finish.
      await page.waitForTimeout(400);
      const fabBox = await page.locator('pp-fab-menu button.mat-mdc-fab').boundingBox();

      expect(fabBox!.y + fabBox!.height).toBeLessThanOrEqual(toastBox!.y);
    });
  });
});
