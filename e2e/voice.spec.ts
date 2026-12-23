import AxeBuilder from '@axe-core/playwright';
import { Page } from '@playwright/test';
import { test, expect, settle } from './fixtures';
import { openSeeded } from './seed';

// "Add ingredient" used to say "Unknown navigation target", and a search was announced but never done.

/** Presses the voice button and speaks. Like a real browser, this one stops listening after a sentence. */
async function say(page: Page, sentence: string): Promise<void> {
  await page.getByRole('button', { name: 'Voice commands' }).click();
  await expect(page.getByRole('dialog', { name: 'Listening...' })).toBeVisible();
  await page.evaluate(
    transcript => (window as unknown as { hear(text: string): void }).hear(transcript),
    sentence
  );
}

test.beforeEach(async ({ authenticatedPage: page }) => {
  await page.addInitScript(() => {
    class Recognition {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        (window as unknown as { hear(text: string): void }).hear = transcript => {
          const result = Object.assign([{ transcript, confidence: 0.9 }], { isFinal: true });
          this.onresult?.({ results: [result] });
          setTimeout(() => this.onend?.(), 20);
        };
      }
      stop() {
        setTimeout(() => this.onend?.());
      }
    }
    Object.assign(window, { SpeechRecognition: Recognition, webkitSpeechRecognition: Recognition });
  });
  await openSeeded(page, '/home/settings');
});

test('"Add ingredient" opens the form, ready to type in', async ({ authenticatedPage: page }) => {
  await say(page, 'add ingredient');

  await expect(page).toHaveURL(/\/home\/ingredients/);
  const form = page.getByRole('dialog', { name: /ingredient/i });
  await expect(form).toBeVisible();
  await expect(page.locator('.voice-overlay')).toHaveCount(0);
  await settle(page);
  expect(await form.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await form.getByLabel(/name/i).first().fill('Saffron');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.list-card').filter({ hasText: 'Saffron' })).toBeVisible();
});

test('"Search" shows what was asked for, from another page and on the list itself', async ({
  authenticatedPage: page,
}) => {
  const cards = page.locator('.list-card');
  await say(page, 'search for rice');
  await expect(page).toHaveURL(/\/home\/inventory/);
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Rice');
  await expect(page.getByLabel('Search')).toHaveValue('rice');
  await expect(page.locator('.voice-overlay')).toHaveCount(0);

  await say(page, 'Look for tomatoes.');
  await expect(cards).toContainText('Tomatoes');
  await expect(cards).toHaveCount(1);

  await say(page, 'search recipes for pudding');
  await expect(page).toHaveURL(/\/home\/recipes/);
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Rice pudding');
});

test('"Show commands" lists what can be said, until it is closed', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await say(page, 'show commands');

  const help = page.getByRole('dialog', { name: 'Voice commands' });
  await expect(help).toContainText('Find recipe pasta');
  await settle(page);
  const axe = await new AxeBuilder({ page }).include('.voice-overlay').analyze();
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  const box = (await help.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(844);

  await help.getByRole('button', { name: 'Close' }).click();
  await expect(help).toHaveCount(0);
});
