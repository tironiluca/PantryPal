import { test, expect } from './fixtures';

// The app used to stay blank behind the browser's question about notifications until it was answered.
test('the app opens while the question about notifications is still open', async ({
  authenticatedPage: page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'default' });
    Notification.requestPermission = () => {
      document.documentElement.dataset['asked'] = 'yes';
      return new Promise(() => {});
    };
  });
  await page.goto('/home/inventory');

  await expect(page.getByRole('heading', { name: 'Inventory' }).first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-asked', 'yes');
});
