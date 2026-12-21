import { expect, test } from '@playwright/test';
import type { Action } from './action.ts';
import { promiseAction } from './action.ts';
import type { BoundingBox, TestLocator } from './actions.ts';
import { HarnessEnvironment } from './environment.ts';
import { FlowBuilder, sequentialExecutor } from './flow.ts';
import type { ParsedKey } from './keys.ts';
import { Harness, HTMLHarness } from './harness.ts';
import type {
  FilterOptions,
  RoleOptions,
  TextMatch,
  TextOptions,
} from './locator.ts';
import { HarnessPredicate } from './predicate.ts';
import type { HarnessFilters, WithQuery } from './predicate.ts';

interface Op {
  op: string;
  [key: string]: unknown;
}

class FakeLocator implements TestLocator<FakeLocator> {
  constructor(readonly ops: Op[] = []) {}

  private extend(op: Op): FakeLocator {
    return new FakeLocator([...this.ops, op]);
  }

  locator(selector: string) {
    return this.extend({ op: 'locator', selector });
  }
  getByRole(role: string, options?: RoleOptions) {
    return this.extend({ op: 'getByRole', role, options });
  }
  getByText(text: TextMatch, options?: TextOptions) {
    return this.extend({ op: 'getByText', text, options });
  }
  getByLabel(label: TextMatch, options?: TextOptions) {
    return this.extend({ op: 'getByLabel', label, options });
  }
  getByPlaceholder(placeholder: TextMatch, options?: TextOptions) {
    return this.extend({ op: 'getByPlaceholder', placeholder, options });
  }
  getByAltText(altText: TextMatch, options?: TextOptions) {
    return this.extend({ op: 'getByAltText', altText, options });
  }
  getByTitle(title: TextMatch, options?: TextOptions) {
    return this.extend({ op: 'getByTitle', title, options });
  }
  getByTestId(testId: string) {
    return this.extend({ op: 'getByTestId', testId });
  }
  filter(options: FilterOptions<FakeLocator>) {
    return this.extend({
      op: 'filter',
      ...(options.hasText != null ? { hasText: options.hasText } : {}),
      ...(options.has ? { has: options.has.ops } : {}),
    });
  }
  and(other: FakeLocator) {
    return this.extend({ op: 'and', other: other.ops });
  }
  or(other: FakeLocator) {
    return this.extend({ op: 'or', other: other.ops });
  }
  first() {
    return this.extend({ op: 'first' });
  }
  last() {
    return this.extend({ op: 'last' });
  }
  nth(index: number) {
    return this.extend({ op: 'nth', index });
  }

  blur(): Promise<void> {
    return this.act('blur');
  }
  boundingBox(): Promise<BoundingBox | null> {
    return this.act('boundingBox').then(() => null);
  }
  check(): Promise<void> {
    return this.act('check');
  }
  clear(): Promise<void> {
    return this.act('clear');
  }
  click(): Promise<void> {
    return this.act('click');
  }
  dispatchEvent(): Promise<void> {
    return this.act('dispatchEvent');
  }
  fill(): Promise<void> {
    return this.act('fill');
  }
  focus(): Promise<void> {
    return this.act('focus');
  }
  getAttribute(): Promise<string | null> {
    return this.act('getAttribute').then(() => null);
  }
  hover(): Promise<void> {
    return this.act('hover');
  }
  isVisible(): Promise<boolean> {
    return this.act('isVisible').then(() => true);
  }
  selectOption(): Promise<string[]> {
    return this.act('selectOption').then(() => []);
  }
  textContent(): Promise<string | null> {
    return this.act('textContent').then(() => 'text');
  }

  private act(name: string): Promise<void> {
    this.ops.push({ op: `action:${name}` });
    return Promise.resolve();
  }
}

// getHarness re-roots through createEnvironment, so the harness's own
// environment is a sibling instance: the keyboard log is shared, not per-env.
const pressedKeys: ParsedKey[] = [];

// The flow is a module-private builder, exactly as a real backend keeps it:
// `action` is the only seam a harness ever crosses.
function flowAt(root: FakeLocator) {
  return new FlowBuilder([], root, sequentialExecutor);
}

class FakeEnvironment extends HarnessEnvironment<FakeLocator> {
  createEnvironment(element: FakeLocator) {
    return new FakeEnvironment(element);
  }
  documentRoot() {
    return new FakeLocator();
  }
  action<T>(name: string, host: FakeLocator, args: unknown[]): Action<T> {
    return (flowAt(host) as any)[name](...args);
  }
  keyboardPress(key: ParsedKey): Action<void> {
    pressedKeys.push(key);
    return promiseAction(Promise.resolve());
  }
}

class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}
class DialogClose extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-close]';
}
class DialogOverlay extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-overlay]';
}
class DialogTitle extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-title]';
}
class RadixDialog extends HTMLHarness {
  static hostSelector = { role: 'dialog' } satisfies HarnessFilters;
}

interface DialogOptions extends HarnessFilters {
  title?: TextMatch;
}

class Dialog extends Harness {
  static hostSelector = { role: 'dialog' } satisfies HarnessFilters;

  static with(query: WithQuery<DialogOptions>) {
    const predicate = new HarnessPredicate<Dialog>(query, Dialog);
    const { title } = predicate.data as DialogOptions;
    return predicate.addOption('title', title, (value) =>
      DialogTitle.with({ text: value }),
    );
  }
}

class Unanchored extends HTMLHarness {
  static hostSelector = { text: 'x' } satisfies HarnessFilters;
}

const env = () => new FakeEnvironment(new FakeLocator());

test('string host lowers to locator plus text filter', () => {
  const harness = env().getHarness(Button.with('Save'));
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=button]' },
    { op: 'filter', hasText: 'Save' },
  ]);
});

test('object role host anchors with role options', () => {
  const harness = env().getHarness(
    RadixDialog.with({ name: 'Confirm', exact: true }),
  );
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: { name: 'Confirm', exact: true } },
  ]);
});

test('string host plus role intersects', () => {
  const harness = env().getHarness(Button.with({ role: 'button', name: 'Save' }));
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=button]' },
    {
      op: 'and',
      other: [{ op: 'getByRole', role: 'button', options: { name: 'Save' } }],
    },
  ]);
});

test('id intersects with the object host anchor', () => {
  const harness = env().getHarness(RadixDialog.with({ id: 'ctl-0' }));
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
    { op: 'and', other: [{ op: 'locator', selector: '[id="ctl-0"]' }] },
  ]);
});

test('composed option routes into a content filter', () => {
  const harness = env().getHarness(Dialog.with({ title: 'New Email' }));
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
    {
      op: 'filter',
      has: [
        { op: 'locator', selector: '[data-slot=dialog-title]' },
        { op: 'filter', hasText: 'New Email' },
      ],
    },
  ]);
});

test('nested content query filters by descendant', () => {
  const harness = env().getHarness(RadixDialog.with(Button.with('Submit')));
  expect((harness.host as FakeLocator).ops).toEqual([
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
  const harness = env().getHarness(
    DialogClose.with('Close'),
    DialogOverlay,
  );
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=dialog-close]' },
    { op: 'filter', hasText: 'Close' },
    { op: 'or', other: [{ op: 'locator', selector: '[data-slot=dialog-overlay]' }] },
    { op: 'first' },
  ]);
});

test('actions delegate to the host locator', async () => {
  const harness = env().getHarness(Button.with('Save'));
  await harness.click();
  expect((harness.host as FakeLocator).ops.at(-1)).toEqual({ op: 'action:click' });
});

test('press is page-level: it never touches the host locator', async () => {
  const harness = env().getHarness(Button.with('Save'));
  await harness.press('Escape');
  expect(pressedKeys.at(-1)).toEqual({ modifiers: [], key: 'Escape' });
  expect(
    (harness.host as FakeLocator).ops.some((op) => op.op === 'action:press'),
  ).toBe(false);
});

test('press reaches the seam already parsed, modifiers in order', async () => {
  const harness = env().getHarness(Button.with('Save'));
  await harness.press('Control+Shift+a');
  expect(pressedKeys.at(-1)).toEqual({
    modifiers: ['Control', 'Shift'],
    key: 'a',
  });
});

test('until hands the predicate the harness host', async () => {
  const harness = env().getHarness(Button.with('Save'));
  expect(await harness.until((host) => host === harness.host)).toBe(true);
});

test('read stores into the context returnWith consumes', async () => {
  const mark = await new FlowBuilder([], new FakeLocator(), sequentialExecutor)
    .click()
    .read('mark', () => 'save')
    .read('text', (loc) => loc.textContent())
    .returnWith((context) => context.reads)
    .execute();
  expect(mark).toEqual({ mark: 'save', text: 'text' });
});

test('locatorFor defers resolution until invoked', () => {
  const locate = env().locatorFor(Button.with('Save'));
  const harness = locate();
  expect((harness.host as FakeLocator).ops).toHaveLength(2);
});

test('unanchored object host throws', () => {
  expect(() => env().getHarness(Unanchored.with('y'))).toThrow(
    /hostSelector/,
  );
});

test('getChildLoader roots the child at the resolved host', () => {
  const child = env().getChildLoader(RadixDialog);
  expect((child.root as FakeLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
  ]);
});

test('getChildLoader scopes queries to the resolved host', () => {
  const title = env().getChildLoader(RadixDialog).getHarness(DialogTitle);
  expect((title.host as FakeLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
    { op: 'locator', selector: '[data-slot=dialog-title]' },
  ]);
});

test('getHarnessAtIndex pins the host to the indexed match', () => {
  const harness = env().getHarnessAtIndex(1, Button.with('Save'));
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'locator', selector: '[data-slot=button]' },
    { op: 'filter', hasText: 'Save' },
    { op: 'nth', index: 1 },
  ]);
});

test('getHarnessAtIndex works with object hosts', () => {
  const harness = env().getHarnessAtIndex(0, RadixDialog);
  expect((harness.host as FakeLocator).ops).toEqual([
    { op: 'getByRole', role: 'dialog', options: {} },
    { op: 'nth', index: 0 },
  ]);
});
