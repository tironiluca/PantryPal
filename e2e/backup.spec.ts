import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures';
import { keepPushes, openSeeded } from './seed';

test('a deleted item comes back from a downloaded backup', async ({ authenticatedPage: page }, testInfo) => {
  const rows = await openSeeded(page);
  await keepPushes(page, rows, 'inventory');
  const onServer = () => rows['inventory'].find(row => row['id'] === 'seed-inv-tomatoes')?.['is_deleted'];
  await page.goto('/home/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^pantrypal-backup-.*\.json$/);
  const path = testInfo.outputPath('backup.json');
  await download.saveAs(path);
  const text = await readFile(path, 'utf8');
  expect(JSON.parse(text).tables.inventory).toHaveLength(4);
  expect(text).not.toContain('@'); // no email address

  // Move around inside the app, as a user does. A reload just after a change can beat the write to disk.
  const openInventory = () => page.getByRole('navigation').getByRole('link', { name: 'Inventory' }).click();
  await openInventory();
  const tomatoes = page.locator('.list-card').filter({ hasText: 'Tomatoes' });
  await tomatoes.getByRole('button', { name: /delete/i }).click();
  await page.getByRole('dialog').getByRole('button', { name: /delete|confirm/i }).click();
  await expect(tomatoes).toHaveCount(0);

  await page.getByRole('button', { name: /last synced|unsynced/i }).click();
  await expect.poll(onServer).toBe(1);
  await page.getByRole('button', { name: /user menu/i }).click();
  await page.getByRole('menuitem', { name: /settings/i }).click();
  await page.getByTestId('backup-file').setInputFiles(path);
  await expect(page.getByText('1 item restored.')).toBeVisible({ timeout: 15_000 });
  await expect.poll(onServer).toBe(0);
  await openInventory();
  await expect(tomatoes).toBeVisible();
});

test('a file that is not a backup is refused', async ({ authenticatedPage: page }) => {
  await openSeeded(page);
  await page.goto('/home/settings');
  await page.getByTestId('backup-file').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.getByText("This file isn't a PantryPal backup.")).toBeVisible();
});

test('the profile page offers a backup next to Delete account', async ({ authenticatedPage: page }) => {
  await openSeeded(page);
  await page.goto('/home/profile');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  expect(download.suggestedFilename()).toContain('pantrypal-backup-');
  await page.getByRole('button', { name: 'Delete Account' }).click();
  await expect(page.getByRole('dialog')).toContainText('download a backup first');
});
