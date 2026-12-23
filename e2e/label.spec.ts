import AxeBuilder from '@axe-core/playwright';
import { test, expect, settle } from './fixtures';
import { openSeeded } from './seed';

// F8 (IMPLEMENTATION_PLAN.md): homemade and bulk items get a label, and scanning it opens the item.

test('a label made for a homemade item opens that item when it is scanned', async ({
  authenticatedPage: page,
}) => {
  // A camera that films whatever QR code the test holds up. Without the browser's own detector the
  // app uses the bundled one, which is the same in every browser.
  await page.addInitScript(() => {
    delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 480;
    const draw = canvas.getContext('2d')!;
    const state = window as unknown as { heldUp?: HTMLImageElement };
    setInterval(() => {
      draw.fillStyle = 'white';
      draw.fillRect(0, 0, 480, 480);
      if (state.heldUp) draw.drawImage(state.heldUp, 40, 40, 400, 400);
    }, 50);
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20);
  });
  await openSeeded(page, '/home/inventory');

  await page.locator('pp-fab-menu button.mat-mdc-fab').click();
  await page.getByRole('menuitem', { name: 'Add Inventory Item' }).click();
  const form = page.getByRole('dialog', { name: 'Add Inventory Item' });
  await expect(form.getByRole('button', { name: 'Make a label' })).toBeDisabled();
  await form.getByLabel('Ingredient').first().fill('Homemade pesto');
  await form.getByRole('button', { name: 'Make a label' }).click();

  const label = page.getByRole('dialog', { name: 'Label' });
  await expect(label).toContainText('Homemade pesto');
  await expect(label).toContainText('Save the item too');
  await settle(page);
  const axe = await new AxeBuilder({ page }).include('pp-label-dialog').analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  // Hold the printed label up to the camera, not the one on the screen.
  const [printed] = await Promise.all([
    page.waitForEvent('popup'),
    label.getByRole('button', { name: 'Print label' }).click(),
  ]);
  await expect(printed.locator('strong')).toHaveText('Homemade pesto');
  const svg = await printed
    .locator('svg')
    .evaluate(el => new XMLSerializer().serializeToString(el));
  await printed.close();
  await page.evaluate(
    async source => {
      const image = new Image(400, 400);
      image.src = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
      await image.decode();
      (window as unknown as { heldUp: HTMLImageElement }).heldUp = image;
    },
    svg.replace('<svg ', '<svg width="400" height="400" ')
  );

  await label.getByRole('button', { name: 'Close' }).click();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.list-card').filter({ hasText: 'Homemade pesto' })).toBeVisible();

  await page.locator('pp-fab-menu button.mat-mdc-fab').click();
  await page.getByRole('menuitem', { name: 'Scan Barcode' }).click();
  const item = page.getByRole('dialog', { name: 'Edit Inventory Item' });
  await expect(item).toBeVisible({ timeout: 10_000 });
  await expect(item.getByLabel('Barcode')).toHaveValue(/^PP-/);
  await expect(item.getByRole('button', { name: 'Fetch' })).toBeDisabled();
});
