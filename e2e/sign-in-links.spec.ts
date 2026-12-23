import { test as plain, expect, Page } from '@playwright/test';
import { test, testUser } from './fixtures';

/** A signed-out browser and a server that knows one user. Returns the rows added to the users table. */
async function serve(page: Page, options: { hasProfile?: boolean } = {}): Promise<unknown[]> {
  const profiles: unknown[] = [];
  await page.route('**/auth/v1/**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(testUser) })
  );
  await page.route('**/rest/v1/**', route => {
    const request = route.request();
    const users = request.url().includes('/rest/v1/users');
    if (request.method() !== 'GET') {
      if (users && request.method() === 'POST') profiles.push(request.postDataJSON());
      return route.fulfill({ status: 201, contentType: 'application/json', body: '' });
    }
    const body = users && options.hasProfile ? [{ id: testUser.id }] : [];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  return profiles;
}

const session =
  'access_token=link-token&expires_in=3600&refresh_token=link-refresh&token_type=bearer';
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).first();

plain.describe('Coming back from Google or GitHub', () => {
  plain(
    'signs in, cleans the address and creates the profile a password sign-in would',
    async ({ page }) => {
      const profiles = await serve(page);
      await page.goto(`/home#${session}&provider_token=secret`);

      await expect(heading(page, 'Inventory')).toBeVisible();
      await expect(page).toHaveURL(/\/home\/inventory$/);
      await expect(page.locator('mat-snack-bar-container')).toContainText('Signed in successfully');
      await expect
        .poll(() => profiles)
        .toEqual([expect.objectContaining({ id: testUser.id, email: testUser.email })]);
    }
  );

  plain('leaves an existing profile alone', async ({ page }) => {
    const profiles = await serve(page, { hasProfile: true });
    const lookup = page.waitForResponse(/\/rest\/v1\/users/);
    await page.goto(`/home#${session}`);
    await expect(heading(page, 'Inventory')).toBeVisible();
    await lookup;
    await page.waitForTimeout(300);
    expect(profiles).toEqual([]);
  });

  plain('says so when it was cancelled', async ({ page }) => {
    await serve(page);
    await page.goto('/home#error=access_denied&error_description=The+user+denied+access');
    await expect(page).toHaveURL(/\/auth\/login\?returnUrl=%2Fhome%2Finventory$/);
    await expect(page.locator('mat-snack-bar-container')).toContainText(
      'The sign-in was not completed. Try again.'
    );
  });

  plain('does not pass on the tokens of a link that no longer works', async ({ page }) => {
    await serve(page);
    await page.route('**/auth/v1/user', route =>
      route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'session_not_found', message: 'Session not found' }),
      })
    );
    await page.goto(`/home#${session}`);
    await expect(page).toHaveURL(/\/auth\/login\?returnUrl=%2Fhome%2Finventory$/);
    await expect(page.locator('mat-snack-bar-container')).toContainText(
      'The sign-in was not completed. Try again.'
    );
  });
});

plain.describe('The link in a password email', () => {
  plain('opens the form for a new password', async ({ page }) => {
    await serve(page);
    await page.goto(`/auth/reset-password#${session}&type=recovery`);
    await page.locator('input[name="password"]').fill('new-secret-1');
    await page.locator('input[name="confirmPassword"]').fill('new-secret-1');
    const update = page.waitForRequest(
      r => r.url().includes('/auth/v1/user') && r.method() === 'PUT'
    );
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    );
    await page.waitForTimeout(700);
    expect(await page.locator('mat-snack-bar-container').allInnerTexts()).toEqual([]);
    await page.getByRole('button', { name: 'Update Password' }).click();
    expect((await update).postDataJSON()).toMatchObject({ password: 'new-secret-1' });
    expect((await update).headers()['authorization']).toBe('Bearer link-token');
    await expect(heading(page, 'Inventory')).toBeVisible();
  });

  plain('offers a new one when it has expired', async ({ page }) => {
    await serve(page);
    await page.goto(
      '/auth/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    await expect(page.getByTestId('reset-link-invalid')).toBeVisible();
  });
});

plain('a page that needs an account opens after signing in', async ({ page }) => {
  await serve(page, { hasProfile: true });
  await page.route('**/auth/v1/token**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 't',
        refresh_token: 'r',
        token_type: 'bearer',
        expires_in: 3600,
        user: testUser,
      }),
    })
  );
  await page.goto('/home/recipes');
  await expect(page).toHaveURL(/\/auth\/login/);
  await page.locator('input[name="email"]').fill(testUser.email);
  await page.locator('input[name="password"]').fill('secret-1');
  await page.locator('button[type="submit"]').click();
  await expect(heading(page, 'Recipes')).toBeVisible();
});

test.describe('While signed in', () => {
  test('coming back to the tab does not announce a sign-in again', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/home/inventory');
    await expect(heading(page, 'Inventory')).toBeVisible();
    const toast = page.locator('mat-snack-bar-container');
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    );
    await page.waitForTimeout(1000);
    expect(await toast.allInnerTexts()).toEqual([]); // Not toHaveCount, which would wait until it is gone.
  });

  test('signing out leaves the app and forgets the session', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/home/inventory');
    await expect(heading(page, 'Inventory')).toBeVisible();
    await page.getByRole('button', { name: /user menu/i }).click();
    await page.getByRole('menuitem', { name: 'Sign Out' }).click();

    // The first-run guide has a "Welcome" heading too, so look for the form.
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await expect(page.locator('mat-snack-bar-container')).toContainText('Signed out');
    expect(
      await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('auth-token')))
    ).toEqual([]);

    await page.goBack();
    await expect(page).toHaveURL(/\/auth\/login/);
    await expect(heading(page, 'Inventory')).toHaveCount(0);
  });
});
