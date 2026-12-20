import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { FlowTimeoutError } from '../core/flow.ts';
import { HTMLHarness } from '../core/public.ts';
import { PlaywrightEnvironment } from './environment.ts';

class DialogPart extends HTMLHarness {
  static hostSelector = { role: 'dialog' } as const;
}
class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}
class TriggerPart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-trigger]';

  // Eager field, lazy locator — building the harness queues nothing.
  content = this.documentRoot().getHarness(DialogPart);

  open() {
    return this.createFlow().click().return(this.content);
  }
}

// The dialog renders 250ms AFTER the trigger click: a flow that interleaved
// steps through drained native awaits would query a DOM that does not exist
// yet, while sequential step execution lets each locator auto-wait.
const FIXTURE = `<!doctype html><html><body>
<button data-slot="dialog-trigger" id="t1">Open</button>
<button data-slot="button">Save</button>
<script>
document.getElementById('t1').addEventListener('click', () => {
  document.getElementById('t1').setAttribute('aria-controls', 't1-dialog');
  setTimeout(() => {
    const d = document.createElement('div');
    d.id = 't1-dialog';
    d.setAttribute('role', 'dialog');
    d.innerHTML = '<h2>Late Dialog</h2><button data-slot="button">OK</button>';
    document.body.append(d);
  }, 250);
});
</script>
</body></html>`;

test('open() resolves to the dialog harness and later steps see the late DOM', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const dialog = await env.getHarness(TriggerPart).open();
  expect(dialog).toBeInstanceOf(DialogPart);
  expect(await dialog.textContent()).toContain('Late Dialog');
});

test('root() re-points subsequent steps and until() polls late DOM', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const trigger = env.getHarness(TriggerPart);
  const visible = await env
    .createFlow(trigger.host as Locator)
    .click()
    .root(trigger.content.host)
    .until((loc) => loc.isVisible());
  expect(visible).toBe(true);
});

test('until() fails with FlowTimeoutError when the predicate never holds', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const trigger = env.getHarness(TriggerPart);
  await expect(
    env
      .createFlow(trigger.host as Locator)
      .click()
      .until(() => false, { timeout: 150 })
      .execute(),
  ).rejects.toThrow(FlowTimeoutError);
});

test('press lands the key on whatever the page has focused', async ({
  page,
}) => {
  await page.setContent(
    `<!doctype html><html><body>
<input data-slot="button" />
<script>
document.querySelector('input').addEventListener('keydown', (event) => {
  window.pressed = event.key;
});
</script>
</body></html>`,
  );
  const env = PlaywrightEnvironment.fromPage(page);
  await page.locator('input').focus();

  await env.getHarness(Button.with('Save')).press('Escape');
  expect(await page.evaluate(() => (window as any).pressed)).toBe('Escape');
});

test('press delivers a modifier combination as keydown flags', async ({
  page,
}) => {
  await page.setContent(
    `<!doctype html><html><body>
<input data-slot="button" />
<script>
document.querySelector('input').addEventListener('keydown', (event) => {
  window.pressed = { key: event.key, ctrl: event.ctrlKey };
});
</script>
</body></html>`,
  );
  const env = PlaywrightEnvironment.fromPage(page);
  await page.locator('input').focus();

  await env.getHarness(Button.with('Save')).press('Control+a');
  expect(await page.evaluate(() => (window as any).pressed)).toEqual({
    key: 'a',
    ctrl: true,
  });
});

test('read() stores into the context consumed by returnWith()', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const trigger = env.getHarness(TriggerPart);
  const controls = await env
    .createFlow(trigger.host as Locator)
    .click()
    .read('controls', (loc) => loc.getAttribute('aria-controls'))
    .returnWith((ctx) => ctx.reads.controls);
  expect(controls).toBe('t1-dialog');
});