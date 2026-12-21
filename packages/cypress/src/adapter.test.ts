import { expect, test } from '@playwright/test';
import { HTMLHarness } from '@antischematic/dombledor';
import type { Action, HarnessLoader } from '@antischematic/dombledor';
import { UnsupportedKeyError } from '@antischematic/dombledor';
import type {
  CypressAction,
  CypressChainable,
  CypressLocator,
  QueryOp,
} from './environment.ts';
import { CypressEnvironment, scanOps } from './environment.ts';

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
  // The fake emulates the registered harnessScan query WITHOUT a queue: the
  // scan runs once, and a miss (or a predicate that never holds) throws the
  // OLD synchronous message instead of retrying to a budget — the same end
  // state the real runner reaches, minus the retry banner.
  harnessScan(
    ops: QueryOp[],
    _timeout?: number,
    predicate?: (element: Element) => boolean,
  ): FakeChainable {
    const found = scanOps(ops, this.subject);
    const element = found[0] ?? null;
    if (element == null || (predicate && !predicate(element))) {
      throw new Error(
        `Timed out waiting for element matching: ${ops
          .map((op) => op.op)
          .join(' -> ')}${predicate ? ' (predicate never held)' : ''}`,
      );
    }
    return new FakeChainable(this.log, found);
  }

  private record(op: QueryOp): FakeChainable {
    this.log.push(op);
    return this;
  }
}

class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}
class Clicker extends HTMLHarness {
  static hostSelector = '[data-slot=button]';

  *clickAndName() {
    yield* this.click();
    return 'done';
  }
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
    // The fake has no queue: a failing should(cb) throws synchronously out of
    // the link, so there is no fail listener to reject through.
    onFail: (_listener: (error: unknown) => void) => {},
    // The strict scan seam: the same fake query emulation the chainable's
    // harnessScan provides, anchored at the subject.
    scan: (
      ops: QueryOp[],
      timeout?: number,
      predicate?: (element: Element) => boolean,
    ) => new FakeChainable(log, subject).harnessScan(ops, timeout, predicate),
    // Page-level: cy.press resolves no subject, so it records the key only.
    press: (key: string) => {
      log.push({ op: 'press', key });
      return new FakeChainable(log, subject);
    },
  };
  return { env: CypressEnvironment.fromCy(cyLike), log };
}

/**
 * The queue-native stand-in for `await` against the fake: a harness action is
 * linked with `.then`, and the fake runs that callback synchronously, so the
 * captured value is the resolved one. A real Cypress run cannot do this — the
 * callback's value only exists inside the queue — which is why specs assert
 * inside `.then` instead.
 */
function settled<T>(action: Action<T>): T | undefined {
  let value: T | undefined;
  (action as unknown as CypressAction<T>).then((resolved) => {
    value = resolved;
  });
  return value;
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

test('role name matching applies at scan time', () => {
  // Structural fakes expose attributes through getAttribute (see aria.ts).
  const fakeDialog = (text: string) => ({
    getAttribute: (name: string) => (name === 'role' ? 'dialog' : null),
    textContent: text,
  });
  const { env } = makeEnv([fakeDialog('Nope'), fakeDialog('Confirm')]);
  const dialog = env.getHarness(RadixDialog.with({ name: 'Confirm' }));
  expect(settled(dialog.textContent())).toBe('Confirm');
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

test('actions queue only the action command on the resolved subject', () => {
  const { env, log } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  settled(button.click());
  settled(button.fill('hi'));
  expect(log.map((entry) => entry.op)).toEqual(['click', 'type']);
  expect(log[0]).toEqual({ op: 'click', options: {} });
  expect(log.at(-1)).toEqual({ op: 'type', text: 'hi', options: { force: false } });
});

test('press is page-level: cy.press with no subject resolution', () => {
  const { env, log } = makeEnv([saveButton]);
  const harness = env.getHarness(Button.with('Save'));
  settled(harness.press('Escape'));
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

test('evaluate actions read from the resolved subject', () => {
  const { env } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  expect(settled(button.textContent())).toBe('Save');
  expect(settled(button.getAttribute('id'))).toBe('b1');
  expect(settled(button.getAttribute('missing'))).toBeNull();
});

test('missing elements fail element-expecting reads; isVisible is immediate', () => {
  const { env } = makeEnv([]);
  const button = env.getHarness(Button.with('Save'));
  // Playwright baseline: element-expecting reads wait then fail (here the
  // fake's should(cb) throws at once instead of retrying to a budget). The
  // unit is BUILT at construction, so the miss surfaces synchronously.
  expect(() => button.textContent()).toThrow(
    /Timed out waiting for element matching/,
  );
  expect(() => button.getAttribute('id')).toThrow(
    /Timed out waiting for element matching/,
  );
  // isVisible is the one immediate read: false when the element is absent.
  expect(settled(button.isVisible())).toBe(false);
});

test('documentRootLoader resolves against the root producer', () => {
  const { env, log } = makeEnv([saveButton]);
  const root = env.documentRootLoader();
  const button = root.getHarness(Button);
  expect((button.host as CypressLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=button]' },
  ]);
  expect(settled(button.getAttribute('id'))).toBe('b1');
  expect(log.map((entry) => entry.op)).toEqual([]);
});

test('a drained generator chains steps and passes the value through', () => {
  const { env, log } = makeEnv([saveButton]);
  const clicker = env.getHarness(Clicker.with('Save'));
  expect(settled(clicker.clickAndName())).toBe('done');
  expect(log.map((entry) => entry.op)).toEqual(['click']);
});

test('absent attributes on a resolved element are the only null', () => {
  const { env } = makeEnv([saveButton]);
  const button = env.getHarness(Button.with('Save'));
  expect(settled(button.getAttribute('id'))).toBe('b1');
  expect(settled(button.getAttribute('missing'))).toBeNull();
});

test('fromGlobalCy wires the global cy shape into the runtime seam', async () => {
  const log: QueryOp[] = [];
  let failEvent: unknown;
  let failListener: ((error: unknown) => void) | null = null;
  const globalCy = {
    root: () => new FakeChainable(log, []),
    wrap: (value: unknown) => new FakeChainable(log, value),
    on: (event: 'fail', listener: (error: unknown) => void) => {
      failEvent = event;
      failListener = listener;
    },
    press: (key: string) => {
      log.push({ op: 'press', key });
      return new FakeChainable(log, []);
    },
  };
  const env = CypressEnvironment.fromGlobalCy(globalCy);
  // The consumer shape: the environment as a loader, nothing more.
  const loader: HarnessLoader<CypressLocator> = env;
  // The immediate read needs no fail listener: absent is false, not a failure.
  expect(settled(loader.getHarness(Button).isVisible())).toBe(false);
  expect(failEvent).toBeUndefined();
  // The fail listener is the only place a command failure is observable —
  // Cypress skips every later command, so a bridge that never registers it
  // would hang. Reached through the locator's promise-native read, the one
  // TestLocator surface a harness does not front.
  const host = loader.getHarness(Button).host as CypressLocator;
  await expect(host.textContent()).rejects.toThrow(
    /Timed out waiting for element matching/,
  );
  expect(failEvent).toBe('fail');
  expect(typeof failListener).toBe('function');
  // Linked, not awaited: the unit builds on first use and the fake runs the
  // callback synchronously.
  loader.getHarness(Button).press('Enter').then(() => {});
  expect(log.at(-1)).toEqual({ op: 'press', key: 'Enter' });
});