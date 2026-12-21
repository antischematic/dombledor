import { expect, test } from '@playwright/test';
import { FlowTimeoutError } from '@antischematic/dombledor';
import { HTMLHarness } from '@antischematic/dombledor';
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

  // A generator, not a pipeline: `await` is illegal in a non-async generator,
  // so every step is a `yield*` and the drain loop is what awaits them.
  *open() {
    yield* this.click();
    return this.content;
  }
}
class LedgerPart extends HTMLHarness {
  static hostSelector = '[data-slot=button]';

  // FIVE sequential yields — action, read, read, action, read — each resumed
  // value carried into the next step.
  *record() {
    yield* this.click();
    const text = yield* this.textContent();
    const mark = yield* this.getAttribute('data-mark');
    yield* this.hover();
    const visible = yield* this.isVisible();
    return { text, mark, visible };
  }
}

// The dialog renders 250ms AFTER the trigger click: a composition that
// interleaved steps through drained native awaits would query a DOM that does
// not exist yet, while sequential step execution lets each locator auto-wait.
const FIXTURE = `<!doctype html><html><body>
<button data-slot="dialog-trigger" id="t1">Open</button>
<button data-slot="button" data-mark="save">Save</button>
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

test('until() polls late DOM and resolves true', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const trigger = env.getHarness(TriggerPart);
  await trigger.click();
  expect(await trigger.content.until((host) => host.isVisible())).toBe(true);
});

test('until() fails with FlowTimeoutError when the predicate never holds', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const error = await env
    .getHarness(TriggerPart)
    .until(() => false, { timeout: 150 })
    .then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(FlowTimeoutError);
});

test('a generator drains reads and actions interleaved', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const seen = await env.getHarness(LedgerPart.with('Save')).record();
  expect(seen).toEqual({ text: 'Save', mark: 'save', visible: true });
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