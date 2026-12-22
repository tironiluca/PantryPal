import { test, expect } from './fixtures';
import { openSeeded } from './seed';

// F2 (IMPLEMENTATION_PLAN.md): Settings says whether the user's data is in their account.

test('a failed sync leads to what failed, and a retry clears it', async ({
  authenticatedPage: page,
}) => {
  await openSeeded(page, '/home/recipes');
  let refuse = true;
  // The recipe itself is accepted and only its ingredient lines are not, so nothing looked unsynced before.
  await page.route(/\/rest\/v1\/recipe_ingredients\?/, async route => {
    if (route.request().method() !== 'POST' || !refuse) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        code: '42501',
        message: 'new row violates row-level security policy for table "recipe_ingredients"',
      }),
    });
  });

  await page.getByRole('button', { name: 'Tomato pasta', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /save/i }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.sync-button').click();
  await page.getByRole('button', { name: 'Details' }).click();

  await expect(page).toHaveURL(/\/home\/settings$/);
  const card = page.locator('pp-sync-settings');
  await expect(card).toContainText("The last sync didn't finish.");
  await expect(card.getByRole('listitem')).toHaveText([
    /Recipes\s*1 waiting\s*The server refused the data/,
  ]);
  await expect(card).not.toContainText('row-level security');
  await expect(page.locator('pp-sync-status .mat-badge-content')).toHaveText('1');

  refuse = false;
  await card.getByRole('button', { name: 'Sync now' }).click();
  await expect(card).toContainText('Everything here is saved to your account.');
  await expect(card.getByRole('listitem')).toHaveCount(0);
  await expect(page.locator('pp-sync-status .mat-badge-content')).toBeHidden();
});

test('the last complete sync is still known after a reload', async ({
  authenticatedPage: page,
}) => {
  await openSeeded(page);
  const card = page.locator('pp-sync-settings');
  await expect(card).toContainText('Last complete sync:');
  await page.waitForTimeout(500); // the write to disk is batched

  // Nothing answers this time, so only what the device stored can fill the card.
  await page.route('**/rest/v1/**', route => route.abort());
  await page.reload();
  // Reads are retried for about 7 s before they count as failed; the sync then stops at the first table.
  await expect(card).toContainText("Couldn't reach the server.", { timeout: 25_000 });
  await expect(card.getByRole('listitem')).toHaveCount(1);
  await expect(card).toContainText('Last complete sync:');
});
