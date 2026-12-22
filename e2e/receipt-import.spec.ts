import { jsPDF } from 'jspdf';
import { test, expect, openAuthenticated } from './fixtures';

test('imports a real digital PDF and rejects a renamed duplicate', async ({
  authenticatedPage: page,
}) => {
  await openAuthenticated(page, '/home/inventory');
  const pdf = new jsPDF();
  pdf.text('DOCUMENTO 12/12/2026 1234', 10, 10);
  pdf.text('E2E OATS', 10, 20);
  pdf.text('3,40', 180, 20);
  pdf.text('TOTAL 3,40', 10, 30);
  const buffer = Buffer.from(pdf.output('arraybuffer'));
  async function upload(name: string) {
    await page.locator('pp-fab-menu button.mat-mdc-fab').click();
    await page.getByRole('menuitem', { name: 'Import receipt' }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .locator('input[type=file]')
      .setInputFiles({ name, mimeType: 'application/pdf', buffer });
    return dialog;
  }
  let dialog = await upload('receipt.pdf');
  await expect(dialog.getByRole('button', { name: 'Add 1 to inventory' })).toBeEnabled({
    timeout: 30_000,
  });
  await dialog.getByRole('button', { name: 'Add 1 to inventory' }).click();
  await expect(page.getByRole('button', { name: 'E2E OATS', exact: true })).toBeVisible();
  dialog = await upload('renamed.pdf');
  await expect(dialog.getByRole('alert')).toContainText(/already.*import/i);
  await expect(dialog.getByRole('button', { name: /Add .* to inventory/ })).toBeDisabled();
});

test('opens a shared receipt for review and removes it from the transient inbox', async ({
  authenticatedPage: page,
}) => {
  await openAuthenticated(page, '/home/inventory');
  const id = await page.evaluate(async () => {
    const id = crypto.randomUUID();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('pantrypal-share-inbox', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('receipts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('receipts', 'readwrite');
      tx.objectStore('receipts').put(
        { text: 'E2E SHARED OATS 2,10\nTOTAL 2,10', createdAt: Date.now() },
        id
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return id;
  });
  await page.goto('/home/inventory?sharedReceipt=' + id);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Add 1 to inventory' })).toBeEnabled();
  await expect(page).not.toHaveURL(/sharedReceipt=/);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'E2E SHARED OATS', exact: true })).toHaveCount(0);
});
