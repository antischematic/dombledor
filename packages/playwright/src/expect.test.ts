import { test } from '@playwright/test';
import { HTMLHarness } from '@antischematic/dombledor';
import { PlaywrightEnvironment } from './environment.ts';
import { expect } from './expect.ts';

const FIXTURE = `
  <button data-slot="button" data-mark="save">Save</button>
  <button data-slot="button" data-mark="cancel">Cancel</button>
`;

class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}

test('toHave resolves when the query matches a visible element', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  await expect(env).toHave(Button.with('Save'));
});

test('not.toHave passes when nothing matches', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  await expect(env).not.toHave(Button.with('Confirm'));
});

test('not.toHave fails while the element is visible', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  await expect(async () => {
    await expect(env).not.toHave(Button.with('Save'), { timeout: 300 });
  }).rejects.toThrow();
});

test('toHave waits for every query in the array, and not.toHave for all of them', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  await expect(env).toHave([Button.with('Save'), Button.with('Cancel')]);
  await expect(env).not.toHave([Button.with('Confirm'), Button.with('Done')]);
});

test('a per-call timeout overrides the matcher default', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const started = Date.now();
  await expect(async () => {
    await expect(env).not.toHave(Button.with('Save'), { timeout: 300 });
  }).rejects.toThrow();

  expect(Date.now() - started).toBeLessThan(2000);
});