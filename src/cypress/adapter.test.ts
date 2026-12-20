import { expect, test } from '@playwright/test';
import { HTMLHarness } from '../core/public.ts';
import { UnsupportedKeyError } from '../core/keys.ts';
import type { CypressChainable, CypressLocator, QueryOp } from './environment.ts';
import { CypressEnvironment } from './environment.ts';

// Fake-driven tests: the fake chainable records every queued command and
// invokes `then`/`should` callbacks synchronously, so lowering and action
// composition are observable without Cypress or a browser. The fake has no
// sleep, so a should(cb) that throws (missing element, predicate never
// holding) surfaces as an immediate failure instead of a framework retry —
// the same end state, reached without the retry budget.

class FakeChainable implements CypressChainable<any> {
  constructor(
    private readonly log: QueryOp[],
    private readonly subject: unknown,
  ) {}

  then(
    onFulfilled?: (subject: any) => unknown,
    onRejected?: (error: unknown) => unknown,
  ): FakeChainable {
    try {
      const result = onFulfilled?.(this.subject);
      const next =
        result instanceof FakeChainable
          ? result.subject
          : result !== undefined
            ? result
            : this.subject;
      return new FakeChainable(this.log, next);
    } catch (error) {
      if (!onRejected) {
        throw error;
      }
      onRejected(error);
      return this;
    }
  }

  should(
    callback: (subject: any) => unknown,
    _options?: Record<string, unknown>,
  ): FakeChainable {
    const result = callback(this.subject);
    return new FakeChainable(
      this.log,
      result !== undefined ? result : this.subject,
    );
  }
  click(options?: Record<string, unknown>) {
    return this.record({ op: 'click', options });
  }
  type(text: string, options?: Record<string, unknown>) {
    return this.record({ op: 'type', text, options });
  }
  check(options?: Record<string, unknown>) {
    return this.record({ op: 'check', options });
  }
  uncheck(options?: Record<string, unknown>) {
    return this.record({ op: 'uncheck', options });
  }
  clear() {
    return this.record({ op: 'clear' });
  }
  focus() {
    return this.record({ op: 'focus' });
  }
  blur() {
    return this.record({ op: 'blur' });
  }
  select(values: unknown, options?: Record<string, unknown>) {
    return this.record({ op: 'select', values, options });
  }
  trigger(eventType: string, ...args: unknown[]) {
    return this.record({ op: 'trigger', eventType, args });
  }

  private record(op: QueryOp): FakeChainable {
    this.log.push(op);
    return this;
  }
}

class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}
class RadixDialog extends HTMLHarness {
  static hostSelector = { role: 'dialog' } as const;
}
class DialogClose extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-close]';
}
class DialogOverlay extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-overlay]';
}

const saveButton = {
  textContent: 'Save',
  getAttribute: (name: string) => (name === 'id' ? 'b1' : null),
};

function makeEnv(subject: unknown[] = []) {
  const log: QueryOp[] = [];
  const cyLike = {
    root: () => new FakeChainable(log, subject),
    wrap: (value: unknown) => new FakeChainable(log, value),
    // The fake has no queue: a failing should(cb) throws synchronously and
    // the bridges' try/catch rejects, so the fail listener has nothing to do.
    onFail: (_listener: (error: unknown) => void) => {},
    // Page-level: cy.press resolves no subject, so it records the key only.
    press: (key: string) => {
      log.push({ op: 'press', key });
      return new FakeChainable(log, subject);
    },
  };
  return { env: CypressEnvironment.fromCy(cyLike), log };
}

test('string host lowers to locator plus text filter', () => {
  const { env } = makeEnv();
  const button = env.getHarness(Button.with('Save'));
  expect((button.host as CypressLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=button]' },
    { op: 'filter', hasText: 'Save' },
  ]);
});

test('object role host anchors with role options', () => {
  const { env } = makeEnv();
  const dialog = env.getHarness(RadixDialog.with({ name: 'Confirm' }));
  // The name option rides along in the recorded op; the scan applies it as a
  // filter step (see applyOps), so no separate filter op is recorded.
  expect((dialog.host as CypressLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: { name: 'Confirm' } },
  ]);
});

test('role name matching applies at scan time', async () => {
  // Structural fakes expose attributes through getAttribute (see aria.ts).
  const fakeDialog = (text: string) => ({
    getAttribute: (name: string) => (name === 'role' ? 'dialog' : null),
    textContent: text,
  });
  const { env } = makeEnv([fakeDialog('Nope'), fakeDialog('Confirm')]);
  const dialog = env.getHarness(RadixDialog.with({ name: 'Confirm' }));
  expect(await dialog.textContent()).toBe('Confirm');
});

test('id intersects with the object host anchor', () => {
  const { env } = makeEnv();
  const dialog = env.getHarness(RadixDialog.with({ id: 'ctl-0' }));
  expect((dialog.host as CypressLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
    { op: 'and', other: [{ op: 'locator', selector: '[id="ctl-0"]' }] },
  ]);
});

test('nested content query filters by descendant', () => {
  const { env } = makeEnv();
  const dialog = env.getHarness(RadixDialog.with(Button.with('Submit')));
  expect((dialog.host as CypressLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
    {
      op: 'filter',
      has: [
        { op: 'locator', selector: '[data-slot=button]' },
        { op: 'filter', hasText: 'Submit' },
      ],
    },
  ]);
});

test('multiple queries race with or then first', () => {
  const { env } = makeEnv();
  const closer = env.getHarness(DialogClose, DialogOverlay);
  expect((closer.host as CypressLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=dialog-close]' },
    {
      op: 'or',
      other: [{ op: 'locator', selector: '[data-slot=dialog-overlay]' }],
    },
    { op: 'first' },
  ]);
});

test('actions queue only the action command on the resolved subject', async () => {
  const { env, log } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  await button.click();
  await button.fill('hi');
  expect(log.map((entry) => entry.op)).toEqual(['click', 'type']);
  expect(log[0]).toEqual({ op: 'click', options: {} });
  expect(log.at(-1)).toEqual({ op: 'type', text: 'hi', options: { force: false } });
});

test('press is page-level: cy.press with no subject resolution', async () => {
  const { env, log } = makeEnv([saveButton]);
  const harness = env.getHarness(Button.with('Save'));
  await harness.press('Escape');
  expect(log).toEqual([{ op: 'press', key: 'Escape' }]);
});

test('press rejects a combination before enqueueing anything', async () => {
  const { env, log } = makeEnv([saveButton]);
  const harness = env.getHarness(Button.with('Save'));
  expect(() => harness.press('Control+a')).toThrow(UnsupportedKeyError);
  expect(() => harness.press('Control+a')).toThrow(/Press the keys in sequence/);
  expect(log).toEqual([]);
});

test('press rejects a key cy.press cannot deliver before enqueueing anything', async () => {
  const { env, log } = makeEnv([saveButton]);
  const harness = env.getHarness(Button.with('Save'));
  expect(() => harness.press('F5')).toThrow(UnsupportedKeyError);
  expect(() => harness.press('F5')).toThrow(/ArrowRight/);
  expect(log).toEqual([]);
});

test('evaluate actions read from the resolved subject', async () => {
  const { env } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  expect(await button.textContent()).toBe('Save');
  expect(await button.getAttribute('id')).toBe('b1');
  expect(await button.getAttribute('missing')).toBeNull();
});

test('missing elements fail element-expecting reads; isVisible is immediate', async () => {
  const { env } = makeEnv([]);
  const button = env.getHarness(Button.with('Save'));
  // Playwright baseline: element-expecting reads wait then fail (here the
  // fake's should(cb) throws at once instead of retrying to a budget).
  const flow = env.createFlow(button.host as CypressLocator);
  await expect(flow.textContent().execute()).rejects.toThrow(
    /Timed out waiting for element matching/,
  );
  await expect(flow.getAttribute('id').execute()).rejects.toThrow(
    /Timed out waiting for element matching/,
  );
  // isVisible is the one immediate read: false when the element is absent.
  expect(await button.isVisible()).toBe(false);
});

test('documentRootEnvironment resolves against the root producer', async () => {
  const { env, log } = makeEnv([saveButton]);
  const root = env.documentRootEnvironment();
  const button = root.getHarness(Button);
  expect((button.host as CypressLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=button]' },
  ]);
  expect(await button.getAttribute('id')).toBe('b1');
  expect(log.map((entry) => entry.op)).toEqual([]);
});

test('flows chain steps in one pipeline and pass the return value through', async () => {
  const { env, log } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  const result = await env
    .createFlow(button.host as CypressLocator)
    .click()
    .return('done');
  expect(result).toBe('done');
  expect(log.map((entry) => entry.op)).toEqual(['click']);
});

test('absent attributes on a resolved element are the only null', async () => {
  const { env } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  expect(await button.getAttribute('id')).toBe('b1');
  expect(await button.getAttribute('missing')).toBeNull();
});