import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { HTMLHarness } from '@antischematic/dombledor';
import { PlaywrightEnvironment } from './environment.ts';

declare global {
  interface Window {
    clicks: string[];
  }
}

class ButtonPart extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}
class DialogClosePart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-close]';
}
class DialogTitlePart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-title]';
}
class DialogOverlayPart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-overlay]';
}
class BadgePart extends HTMLHarness {
  static hostSelector = '[data-slot=badge]';
}
// No core selector of its own: only legal as the *inner* half of a content
// query, never as a host in its right.
class DescendantOnly extends HTMLHarness {
  static hostSelector = {};
}
class MiniDialog extends HTMLHarness {
  static hostSelector = { role: 'dialog' } as const;

  // The overlay portals as a sibling of the content, so it is only reachable
  // from the document root: re-root the query there.
  *close() {
    const closer = this.documentRoot()
      .getHarness(DialogClosePart, DialogOverlayPart);
    yield* closer.click();
  }
}
class MiniTrigger extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-trigger]';

  // Eager field, lazy locator: building the harness queues nothing.
  content = this.documentRoot().getHarness(MiniDialog);

  *open() {
    yield* this.click();
    return this.content;
  }
}

const FIXTURE = `<!doctype html><html><body>
<style>[data-slot=dialog-overlay]{position:fixed;inset:0}</style>
<button data-slot="dialog-trigger" id="t1">Open</button>
<button data-slot="button" data-mark="save">Save</button>
<button data-slot="button" data-mark="dup1">Duplicate</button>
<button data-slot="button" data-mark="dup2">Duplicate</button>
<button data-slot="button" data-mark="delegate">Delegate</button>
<button data-slot="button" data-mark="boom">Boom</button>
<button data-slot="button" data-mark="wrap">Wrap</button>
<script>
window.clicks = [];
function bind(el) {
  el.addEventListener('click', () => {
    window.clicks.push(el.dataset.mark);
    if (el.dataset.mark === 't1-overlay') removeDialog();
  });
}
function removeDialog() {
  const dialog = document.getElementById('t1-dialog');
  const overlay = document.getElementById('t1-overlay');
  dialog && dialog.remove();
  overlay && overlay.remove();
}
document.querySelectorAll('[data-mark]').forEach(bind);
document.getElementById('t1').addEventListener('click', (e) => {
  const t = e.currentTarget;
  t.setAttribute('aria-controls', 't1-dialog');
  const o = document.createElement('div');
  o.id = 't1-overlay';
  o.dataset.slot = 'dialog-overlay';
  o.dataset.mark = 't1-overlay';
  const d = document.createElement('div');
  d.id = 't1-dialog';
  d.setAttribute('role', 'dialog');
  d.dataset.slot = 'dialog-content';
  d.innerHTML = '<h2 data-slot="dialog-title">Mini Dialog</h2>' +
    '<button data-slot="button">Submit<span data-slot="badge">3</span></button>' +
    '<button data-slot="dialog-close" data-mark="t1-close">Close</button>';
  document.body.append(o, d);
  bind(o);
  d.querySelector('[data-slot=dialog-close]').addEventListener('click', () => {
    window.clicks.push('t1-close');
    removeDialog();
  });
});
</script>
</body></html>`;

test('trigger open resolves the exact dialog and close races overlay-first', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const dialog = await env.getHarness(MiniTrigger).open();
  expect(await dialog.getAttribute('id')).toBe('t1-dialog');
  expect(await dialog.isVisible()).toBe(true);
  expect(dialog).toBeInstanceOf(MiniDialog);

  // overlay precedes the close button in DOM, so the race picks it
  await dialog.close();
  expect(await page.locator('#t1-dialog').count()).toBe(0);
  expect(await page.evaluate(() => window.clicks)).toEqual(['t1-overlay']);
});

test('content filter finds a dialog by descendant', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);
  await env.getHarness(MiniTrigger).click();

  const dialog = env.getHarness(MiniDialog.with(ButtonPart.with('Submit')));
  expect(await dialog.getAttribute('id')).toBe('t1-dialog');
});

test('text content and visibility flow through the harness', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const save = env.getHarness(ButtonPart.with('Save'));
  expect(await save.textContent()).toBe('Save');
  expect(await save.isVisible()).toBe(true);
  await save.click();
  expect(await page.evaluate(() => window.clicks)).toEqual(['save']);
});

// The runner records a locator's whole chain, so any prefix on the lowering
// root shows up in every trace, waiting log and error message. These pins are
// the human-readable form — exactly what the runner prints.
test('document queries lower without a root prefix', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  expect(String(env.getHarness(ButtonPart).host)).toBe(
    `locator('[data-slot=button]')`,
  );
  expect(String(env.getHarness(ButtonPart.with('Save')).host)).toBe(
    `locator('[data-slot=button]').filter({ hasText: 'Save' })`,
  );
  expect(String(env.getHarness(MiniDialog).host)).toBe(`getByRole('dialog')`);
  expect(
    String(env.getHarness(MiniDialog.with(ButtonPart.with('Submit'))).host),
  ).toBe(
    `getByRole('dialog').filter({ has: locator('[data-slot=button]').filter({ hasText: 'Submit' }) })`,
  );

  // Component scoping still holds: a child lowers under its host.
  const dialog = env.createEnvironment(
    env.getHarness(MiniDialog).host as Locator,
  );
  expect(String(dialog.getHarness(DialogTitlePart).host)).toBe(
    `getByRole('dialog').locator('[data-slot=dialog-title]')`,
  );

  // The document escape hatch is a document scope, so it stays prefix-free.
  expect(
    String(
      env.documentRootLoader().getHarness(DialogClosePart).host,
    ),
  ).toBe(`locator('[data-slot=dialog-close]')`);
});

test('the root is the page itself, and a query with no core selector throws', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  // No stand-in scope and no synthetic html locator: the document root IS the
  // page, so nothing is stamped onto the recorded chain.
  expect(env.root).toBe(page);
  expect(env.documentRoot()).toBe(page);

  // A narrowed root escapes back to the same page rather than to a locator
  // built from itself.
  const narrowed = env.createEnvironment(
    env.getHarness(ButtonPart.with('Save')).host as Locator,
  );
  expect(narrowed.documentRoot()).toBe(page);

  // The root is only ever a QueryRoot, so a query that names no core selector
  // has no valid lowering — rejected, not silently dropped. Algebra-only hosts
  // (nth/first/last) fail the same way.
  expect(() => env.getHarness(DescendantOnly)).toThrow(/core selector/);
  expect(() =>
    env.getHarness(DescendantOnly.with({ content: BadgePart.with('3') })),
  ).toThrow(/core selector/);
});

test('strict mode violations surface from actions', async ({ page }) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  const duplicates = env.getHarness(ButtonPart.with('Duplicate'));
  await expect(Promise.resolve(duplicates.click())).rejects.toThrow(
    /strict mode violation/,
  );
});

test('content filter lowers against the document, not the narrowed root', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);
  await env.getHarness(MiniTrigger).click();

  // filter({has}) re-roots its inner locator under the candidate, so a content
  // query lowered off the dialog host would carry a prefix that can never
  // match inside it.
  const dialog = env.createEnvironment(
    env.getHarness(MiniDialog).host as Locator,
  );
  const submit = dialog.getHarness(
    ButtonPart.with({ content: BadgePart.with('3') }),
  );
  expect(String(submit.host)).toBe(
    `getByRole('dialog').locator('[data-slot=button]').filter({ has: locator('[data-slot=badge]').filter({ hasText: '3' }) })`,
  );
  expect(await submit.isVisible()).toBe(true);
});

test('getHarnessAtIndex pins the indexed match among real duplicates', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  expect(
    await env.getHarnessAtIndex(1, ButtonPart).getAttribute('data-mark'),
  ).toBe('dup1');
  expect(
    await env.getHarnessAtIndex(2, ButtonPart).getAttribute('data-mark'),
  ).toBe('dup2');
  // A filtered single-match query keeps index 0 valid.
  expect(
    await env
      .getHarnessAtIndex(0, ButtonPart.with('Save'))
      .getAttribute('data-mark'),
  ).toBe('save');
});

test('getHarnessAtIndex builds lazily and waits for a late-appended match', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  // The dialog appends its Submit button last, so index 6 does not exist
  // yet: building the harness must not resolve, or this would throw here.
  const submit = env.getHarnessAtIndex(6, ButtonPart);
  await env.getHarness(MiniTrigger).click();
  expect(await submit.textContent()).toContain('Submit');
  // The earlier indices are unaffected by the appended element.
  expect(
    await env.getHarnessAtIndex(0, ButtonPart).getAttribute('data-mark'),
  ).toBe('save');
});

test('getChildLoader scopes queries under the resolved host', async ({
  page,
}) => {
  await page.setContent(FIXTURE);
  const env = PlaywrightEnvironment.fromPage(page);

  // Built before the dialog exists: the child only records ops.
  const inDialog = env.getChildLoader(MiniDialog);
  await env.getHarness(MiniTrigger).click();

  // Six buttons match at document scope (a strict violation); under the
  // dialog host exactly one does — Submit.
  expect(await inDialog.getHarness(DialogTitlePart).textContent()).toBe(
    'Mini Dialog',
  );
  expect(await inDialog.getHarness(ButtonPart).textContent()).toContain(
    'Submit',
  );
});

// Generator authoring. The drain here is the native-Promise loop; Cypress
// supplies a chainable pump instead and pins the same three behaviours.
//
// `HarnessFor<H>` is the contract on both sides: a test's `getHarness` hands
// one back, and a harness method declares one as a parameter. Generator methods
// read as `Drainable`, so a test awaits them and a class body `yield*`s them —
// a drainable is both thenable and iterable.
//
// The one thing to get right is rooting. A harness fetched inside a harness is
// re-rooted under that harness's host, so nested fetches need `documentRoot()`
// or the selectors stack.
test.describe('playwright adapter (generator drains)', () => {
  class LeafPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *mark() {
      yield* this.click();
      return yield* this.getAttribute('data-mark');
    }
  }

  // The authoring class is the whole story: the test's
  // `env.getHarness(LeafPart…)` is already this type, so no cast is needed at
  // the call site.
  class CallerPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *callWith(target: LeafPart) {
      const mark = yield* target.mark();
      return `called:${mark}`;
    }
  }

  // In-body composition fetches its own leaf and yields straight into it.
  // `documentRoot()` because a harness fetched inside a harness is re-rooted
  // under that harness's host, which would nest the selectors.
  class MiddlePart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *middle() {
      return yield* this.documentRoot().getHarness(LeafPart.with('Save')).mark();
    }
  }

  // Delegation inlines into the single drain the test awaits.
  class RootPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *delegate() {
      const mark = yield* this.documentRoot()
        .getHarness(MiddlePart.with('Delegate'))
        .middle();
      return `root:${mark}`;
    }
  }

  class ThrowingPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *boom() {
      yield* this.click();
      throw new Error('boom from the drain');
    }
  }

  class WrappingPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *wrap(inner: ThrowingPart) {
      return yield* inner.boom();
    }
  }

  test('a harness passed as an argument drains inside the callee', async ({
    page,
  }) => {
    await page.setContent(FIXTURE);
    const env = PlaywrightEnvironment.fromPage(page);

    const out = await env
      .getHarness(CallerPart.with('Delegate'))
      .callWith(env.getHarness(LeafPart.with('Save')));

    expect(out).toBe('called:save');
    expect(await page.evaluate(() => window.clicks)).toEqual(['save']);
  });

  test('nested yield* composes into the single awaited drain', async ({
    page,
  }) => {
    await page.setContent(FIXTURE);
    const env = PlaywrightEnvironment.fromPage(page);

    const out = await env.getHarness(RootPart.with('Delegate')).delegate();

    expect(out).toBe('root:save');
    expect(await page.evaluate(() => window.clicks)).toEqual(['save']);
  });

  test('an error thrown in the innermost generator rejects the outer await', async ({
    page,
  }) => {
    await page.setContent(FIXTURE);
    const env = PlaywrightEnvironment.fromPage(page);

    await expect(
      env
        .getHarness(WrappingPart.with('Wrap'))
        .wrap(env.getHarness(ThrowingPart.with('Boom'))),
    ).rejects.toThrow('boom from the drain');

    expect(await page.evaluate(() => window.clicks)).toEqual(['boom']);
  });
});

