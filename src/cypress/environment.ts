import type {
  BoundingBox,
  ClickOptions,
  FillOptions,
  SelectOption,
  SelectOptionValues,
  TestLocator,
} from '../core/actions.ts';
import type { Action } from '../core/action.ts';
import { wrapHarness } from '../core/drain.ts';
import type { Drainable, HarnessFor } from '../core/drain.ts';
import { HarnessEnvironment } from '../core/environment.ts';
import { FlowBuilder } from '../core/flow.ts';
import type { FlowExecutor, FlowReads, FlowStep } from '../core/flow.ts';
import type { ParsedKey } from '../core/keys.ts';
import { UnsupportedKeyError } from '../core/keys.ts';
import type {
  AriaRole,
  FilterOptions,
  RoleOptions,
  TextMatch,
  TextOptions,
} from '../core/locator.ts';
import {
  accessibleName,
  attributeCandidates,
  cssCandidates,
  elementText,
  isVisibleElement,
  labelCandidates,
  matchesText,
  roleCandidates,
  testIdCandidates,
  textCandidates,
} from './aria.ts';

// ---------------------------------------------------------------------------
// Minimal structural Cypress surface.
//
// A real Cypress chainable (Cypress.Chainable<JQuery<...>>) does NOT
// structurally satisfy TestLocator — it has no query algebra — so this adapter
// wraps it. The shapes here are the subset of the Cypress API the adapter
// uses; a real run passes the global `cy` through `CypressEnvironment.fromCy`.
// The `cypress` package itself is not a dependency of this package.
// ---------------------------------------------------------------------------

/** One queued Cypress command. Real Cypress commands are thenable. */
export interface CypressChainable<T = any> {
  then(
    onFulfilled?: (subject: T) => unknown,
    onRejected?: (error: unknown) => unknown,
  ): CypressChainable<unknown>;
  should(
    callback: (subject: T) => unknown,
    options?: Record<string, unknown>,
  ): CypressChainable<T>;
  click(options?: Record<string, unknown>): CypressChainable<T>;
  type(text: string, options?: Record<string, unknown>): CypressChainable<T>;
  check(options?: Record<string, unknown>): CypressChainable<T>;
  uncheck(options?: Record<string, unknown>): CypressChainable<T>;
  clear(): CypressChainable<T>;
  focus(): CypressChainable<T>;
  blur(): CypressChainable<T>;
  select(
    values: unknown,
    options?: Record<string, unknown>,
  ): CypressChainable<T>;
  trigger(
    eventType: string,
    ...args: unknown[]
  ): CypressChainable<T>;
}

/**
 * The Cypress surface the adapter needs: a document scope, queue wrapping and
 * a command-failure listener. Retry and timeout ownership live entirely in
 * the framework: queries compile to a throwing `should(cb)` whose retries run
 * under defaultCommandTimeout — the adapter owns no retry loop, no interval
 * and no `wait` primitive.
 *
 * The fail listener is load-bearing for the native-Promise bridges: when a
 * queued command fails, Cypress skips every later command in the chain (the
 * chainable's onRejected never runs), so a bridged Promise would stay pending
 * forever and the runner would mask the real error behind an opaque
 * "Cypress test was stopped" at defaultCommandTimeout (pinned empirically
 * against Cypress 16.6, 2026-12-17). Rejecting from `cy.on('fail')` — which
 * fires in the runner realm, outside the dead queue — surfaces the real
 * message to awaiting test bodies instead.
 */
export interface CypressRuntime {
  root(): CypressChainable;
  wrap(subject: unknown): CypressChainable;
  onFail(listener: (error: unknown) => void): void;
  // The published types put `press` on the runtime (top-level cy), never on
  // Chainable — so the key is never scoped to a subject. It goes to whatever
  // the page has focused (probe-press, 2026-12-18).
  press(key: string): CypressChainable;
}

/** Copy a runner error into a fresh Error so bridges reject with a plain value. */
function toPlainError(error: unknown): Error {
  const message =
    typeof error === 'object' && error !== null && typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : String(error);
  return new Error(message);
}

/**
 * The keys cy.press() actually accepts, probed on Cypress 16.6 (2026-12-18).
 * The mapping is identity — every one of these needs no re-spelling — so the
 * set is the capability allowlist, not a translation table. F1–F12 and bare
 * modifiers are rejected by the runner, and there is no cy.keyboard.down/up to
 * build a combination from, so nothing else is reachable.
 */
const CYPRESS_KEYS: ReadonlySet<string> = new Set([
  'Escape',
  'Enter',
  'Tab',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

function mapCypressKey(key: ParsedKey): string {
  if (key.modifiers.length > 0) {
    throw new UnsupportedKeyError(
      `Unsupported key: ${JSON.stringify([...key.modifiers, key.key].join('+'))}. ` +
        'Cypress sends a single key per press() — there is no keyboard-down/up or ' +
        'combination syntax. Press the keys in sequence instead.',
    );
  }
  if (!CYPRESS_KEYS.has(key.key) && key.key.length !== 1) {
    throw new UnsupportedKeyError(
      `Unsupported key: ${JSON.stringify(key.key)}. cy.press() takes a single ` +
        `character or one of: ${[...CYPRESS_KEYS].join(', ')}.`,
    );
  }
  return key.key;
}

/** Recorded query description — drives the fake-op-log adapter tests and debugging. */
export interface QueryOp {
  op: string;
  [key: string]: unknown;
}

/**
 * Capture side-channel for a produce chain: assertions never change the
 * subject, so the scan result is boxed from inside the should(cb). `immediate`
 * marks the one non-retrying read (isVisible): the scan is captured even when
 * empty and an empty result never throws.
 */
interface ProduceBox {
  found?: Element[];
  immediate?: boolean;
}

// ---------------------------------------------------------------------------
// Pure synchronous scan compilation.
//
// The whole recorded op list evaluates in ONE pure-JS pass over the live DOM
// (aria.ts is the semantics source of truth): `and`/`or`/`filter({has})`
// become set operations instead of joined command chains, and a single
// `should(cb)` retry unit re-runs the ENTIRE scan each attempt — so late DOM
// from an earlier query's match is always visible, with the framework owning
// the retry budget. Subjects are standardized on plain arrays of elements.
// The Cypress AUT runs in an iframe, so everything duck-types across realms.
// ---------------------------------------------------------------------------

function toElements(subject: unknown): Element[] {
  if (subject == null) {
    return [];
  }
  if (Array.isArray(subject)) {
    return subject as Element[];
  }
  if (
    typeof subject === 'object' &&
    typeof (subject as { length?: unknown }).length === 'number'
  ) {
    return Array.from(subject as ArrayLike<Element>);
  }
  return [];
}

function firstElement(subject: unknown): Element | null {
  return toElements(subject)[0] ?? null;
}

function describeOps(ops: readonly QueryOp[]): string {
  return ops.map((op) => op.op).join(' -> ');
}

function applyOps(ops: readonly QueryOp[], roots: ReadonlyArray<unknown>): Element[] {
  let current: Element[] = toElements(roots);
  for (const op of ops) {
    switch (op.op) {
      case 'locator':
        current = cssCandidates(current, op.selector as string);
        break;
      case 'getByRole': {
        // The role engine does not match on accessible names itself; the
        // `name` option is applied here as a filter step (see aria.ts).
        const options = op.options as RoleOptions;
        const candidates = roleCandidates(current, op.role as AriaRole, options);
        current =
          options.name != null
            ? candidates.filter((element) =>
                matchesText(options.name as TextMatch, accessibleName(element), options.exact ?? false),
              )
            : candidates;
        break;
      }
      case 'getByText':
        current = textCandidates(current, op.text as TextMatch, (op.options as TextOptions | undefined)?.exact ?? false);
        break;
      case 'getByLabel':
        current = labelCandidates(current, op.label as TextMatch, (op.options as TextOptions | undefined)?.exact ?? false);
        break;
      case 'getByPlaceholder':
        current = attributeCandidates(current, 'placeholder', op.placeholder as TextMatch, (op.options as TextOptions | undefined)?.exact ?? false);
        break;
      case 'getByAltText':
        current = attributeCandidates(current, 'alt', op.altText as TextMatch, (op.options as TextOptions | undefined)?.exact ?? false);
        break;
      case 'getByTitle':
        current = attributeCandidates(current, 'title', op.title as TextMatch, (op.options as TextOptions | undefined)?.exact ?? false);
        break;
      case 'getByTestId':
        current = testIdCandidates(current, 'data-testid', op.testId as string);
        break;
      case 'filter': {
        if (op.hasText != null) {
          const match = op.hasText as TextMatch;
          current = current.filter((element) => matchesText(match, elementText(element)));
        } else if (op.name != null) {
          const match = op.name as TextMatch;
          const exact = (op.exact as boolean | undefined) ?? false;
          current = current.filter((element) => matchesText(match, accessibleName(element), exact));
        } else if (op.has != null) {
          const inner = op.has as readonly QueryOp[];
          current = current.filter((candidate) =>
            applyOps(inner, [candidate]).length > 0,
          );
        }
        break;
      }
      case 'and':
        current = intersect(toElements(current), toElements(applyOps(op.other as readonly QueryOp[], roots)));
        break;
      case 'or':
        current = union(toElements(current), toElements(applyOps(op.other as readonly QueryOp[], roots)));
        break;
      case 'first':
        current = toElements(current).slice(0, 1);
        break;
      case 'last':
        current = toElements(current).slice(-1);
        break;
      case 'nth': {
        const index = op.index as number;
        const elements = toElements(current);
        current = index < 0 ? elements.slice(index).slice(-1) : elements.slice(index, index + 1);
        break;
      }
      default:
        throw new Error(`Unknown query op: ${JSON.stringify(op)}`);
    }
  }
  return current;
}

function intersect(left: Element[], right: Element[]): Element[] {
  const rightSet = new Set(right);
  return left.filter((element) => rightSet.has(element));
}

function union(left: Element[], right: Element[]): Element[] {
  const merged: Element[] = [];
  for (const element of [...left, ...right]) {
    if (!merged.includes(element)) {
      merged.push(element);
    }
  }
  // PW or() yields DOCUMENT order regardless of operand order (dimension 7).
  return merged.sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
}

function isVisibleSubject(subject: unknown): boolean {
  const element = firstElement(subject);
  return element != null && isVisibleElement(element);
}

function boundingBoxOf(element: Element): BoundingBox {
  const rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

function cypressClickOptions(options: ClickOptions): Record<string, unknown> {
  const mapped: Record<string, unknown> = {
    button: options.button,
    clickCount: options.clickCount,
    delay: options.delay,
    force: options.force,
    position: options.position,
  };
  return Object.fromEntries(
    Object.entries(mapped).filter(([, value]) => value !== undefined),
  );
}

function describeSelected(entry: SelectOption): string {
  return entry.label ?? entry.value ?? String(entry.index ?? '');
}

function normalizeValues(
  values: SelectOptionValues,
): ReadonlyArray<{ label?: string; value?: string; index?: number }> {
  if (typeof values === 'string') {
    return [{ value: values }];
  }
  if (
    Array.isArray(values) &&
    values.every((entry) => typeof entry === 'string')
  ) {
    return (values as readonly string[]).map((value) => ({ value }));
  }
  return values as readonly SelectOption[];
}

function cypressSelectValues(values: SelectOptionValues): unknown {
  const normalized = normalizeValues(values);
  if (normalized.length === 1) {
    const entry = normalized[0];
    return entry.index ?? entry.value ?? entry.label ?? '';
  }
  return normalized.map((entry) => entry.index ?? entry.value ?? entry.label ?? '');
}

// ---------------------------------------------------------------------------
// The locator.
// ---------------------------------------------------------------------------

/**
 * Implements TestLocator over a recorded op list compiled by pure-JS scan.
 *
 * Execution model (pinned empirically against Cypress 16.6, 2026-12-17):
 *
 * - Every element-expecting resolution is ONE `should(cb)` retry unit: the
 *   cb runs the full scan from the root in pure JS; throwing on empty makes
 *   the FRAMEWORK retry under defaultCommandTimeout (no adapter-owned retry),
 *   and never matching fails the test at the framework timeout — the
 *   Playwright wait-then-fail baseline.
 * - The scan result is captured into a box from inside the cb (assertions do
 *   not change the subject); only actions wrap, and only ever plain arrays —
 *   `cy.wrap()` on an EMPTY jQuery collection raises a phantom retrying-query
 *   error that surfaces as an opaque "test was stopped".
 * - `isVisible` is the one immediate read: a single scan, no retry, `false`
 *   when the element is absent (Playwright baseline).
 * - `null` is reserved for an absent ATTRIBUTE on a resolved element.
 *
 * Strictness (conformance dimension 1 follow-up): ACTIONS are strict — a
 * multi-match subject fails with a harness error, matching the Playwright
 * contract (and native cy for strict actions like click). READS still
 * resolve to the FIRST match; only the lenient natives (check/clear act on
 * ALL matches) made the old first-match action rule silently divergent.
 */
export class CypressLocator implements TestLocator<CypressLocator> {
  constructor(
    private readonly runtime: CypressRuntime,
    readonly ops: readonly QueryOp[] = [],
  ) {}

  private extend(op: QueryOp): CypressLocator {
    return new CypressLocator(this.runtime, [...this.ops, op]);
  }

  /**
   * The query chain: root scope -> normalized subject -> one throwing
   * should(cb) retry unit capturing the scan result into `box`. With a
   * `predicate`, the unit additionally retries until the predicate holds on
   * the first match (the `until` flow step); `options` forwards an explicit
   * assertion timeout to the framework.
   */
  private produce(
    box: ProduceBox,
    predicate?: (element: Element) => boolean,
    options?: Record<string, unknown>,
  ): CypressChainable {
    return this.runtime
      .root()
      .then(($) => this.runtime.wrap(normalizeSubject($)))
      .should((roots) => {
        const found = applyOps(this.ops, toElements(roots));
        const element = found[0] ?? null;
        if (box.immediate) {
          box.found = found;
          return found;
        }
        if (element == null || (predicate && !predicate(element))) {
          throw new Error(
            `Timed out waiting for element matching: ${describeOps(this.ops)}` +
              (predicate ? ' (predicate never held)' : ''),
          );
        }
        box.found = found;
        return found;
      }, options);
  }

  /**
   * Every native-Promise bridge registers the runtime's fail listener: the
   * chainable's own rejection path is unreachable after a command failure
   * (Cypress skips all later commands), so without it the bridge would hang
   * and the runner would mask the error as "test was stopped".
   */
  private bridge<T>(
    construct: (
      resolve: (value: T) => void,
      reject: (error: Error) => void,
    ) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.runtime.onFail((error) => reject(toPlainError(error)));
      try {
        construct(resolve, reject);
      } catch (error) {
        reject(toPlainError(error));
      }
    });
  }

  // -- chainable forms ------------------------------------------------------
  //
  // The flow executor composes CHAINABLES, never native Promises: a then
  // callback that returns a Promise pauses the Cypress queue, and commands
  // the bridge enqueued inside it never run. These four build the command
  // sequences the Promise forms below bridge to a native Promise.

  /**
   * Resolve, then act — STRICT: a multi-match subject fails instead of
   * acting (conformance dimension 1 follow-up). Native cy is already strict
   * for click/type/select/trigger; the check here also closes the silent
   * all-vs-first gap on the lenient natives (check/clear act on ALL
   * matched elements by default). The throw lives in the post-retry `then`
   * so it fails immediately instead of burning the retry budget.
   */
  actionChain(
    command: (chainable: CypressChainable) => CypressChainable,
  ): CypressChainable {
    const box: ProduceBox = {};
    return this.produce(box).then(($) => {
      const found = box.found ?? [];
      if (found.length > 1) {
        throw new Error(
          `strict mode violation: ${describeOps(this.ops)} matched ` +
            `${found.length} elements; scope to one with first()/nth()/last()`,
        );
      }
      return command(this.runtime.wrap(found[0] ?? null));
    });
  }

  /** Resolve, then evaluate on the first match; null only when absent. */
  evaluateChain<Evaluate>(
    callback: (element: Element) => Evaluate,
  ): CypressChainable {
    const box: ProduceBox = {};
    return this.produce(box).then(() => {
      const element = (box.found ?? [])[0] ?? null;
      return element ? callback(element) : null;
    });
  }

  /** The one immediate read: a single scan, false when the element is absent. */
  visibleChain(): CypressChainable {
    const box: ProduceBox = { immediate: true };
    return this.produce(box).then(() => isVisibleSubject(box.found));
  }

  /**
   * One should(cb) retry unit that re-runs the scan until the predicate holds
   * on the first match — the framework owns the retry budget (explicit
   * timeout, else defaultCommandTimeout). The predicate receives a
   * synchronous element view; an async predicate cannot be retried and fails
   * the unit with a clear error once the budget expires.
   */
  untilChain(
    predicate: (view: unknown) => boolean | Promise<boolean>,
    timeout?: number,
  ): CypressChainable {
    return this.produce(
      {},
      (element) => {
        const value = predicate(makeSyncView(element));
        if (isThenable(value)) {
          throw new Error(
            'Flow until predicates must evaluate synchronously on Cypress',
          );
        }
        return Boolean(value);
      },
      timeout != null ? { timeout } : undefined,
    )
      // should(cb) does not change the subject, so the boolean is explicit.
      .then(() => true);
  }

  /**
   * Queue the query chain plus the action command, then bridge completion to
   * a Promise.
   */
  private run(
    command: (chainable: CypressChainable) => CypressChainable,
  ): Promise<void> {
    return this.bridge<void>((resolve, reject) => {
      this.actionChain(command).then(
        () => resolve(),
        (error) => reject(toPlainError(error)),
      );
    });
  }

  /** Resolve the chain to a single element and evaluate on it. */
  private evaluate<Evaluate>(
    callback: (element: Element) => Evaluate,
  ): Promise<Evaluate | null> {
    return this.bridge<Evaluate | null>((resolve, reject) => {
      this.evaluateChain(callback).then(
        (value) => resolve(value as Evaluate | null),
        (error) => reject(toPlainError(error)),
      );
    });
  }

  // -- query algebra ---------------------------------------------------------

  locator(selector: string): CypressLocator {
    return this.extend({ op: 'locator', selector });
  }

  getByRole(role: AriaRole, options: RoleOptions = {}): CypressLocator {
    return this.extend({ op: 'getByRole', role, options });
  }

  getByText(text: TextMatch, options: TextOptions = {}): CypressLocator {
    return this.extend({ op: 'getByText', text, options });
  }

  getByLabel(label: TextMatch, options: TextOptions = {}): CypressLocator {
    return this.extend({ op: 'getByLabel', label, options });
  }

  getByPlaceholder(
    placeholder: TextMatch,
    options: TextOptions = {},
  ): CypressLocator {
    return this.extend({ op: 'getByPlaceholder', placeholder, options });
  }

  getByAltText(altText: TextMatch, options: TextOptions = {}): CypressLocator {
    return this.extend({ op: 'getByAltText', altText, options });
  }

  getByTitle(title: TextMatch, options: TextOptions = {}): CypressLocator {
    return this.extend({ op: 'getByTitle', title, options });
  }

  getByTestId(testId: string): CypressLocator {
    return this.extend({ op: 'getByTestId', testId });
  }

  filter(options: FilterOptions<CypressLocator>): CypressLocator {
    if (options.hasText != null) {
      return this.extend({ op: 'filter', hasText: options.hasText });
    }
    if (options.has) {
      return this.extend({ op: 'filter', has: options.has.ops });
    }
    return this.extend({ op: 'filter' });
  }

  and(other: CypressLocator): CypressLocator {
    return this.extend({ op: 'and', other: other.ops });
  }

  or(other: CypressLocator): CypressLocator {
    return this.extend({ op: 'or', other: other.ops });
  }

  first(): CypressLocator {
    return this.extend({ op: 'first' });
  }

  last(): CypressLocator {
    return this.extend({ op: 'last' });
  }

  nth(index: number): CypressLocator {
    return this.extend({ op: 'nth', index });
  }

  // -- actions ----------------------------------------------------------------

  blur(): Promise<void> {
    return this.run((chainable) => chainable.blur());
  }

  boundingBox(): Promise<BoundingBox | null> {
    return this.evaluate(boundingBoxOf);
  }

  check(): Promise<void> {
    return this.run((chainable) => chainable.check());
  }

  clear(): Promise<void> {
    return this.run((chainable) => chainable.clear());
  }

  click(options: ClickOptions = {}): Promise<void> {
    return this.run((chainable) => chainable.click(cypressClickOptions(options)));
  }

  dispatchEvent(type: string, eventInit?: Record<string, unknown>): Promise<void> {
    return this.run((chainable) => chainable.trigger(type, eventInit));
  }

  fill(value: string, options: FillOptions = {}): Promise<void> {
    return this.run((chainable) =>
      chainable.type(value, { force: options.force ?? false }),
    );
  }

  focus(): Promise<void> {
    return this.run((chainable) => chainable.focus());
  }

  getAttribute(name: string): Promise<string | null> {
    return this.evaluate((element) => element.getAttribute(name));
  }

  hover(): Promise<void> {
    return this.run((chainable) =>
      chainable.trigger('mouseover', { bubbles: true }),
    );
  }

  /** Immediate read: no retry, `false` when the element is absent. */
  isVisible(): Promise<boolean> {
    return this.bridge<boolean>((resolve, reject) => {
      this.visibleChain().then(
        (value) => resolve(Boolean(value)),
        (error) => reject(toPlainError(error)),
      );
    });
  }

  /** Flow `until` support, bridged for direct test-body use. */
  untilSync(
    predicate: (view: unknown) => boolean | Promise<boolean>,
    timeout?: number,
  ): Promise<boolean> {
    return this.bridge<boolean>((resolve, reject) => {
      this.untilChain(predicate, timeout).then(
        (value) => resolve(Boolean(value)),
        (error) => reject(toPlainError(error)),
      );
    });
  }

  selectOption(values: SelectOptionValues): Promise<string[]> {
    return this.run((chainable) =>
      chainable.select(cypressSelectValues(values), { force: true }),
    ).then(() => normalizeValues(values).map(describeSelected));
  }

  textContent(): Promise<string | null> {
    return this.evaluate((element) => element.textContent);
  }
}

/**
 * `cy.root()` may yield the document, the html element, or (fake-driven
 * tests) plain arrays; normalize to a shape `toElements` consumes, mapping a
 * Document to its documentElement.
 */
function normalizeSubject(subject: unknown): unknown {
  const elements = toElements(subject);
  if (elements.length > 0) {
    return elements.map(toElementRoot);
  }
  return toElementRoot(subject);
}

function toElementRoot(node: unknown): unknown {
  const nodeType = (node as { nodeType?: number } | null | undefined)?.nodeType;
  return nodeType === 9 ? (node as Document).documentElement : node;
}

// Query-algebra methods are pure — they extend the recorded op list — so the
// flow view hands back another view over the new locator. Action and read
// methods are the hazard: they must hand back CHAINABLES. A step function that
// returned a native Promise would pause the Cypress queue mid-drain, and the
// commands its bridge enqueued would never run (pinned against Cypress 16.6,
// 2026-12-17).
const QUERY_METHODS = new Set([
  'locator',
  'getByRole',
  'getByText',
  'getByLabel',
  'getByPlaceholder',
  'getByAltText',
  'getByTitle',
  'getByTestId',
  'filter',
  'and',
  'or',
  'first',
  'last',
  'nth',
]);

const FLOW_METHODS = new Set([
  'blur',
  'boundingBox',
  'check',
  'clear',
  'click',
  'dispatchEvent',
  'fill',
  'focus',
  'getAttribute',
  'hover',
  'isVisible',
  'selectOption',
  'textContent',
]);

function isChainable(value: unknown): value is CypressChainable {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as CypressChainable).then === 'function' &&
    typeof (value as CypressChainable).should === 'function'
  );
}

/**
 * The flow-facing view of a locator: the same surface, but action and read
 * methods compile to chainables instead of bridging to native Promises.
 *
 * Not part of the public surface; its probe consumer
 * (probe-generator.cy.ts) was archived 2026-12-18.
 */
export function flowView(locator: CypressLocator): CypressLocator {
  return new Proxy(locator, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || typeof value !== 'function') {
        return value;
      }
      if (QUERY_METHODS.has(property)) {
        return (...args: unknown[]) =>
          flowView(
            (value as (...a: unknown[]) => CypressLocator).apply(target, args),
          );
      }
      if (FLOW_METHODS.has(property)) {
        return (...args: unknown[]) => flowChain(target, property, args);
      }
      return value.bind(target);
    },
  }) as CypressLocator;
}

function flowChain(
  loc: CypressLocator,
  name: string,
  args: readonly unknown[],
): CypressChainable {
  switch (name) {
    case 'blur':
      return loc.actionChain((chainable) => chainable.blur());
    case 'boundingBox':
      return loc.evaluateChain(boundingBoxOf);
    case 'check':
      return loc.actionChain((chainable) => chainable.check());
    case 'clear':
      return loc.actionChain((chainable) => chainable.clear());
    case 'click':
      // The view drops the locator's default parameters, so options arrive
      // undefined rather than {}.
      return loc.actionChain((chainable) =>
        chainable.click(cypressClickOptions((args[0] ?? {}) as ClickOptions)),
      );
    case 'dispatchEvent':
      return loc.actionChain((chainable) =>
        chainable.trigger(args[0] as string, args[1]),
      );
    case 'fill':
      return loc.actionChain((chainable) =>
        chainable.type(args[0] as string, {
          force: (args[1] as FillOptions | undefined)?.force ?? false,
        }),
      );
    case 'focus':
      return loc.actionChain((chainable) => chainable.focus());
    case 'getAttribute':
      return loc.evaluateChain((element) =>
        element.getAttribute(args[0] as string),
      );
    case 'hover':
      return loc.actionChain((chainable) =>
        chainable.trigger('mouseover', { bubbles: true }),
      );
    case 'isVisible':
      return loc.visibleChain();
    case 'selectOption': {
      const values = args[0] as SelectOptionValues;
      return loc
        .actionChain((chainable) =>
          chainable.select(cypressSelectValues(values), { force: true }),
        )
        .then(() => normalizeValues(values).map(describeSelected));
    }
    case 'textContent':
      return loc.evaluateChain((element) => element.textContent);
    default:
      throw new Error(`Unknown flow locator method: ${name}`);
  }
}

// ---------------------------------------------------------------------------
// Generator authoring on Cypress (the Action migration).
//
// The generator's yield currency is the CHAINABLE: a CypressUnit's one-shot
// iterator yields the flowChain chainable (not the unit), so `yield*` inside
// a harness generator hands the pump queue-land directly — the probe-pinned
// driveGen shape (resume inside `chainable.then(cb)`, cb returns a
// freshly-built chainable; P7-safe). The unit's own `then` bridges to a
// native Promise for single awaits at the test body (F/J3-safe: terminal
// bridge over a fully-enqueued chain).
//
// The drainable differs from the core (Playwright) one: its `then` bridges a
// CHAINABLE pump instead of an async loop, and nested drainables (a
// `yield* otherHarness.genMethod()` through the proxy) are INLINED into the
// same chain — the pump keeps a stack of active generators and never opens a
// second bridge. That is the dim-7 dodge: two sequential awaited bridges
// stop the runner, but one chain with an inlined sub-generator is a single
// bridge.
//
// STATUS (2026-12-18): WORKS for one drainable per test. The original failure
// was `cy.wrap()`-ing a yielded thenable — a `FlowBuilder` or a `CypressUnit`
// is promise-native, not a chainable — and the runner reported
// `command_returned_promise_and_commands` naming `cy.wrap()`. Fixed by giving
// the pump a queue-land form for every yielded value (`nativeChainable`:
// chainables pass through, a `CypressUnit` exposes its own chainable, a core
// `FlowBuilder` is compiled with `compileFlowChain`), and by routing a
// generator's RETURN value through the same lookup.
//
// REMAINING LIMIT, pinned against 16.6 with harness-free probes: a test may
// bridge a chainable into a native Promise exactly ONCE. A second one —
// enqueued directly or from inside `cy.then` — fails with "Cypress test was
// stopped while running this command." A test body therefore awaits at most
// one drainable; everything else has to be composed into that one generator
// (nested `yield*` is inlined, which is what makes the dim-7 dodge above
// load-bearing). Plain cy commands and pure `await Promise.resolve()` between
// drains are unaffected.
// ---------------------------------------------------------------------------

/**
 * Marks an Action that already owns a Cypress queue representation, so the
 * drain pump can LINK it into the chain instead of `cy.wrap()`-ing a thenable
 * — which trips the runner's `command_returned_promise_and_commands` guard.
 */
export const CYPRESS_CHAINABLE: unique symbol = Symbol('cypress-chainable');

/** The Action unit a Cypress harness action method returns. */
export class CypressUnit<T> implements Action<T> {
  private built: CypressChainable | null = null;

  readonly [CYPRESS_CHAINABLE]: () => CypressChainable = () => this.chain();

  constructor(
    private readonly runtime: CypressRuntime,
    private readonly build: () => CypressChainable,
    private readonly terminal = false,
  ) {}

  /** A unit that is one terminal command, awaited as the chainable itself. */
  static terminal<T>(
    runtime: CypressRuntime,
    build: () => CypressChainable,
  ): CypressUnit<T> {
    return new CypressUnit<T>(runtime, build, true);
  }

  // The chainable is built on FIRST USE, never at construction: cy.* commands
  // enqueued while building a unit would run even if the unit is never
  // awaited, and a test that abandons one leaks its queue into the next test
  // (the blank-AUT scan timeout pinned 2026-12-18). Build-at-next/then keeps
  // the proven shapes: terminal bridge over a fully-enqueued chain, and
  // fresh chainables built inside a queue callback (P7).
  private chain(): CypressChainable {
    return (this.built ??= this.build());
  }

  // Terminal bridge: the chainable is fully enqueued when the bridge builds
  // it (before the drain starts), so a native Promise here is the F/J3-safe
  // end-of-chain shape.
  private bridge(): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.runtime.onFail((error) => reject(toPlainError(error)));
      try {
        this.chain().then(
          (value) => resolve(value as T),
          (error) => reject(toPlainError(error)),
        );
      } catch (error) {
        reject(toPlainError(error));
      }
    });
  }

  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    // A single terminal command (page-level press) hands back the chainable's
    // own thenable instead of a bridged native Promise: awaiting a Promise
    // whose executor enqueued a cy command trips the runner's
    // `command_returned_promise_and_commands` guard (pinned 2026-12-18
    // against 16.6 — the same chain bridged natively reports
    // "test was stopped").
    if (this.terminal) {
      return this.chain().then(
        onfulfilled as any,
        onrejected as any,
      ) as unknown as PromiseLike<TResult1 | TResult2>;
    }
    return this.bridge().then(onfulfilled, onrejected);
  }

  // The Action protocol for `yield*`: the one-shot iterator yields the
  // CHAINABLE, so the pump continues in queue-land; the done-value is the
  // resumed (resolved) value.
  [Symbol.iterator](): Iterator<Action<any>, T, any> {
    let delivered = false;
    return {
      next: (value?: unknown) => {
        if (!delivered) {
          delivered = true;
          return {
            done: false,
            value: this.chain() as unknown as Action<any>,
          };
        }
        return { done: true, value: value as T };
      },
    };
  }
}

export const CYPRESS_DRAINABLE: unique symbol = Symbol('cypress-drainable');

export interface CypressDrainable<R> extends Drainable<R> {
  readonly [CYPRESS_DRAINABLE]: true;
  readonly generator: Generator<any, R, any>;
}

export function isCypressDrainable(
  value: unknown,
): value is CypressDrainable<any> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<symbol, unknown>)[CYPRESS_DRAINABLE] === true
  );
}

/**
 * The chainable pump: ONE chain, fully resumable mid-drain. Nested
 * drainables are pushed onto a generator stack and inlined — their yields
 * join the same chain, and their return values feed the parent generator —
 * so `yield*` composition never opens a second bridge (dim-7 pin).
 */
function driveChainable(
  runtime: CypressRuntime,
  gen: Generator<any, any, any>,
): CypressChainable {
  const stack: Generator<any, any, any>[] = [gen];
  const step = (value: unknown): CypressChainable => {
    let current = value;
    for (;;) {
      const result = stack[stack.length - 1].next(current);
      if (result.done) {
        stack.pop();
        if (stack.length === 0) {
          // A generator may RETURN an action instead of yielding it; the done
          // value goes through the same queue-land lookup so the returned
          // action is linked, not wrapped as a thenable.
          const tail = nativeChainable(runtime, result.value);
          return tail ?? runtime.wrap(result.value);
        }
        current = result.value;
        continue;
      }
      const yielded = result.value;
      if (isCypressDrainable(yielded)) {
        stack.push(yielded.generator);
        current = undefined;
        continue;
      }
      const chainable = nativeChainable(runtime, yielded);
      if (chainable) return chainable.then((next) => step(next));
      return runtime.wrap(yielded ?? null).then((next) => step(next));
    }
  };
  return step(undefined);
}

/**
 * The yielded value as queue-land, or null when it is a plain value that has
 * to be wrapped. A thenable must NEVER reach `cy.wrap`: the runner sees a
 * command whose subject is a promise and, once the pump enqueues the next
 * command from its resolution, reports
 * `command_returned_promise_and_commands`.
 */
function nativeChainable(
  runtime: CypressRuntime,
  value: unknown,
): CypressChainable | null {
  if (isChainable(value)) return value;
  if (typeof value !== 'object' || value === null) return null;
  const form = (value as Record<symbol, unknown>)[CYPRESS_CHAINABLE];
  if (typeof form === 'function') {
    return (form as () => CypressChainable).call(value);
  }
  // A core FlowBuilder is promise-native; compile its steps into a chainable
  // so `yield* flow` joins the same queue instead of opening a bridge.
  if (value instanceof FlowBuilder) {
    return compileFlowChain(
      runtime,
      value.steps,
      value.rootLocator,
      {} as FlowReads,
    );
  }
  return null;
}

function bridgeDrain<R>(
  runtime: CypressRuntime,
  gen: Generator<any, R, any>,
): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    runtime.onFail((error) => reject(toPlainError(error)));
    try {
      driveChainable(runtime, gen).then(
        (value) => resolve(value as R),
        (error) => reject(toPlainError(error)),
      );
    } catch (error) {
      reject(toPlainError(error));
    }
  });
}

export function cypressDrainable<R>(
  gen: Generator<any, R, any>,
  runtime: CypressRuntime,
): CypressDrainable<R> {
  const self: CypressDrainable<R> = {
    [CYPRESS_DRAINABLE]: true,
    generator: gen,
    then<TResult1 = R, TResult2 = never>(
      onfulfilled?: ((value: R) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return bridgeDrain(runtime, gen).then(
        onfulfilled as any,
        onrejected as any,
      ) as unknown as PromiseLike<TResult1 | TResult2>;
    },
    [Symbol.iterator]() {
      let delivered = false;
      return {
        next: (value?: unknown) => {
          if (!delivered) {
            delivered = true;
            return { done: false, value: self };
          }
          return { done: true, value: value as R };
        },
      };
    },
  };
  return self;
}

/**
 * Coerce a step function's return value into the chainable the pipeline links.
 * A native Promise is refused rather than bridged: it is the one shape that
 * deadlocks the Cypress queue.
 */
function toChainable(
  value: unknown,
  runtime: CypressRuntime,
): CypressChainable {
  if (isChainable(value)) {
    return value;
  }
  if (isThenable(value)) {
    throw new Error(
      'Flow steps must return Cypress chainables, not native Promises: a ' +
        'Promise returned from a queue callback pauses the drain and the ' +
        'commands it enqueued never run. Await outside the flow instead.',
    );
  }
  return runtime.wrap(value ?? null);
}

/**
 * Flow compilation: ONE FLAT queue, fully enqueued SYNCHRONOUSLY when the
 * executor runs — before the Cypress queue drains. Each step appends its own
 * self-contained command sequence (every produce re-roots from the document),
 * and the steps are NEVER linked with `chain.then(() => produced)`: a linked
 * pre-built chainable is adopted promise-style and the subject does not
 * propagate (pinned empirically against Cypress 16.6, 2026-12-17). The only
 * mid-drain work is then callbacks returning plain values or chainables —
 * never native Promises, which pause the drain so the commands they enqueue
 * never run.
 *
 * `root` steps rebind the locator at build time without emitting a command:
 * steps recorded before a re-root keep running against the previous root,
 * exactly as on Playwright. `read` steps capture into the flow context from a
 * then callback attached at build time. `final` steps (`return`/`returnWith`)
 * run their fn AT DRAIN TIME on the tail of the queue — reads are captured by
 * earlier queued callbacks, so a build-time evaluation would observe an empty
 * context — and must return plain values, never Promises.
 */
export function createCypressFlowExecutor(
  runtime: CypressRuntime,
): FlowExecutor<CypressLocator> {
  return (steps, rootLocator, reads) =>
    new Promise((resolve, reject) => {
      // The pipeline's own failure path is the runtime fail listener: when a
      // queued command fails, every later command in the chain is skipped, so
      // the chain's terminal callbacks never run and the pipeline would hang.
      runtime.onFail((error) => reject(toPlainError(error)));
      try {
        const tail = compileFlowChain(runtime, steps, rootLocator, reads);
        if (tail) {
          tail.then(
            (value) => resolve(value),
            (error) => reject(toPlainError(error)),
          );
        } else {
          resolve(undefined);
        }
      } catch (error) {
        reject(toPlainError(error));
      }
    });
}

/**
 * The same pipeline, without the Promise wrapper: one chainable the caller
 * links into its own queue. `execute()` needs the Promise (the core flow is
 * promise-native); a runner that drains generators needs the chainable,
 * because `cy.wrap()`-ing a thenable mid-queue trips the runner's
 * `command_returned_promise_and_commands` guard.
 */
export function compileFlowChain(
  runtime: CypressRuntime,
  steps: ReadonlyArray<FlowStep<CypressLocator>>,
  rootLocator: CypressLocator,
  reads: FlowReads,
): CypressChainable | null {
  let loc: CypressLocator = rootLocator;
  let tail: CypressChainable | null = null;
  for (const step of steps) {
    if (step.op === 'root') {
      loc = step.locator as CypressLocator;
      continue;
    }
    if (step.op === 'final') {
      const fn = step.fn;
      const finalLoc = loc;
      tail = (tail ?? runtime.wrap(null)).then(() => {
        const value = fn(flowView(finalLoc), reads);
        if (isThenable(value)) {
          throw new Error(
            'Flow return/returnWith callbacks must evaluate ' +
              'synchronously on Cypress: a Promise returned from a ' +
              'queue callback pauses the drain.',
          );
        }
        return value;
      });
      continue;
    }
    let produced: CypressChainable;
    if (step.op === 'until') {
      produced = loc.untilChain(
        step.predicate as (view: unknown) => boolean | Promise<boolean>,
        step.timeout,
      );
    } else {
      produced = toChainable(step.fn(flowView(loc), reads), runtime);
      if (step.op === 'read') {
        const key = step.key;
        produced = produced.then((value) => {
          reads[key] = value;
          return value;
        });
      }
    }
    tail = produced;
  }
  return tail;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

/**
 * Synchronous element view handed to flow `until` predicates on Cypress:
 * reads return RAW values (never Promises) so the should(cb) retry unit can
 * evaluate them — the element was just resolved by that unit. Query algebra
 * and actions are unreachable inside predicates and throw.
 */
function makeSyncView(element: Element): unknown {
  const unsupported = (name: string) => () => {
    throw new Error(`Flow until predicates cannot use ${name} on Cypress`);
  };
  return {
    and: unsupported('and'),
    blur: unsupported('blur'),
    boundingBox: () => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    check: unsupported('check'),
    clear: unsupported('clear'),
    click: unsupported('click'),
    dispatchEvent: unsupported('dispatchEvent'),
    fill: unsupported('fill'),
    filter: unsupported('filter'),
    focus: unsupported('focus'),
    getAttribute: (name: string) => element.getAttribute(name),
    getByAltText: unsupported('getByAltText'),
    getByLabel: unsupported('getByLabel'),
    getByPlaceholder: unsupported('getByPlaceholder'),
    getByRole: unsupported('getByRole'),
    getByTestId: unsupported('getByTestId'),
    getByText: unsupported('getByText'),
    getByTitle: unsupported('getByTitle'),
    hover: unsupported('hover'),
    isVisible: () => isVisibleElement(element),
    last: unsupported('last'),
    locator: unsupported('locator'),
    nth: unsupported('nth'),
    or: unsupported('or'),
    selectOption: unsupported('selectOption'),
    textContent: () => element.textContent,
  };
}

// ---------------------------------------------------------------------------
// The environment.
// ---------------------------------------------------------------------------

/**
 * Cypress environment. The caller supplies the Cypress runtime (a real run
 * passes the global `cy`: `CypressEnvironment.fromCy(cy)`), which keeps this
 * package free of the `cypress` dependency and lets fake-driven tests stub
 * the document.
 *
 * Retry/timeout ownership is the framework's: queries resolve through a
 * throwing should(cb) retried under defaultCommandTimeout, and flows compile
 * to a single then-chained pipeline. Test-body awaits remain forbidden for
 * queue construction — the flow pipeline exists so harness flows never
 * interleave native awaits with the drain.
 */
export class CypressEnvironment extends HarnessEnvironment<CypressLocator> {
  constructor(rootElement: CypressLocator, private readonly runtime: CypressRuntime) {
    super(rootElement);
  }

  static fromCy(cy: CypressRuntime): CypressEnvironment {
    return new CypressEnvironment(new CypressLocator(cy), cy);
  }

  createEnvironment(element: CypressLocator): CypressEnvironment {
    return new CypressEnvironment(element, this.runtime);
  }

  documentRoot(): CypressLocator {
    return new CypressLocator(this.runtime);
  }

  createFlow(root: CypressLocator): FlowBuilder<CypressLocator> {
    return new FlowBuilder([], root, createCypressFlowExecutor(this.runtime));
  }

  // The generator currency on Cypress: a chainable-backed unit (see the
  // Action-migration section above). The flowChain step compilation is the
  // same one the probe-pinned driveGen driver consumed.
  action<T>(
    name: string,
    host: CypressLocator,
    args: unknown[],
  ): Action<T> {
    return new CypressUnit<T>(this.runtime, () => flowChain(host, name, args));
  }

  // Page-level, not harness-scoped: cy.press sends to whatever is focused, so
  // no subject is resolved and no flow is recorded. The key is mapped and
  // capability-checked HERE — synchronously, before any cy command is
  // enqueued — because a command that fails mid-chain kills the queue and the
  // runner hides the real error behind "test was stopped".
  keyboardPress(key: ParsedKey): Action<void> {
    const mapped = mapCypressKey(key);
    return CypressUnit.terminal<void>(this.runtime, () =>
      // Anchored on root() first: a press enqueued as the very first command
      // of the await trips the guard (see `then`).
      this.runtime
        .root()
        .then(() => this.runtime.press(mapped) as CypressChainable),
    );
  }

  // The consumer boundary drains generator methods through the chainable
  // pump — one bridge per test, nested drainables inlined (dim-7 dodge).
  protected override wrap<T extends object>(harness: T): HarnessFor<T> {
    return wrapHarness(harness, (gen) => cypressDrainable(gen, this.runtime));
  }
}
