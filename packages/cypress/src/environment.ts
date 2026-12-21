import type {
  BoundingBox,
  ClickOptions,
  FillOptions,
  SelectOption,
  SelectOptionValues,
  TestLocator,
} from '@antischematic/dombledor';
import type { Action } from '@antischematic/dombledor';
import { isGenerator } from '@antischematic/dombledor';
import type { HarnessFor } from '@antischematic/dombledor';
import { HarnessEnvironment } from '@antischematic/dombledor';
import type { ParsedKey } from '@antischematic/dombledor';
import { UnsupportedKeyError } from '@antischematic/dombledor';
import type { HarnessLoader } from '@antischematic/dombledor';
import type { HarnessLike, HarnessQuery } from '@antischematic/dombledor';
import type {
  AriaRole,
  FilterOptions,
  RoleOptions,
  TextMatch,
  TextOptions,
} from '@antischematic/dombledor';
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
// Minimal structural Cypress surface — see environment.mdx.
// ---------------------------------------------------------------------------

/**
 * The command subset the ADAPTER composes: queries compile onto these, and a
 * fake-driven test double only has to provide these. Real Cypress chainables
 * are a superset.
 */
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
 * The AUTHORING surface: what a test can chain on a resolved element, on top
 * of the adapter's own commands. Deliberately a separate interface — the
 * adapter never emits these, so a fake that only implements
 * CypressChainable stays honest, and `isChainable` (which duck-checks
 * then+should) keeps rejecting non-chainables.
 *
 * The chai-string `should` overloads are the ones a test author reaches for
 * (`should('have.text', …)`, `should('have.attr', name, value)`); they are
 * forwarded verbatim to the real chainable, never interpreted here.
 */
export interface CypressAuthoring<T = any> extends CypressChainable<T> {
  should(
    callback: (subject: T) => unknown,
    options?: Record<string, unknown>,
  ): CypressAuthoring<T>;
  should(chai: string, ...args: unknown[]): CypressAuthoring<T>;
  invoke(name: string, ...args: unknown[]): CypressAuthoring<any>;
  get(selector: string): CypressAuthoring<any>;
  find(selector: string): CypressAuthoring<any>;
  closest(selector: string): CypressAuthoring<any>;
  its(property: string): CypressAuthoring<any>;
  eq(index: number): CypressAuthoring<T>;
  not(): CypressAuthoring<T>;
  end(): CypressAuthoring<any>;
  as(alias: string): CypressAuthoring<T>;
  scrollIntoView(options?: Record<string, unknown>): CypressAuthoring<T>;
  scrollTo(
    position?: number,
    options?: Record<string, unknown>,
  ): CypressAuthoring<T>;
}

/**
 * An action result in queue-land: link it into the queue with `then` and
 * assert inside the callback. NOT a PromiseLike — awaiting it is the bridge
 * shape that let a native DOM mutation race the scan (LEDGER session 20),
 * and a Cypress chainable cannot resolve an outer Promise anyway.
 *
 * The runtime object behind this is a CypressUnit, whose `then` is declared
 * `PromiseLike` because core's Action contract demands it; at runtime it
 * returns the chainable's own `then`. The two agree on shape, not on type.
 */
export interface CypressAction<R> {
  then(
    onFulfilled?: (value: R) => unknown,
    onRejected?: (error: unknown) => unknown,
  ): CypressChainable<unknown>;
}

/**
 * The Cypress commands a test author can chain on a HARNESS itself: forwarded
 * to the harness's lazily-built, element-subject chainable.
 *
 * Names the Harness base class owns (click, fill, getAttribute, textContent,
 * isVisible, press, check, clear, focus, blur, hover, boundingBox,
 * dispatchEvent, selectOption) are absent on purpose — the harness method
 * wins, and an intersection of two `click` overloads would be ambiguous.
 * `then` is absent too: a harness is never a queue subject, and forwarding it
 * would make `isChainable(harness)` true and let a harness reach `cy.wrap`.
 */
export interface CypressCommands {
  should(callback: (subject: any) => unknown, options?: Record<string, unknown>): CypressAuthoring<any>;
  should(chai: string, ...args: unknown[]): CypressAuthoring<any>;
  invoke(name: string, ...args: unknown[]): CypressAuthoring<any>;
  get(selector: string): CypressAuthoring<any>;
  find(selector: string): CypressAuthoring<any>;
  closest(selector: string): CypressAuthoring<any>;
  its(property: string): CypressAuthoring<any>;
  eq(index: number): CypressAuthoring<any>;
  not(): CypressAuthoring<any>;
  end(): CypressAuthoring<any>;
  as(alias: string): CypressAuthoring<any>;
  type(text: string, options?: Record<string, unknown>): CypressAuthoring<any>;
  uncheck(options?: Record<string, unknown>): CypressAuthoring<any>;
  select(values: unknown, options?: Record<string, unknown>): CypressAuthoring<any>;
  trigger(eventType: string, ...args: unknown[]): CypressAuthoring<any>;
  scrollIntoView(options?: Record<string, unknown>): CypressAuthoring<any>;
  scrollTo(position?: number, options?: Record<string, unknown>): CypressAuthoring<any>;
}

/**
 * The `CypressCommands` names the harness proxy forwards, as a runtime set.
 *
 * A WHITELIST, not "any property the harness lacks": a harness is a queue
 * subject, and both Cypress and chai inspect subjects. An unguarded forward
 * built the host chainable on a mere property READ, so inspecting a harness
 * handed back by a flow ran a scan mid-queue and replaced the subject with
 * the resolved element (pinned 2026-12-21). Forwarding is also LAZY — the
 * chainable is built when the command is INVOKED, never when it is read.
 */
const FORWARDED_COMMANDS: ReadonlySet<string> = new Set([
  'should',
  'invoke',
  'get',
  'find',
  'closest',
  'its',
  'eq',
  'not',
  'end',
  'as',
  'type',
  'uncheck',
  'select',
  'trigger',
  'scrollIntoView',
  'scrollTo',
]);

/**
 * Whether a trailing argument is the scan's options object. Restricted to a
 * PLAIN object so a jQuery collection or a class instance is never mistaken
 * for one — `should('be', someJQuery)` must keep forwarding it.
 */
function isScanOptions(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * The ONE generic scan query, registered once per bundle at the single
 * `Cypress.Commands.addQuery` boundary below. Session 28 Phase 0/1 verdicts
 * shape its body and the gate model it serves (LEDGER round 6):
 *
 * - `addQuery` THROWS on re-registration and the first registration wins, so
 *   a module-scope flag guards the call — a second registration would abort
 *   spec load with a CypressError.
 * - Inside a query, throwing IS the retry signal, so this query INVERTS
 *   `produce()`'s old throw: a miss returns the EMPTY match set and the gate
 *   decides — the FOLLOWING assertion when one follows (an absence-tolerant
 *   assertion passes on the first invocation, G1; a strict one drives the
 *   re-query until it passes or the budget expires), or subject
 *   NON-EMPTINESS when no assertion follows (G2/G3).
 * - A `predicate` (the `until` flow step) folds into the scan: the query
 *   returns the empty match set while it fails on the first match, so the
 *   same gate retries it (G4 — converges in a handful of invocations).
 * - `timeout` is threaded with `this.set` (probed honoured, session 27 B4);
 *   `timeout: 0` means exactly ONE invocation (session 28 round 5) — no
 *   longer needed by any path (session 31): the absence-tolerant names ride
 *   the SAME strict query, the forwarded assertion gating the first
 *   invocation. The fact still shapes `visibleChain`'s design: a `.then`
 *   consumer of the query would fail on an empty subject even at `timeout: 0`
 *   (session 30 T2), so the immediate read scans inside `root().then`,
 *   which has no gate (T3).
 * - `{ log: false }` is NOT passed: a query and its retries never enter
 *   `log:added` (session 28 rounds 4-5 census), so there is no flood to damp.
 */
const SCAN_QUERY = 'harnessScan';

declare global {
  interface Chainable<Subject = any> {
    harnessScan(
      ops: readonly QueryOp[],
      timeout?: number,
      predicate?: (element: Element) => boolean,
    ): Chainable<Subject>;
  }
}

interface ScanQueryCommand {
  set(key: string, value: unknown): void;
}

type ScanQueryFn = (
  this: ScanQueryCommand,
  ops: readonly QueryOp[],
  timeout?: number,
  predicate?: (element: Element) => boolean,
) => (subject: unknown) => unknown;

let scanQueryRegistered = false;

function registerScanQuery(): void {
  if (scanQueryRegistered || typeof Cypress === 'undefined') return;
  scanQueryRegistered = true;
  (Cypress.Commands as unknown as {
    addQuery(name: string, fn: ScanQueryFn): void;
  }).addQuery(SCAN_QUERY, function (this: ScanQueryCommand, ops, timeout, predicate) {
    if (timeout != null) this.set('timeout', timeout);
    return (subject: unknown) => {
      const found = applyOps(ops, toElements(normalizeSubject(subject)));
      const element = found[0] ?? null;
      if (element == null) return Cypress.$([]);
      if (predicate && !predicate(element)) return Cypress.$([]);
      return Cypress.$(found);
    };
  });
}

// ---------------------------------------------------------------------------
// Opt-in overwrite of the NATIVE `cy.getByRole` with the harness engine
// (decision 23). Opt-in and a module-scope singleton — see environment.mdx.
// ---------------------------------------------------------------------------

/**
 * The shape of a native `cy.getByRole`: it takes the role and options and
 * returns a function of the subject.
 *
 * @remarks The overwrite captures the native one on first use, so options the
 * harness cannot express can delegate to it.
 */
export type NativeGetByRoleFn = (
  role: string,
  options: Record<string, unknown> | undefined,
) => (subject: unknown) => unknown;

let nativeGetByRoleOverwritten = false;
let capturedNativeGetByRoleFn: NativeGetByRoleFn | null = null;

/** The captured native `getByRole` original, once the overwritten query has run at least once. */
export function capturedNativeGetByRole(): NativeGetByRoleFn | null {
  return capturedNativeGetByRoleFn;
}

/**
 * Map native `getByRole` options onto the harness `RoleOptions`, or return
 * `null` when the call must delegate to the native implementation.
 */
export function mapNativeGetByRoleOptions(
  options: Record<string, unknown> | undefined,
): RoleOptions | null {
  if (options == null) return {};
  const name = options.name as TextMatch | number | ((name: string) => boolean) | undefined;
  if (name != null && typeof name !== 'string' && !(name instanceof RegExp)) return null;
  if (options.native === true) return null;
  const mapped: RoleOptions = {};
  if (name != null) mapped.name = name;
  if (options.exact != null) mapped.exact = options.exact as boolean;
  if (options.checked != null) mapped.checked = options.checked as boolean;
  if (options.expanded != null) mapped.expanded = options.expanded as boolean;
  if (options.pressed != null) mapped.pressed = options.pressed as boolean;
  if (options.selected != null) mapped.selected = options.selected as boolean;
  if (options.level != null) mapped.level = options.level as number;
  if (options.hidden != null) mapped.includeHidden = options.hidden === true;
  return mapped;
}

/**
 * Register the opt-in overwrite of `cy.getByRole` with the harness engine.
 *
 * @example
 * ```ts
 * // At module scope, in a spec that wants the harness name for `cy.getByRole`.
 * import { overwriteNativeGetByRole } from '@antischematic/dombledor-cypress';
 *
 * overwriteNativeGetByRole();
 * ```
 *
 * @remarks Idempotent per bundle, and deliberately NOT registered by
 * `CypressEnvironment.fromGlobalCy` — see `environment.mdx`. Options the harness
 * cannot express fall back to the captured native implementation.
 */
export function overwriteNativeGetByRole(): void {
  if (nativeGetByRoleOverwritten || typeof Cypress === 'undefined') return;
  nativeGetByRoleOverwritten = true;
  (Cypress.Commands as unknown as {
    overwriteQuery(
      name: string,
      fn: (
        this: { doc?: unknown },
        originalFn: NativeGetByRoleFn,
        role: string,
        options: Record<string, unknown> | undefined,
      ) => (subject: unknown) => unknown,
    ): void;
  }).overwriteQuery('getByRole', function (
    this: { doc?: unknown },
    originalFn: NativeGetByRoleFn,
    role: string,
    options: Record<string, unknown> | undefined,
  ) {
    capturedNativeGetByRoleFn = originalFn;
    return (subject: unknown) => {
      const mapped = mapNativeGetByRoleOptions(options);
      if (mapped == null) {
        // The native body reads `this` (its logQuery does `this.set`), so the
        // original must be invoked bound to the Command, not as a free call.
        const inner = originalFn.call(this, role, options);
        return inner.call(this, subject);
      }
      // A chain-root query has an undefined subject and 16.6's $Command exposes
      // no document — see environment.mdx.
      let roots = toElements(normalizeSubject(subject));
      if (subject == null || roots.length === 0) {
        const win = (globalThis as { cy?: { state?(key: string): unknown } }).cy?.state?.('window') as
          | { document?: Document }
          | undefined;
        roots = [toElementRoot(win?.document ?? null)] as Element[];
      }
      const found = applyOps(
        [{ op: 'getByRole', role: role as AriaRole, options: mapped }],
        roots,
      );
      return Cypress.$(found);
    };
  });
}

/**
 * The subset of the global `cy` the loader factory consumes — the runtime
 * seam's shape spelled as Cypress spells it (`on('fail', …)` instead of
 * `onFail`). A real run passes the global directly, so specs never hand-wire
 * a CypressRuntime.
 */
export interface CypressGlobal {
  root(): CypressChainable;
  wrap(subject: unknown): CypressChainable;
  on(event: 'fail', listener: (error: unknown) => void): void;
  press(key: string): CypressChainable;
}

/**
 * The Cypress surface the adapter needs: a document scope, the scan-query
 * seam, queue wrapping and a command-failure listener. Retry and timeout
 * ownership live entirely in the framework: the strict scan compiles to a
 * registered native query whose retry gate (assertion, or non-emptiness) the
 * runner owns — the adapter owns no retry loop, no interval and no `wait`
 * primitive.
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
  /**
   * The document scope. No timeout lives here any more: the strict scan is a
   * registered query that carries its own budget (`this.set('timeout', …)`),
   * so the old `root(options)` propagation workaround is gone.
   */
  root(): CypressChainable;
  wrap(subject: unknown): CypressChainable;
  /**
   * The strict host scan as ONE registered native query (session 28 Phase
   * 1/2). The runner re-invokes it until the gate passes — the following
   * assertion when one follows, else subject non-emptiness — up to `timeout`
   * (undefined = defaultCommandTimeout). A miss yields the EMPTY match set;
   * `predicate` folds the `until` step into the scan. The adapter owns no
   * retry loop, no interval and no budget arithmetic.
   */
  scan(
    ops: readonly QueryOp[],
    timeout?: number,
    predicate?: (element: Element) => boolean,
  ): CypressChainable;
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

// ---------------------------------------------------------------------------
// Pure synchronous scan compilation — one pure-JS pass over the live DOM, with
// the framework owning the retry budget. See environment.mdx.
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

// IDEMPOTENCY IS LOAD-BEARING: the retrying harnessScan query re-invokes this
// on every attempt, so no op may record, memoise, or mutate state.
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
 * Execution model (session 28 conversion, LEDGER rounds 4-6):
 *
 * - Every element-expecting resolution is ONE registered native query
 *   (`runtime.scan`): the runner re-invokes it until the GATE passes — the
 *   following assertion when one follows, else subject non-emptiness — up to
 *   the timeout. A miss yields the EMPTY match set, never a throw: throwing
 *   inside a query IS the retry signal (the conversion trap), and would
 *   starve an absence-tolerant assertion of its subject. The old
 *   `Timed out waiting for element matching` throw is gone; a never-matching
 *   scan fails the test at the framework timeout under the query's banner —
 *   still the Playwright wait-then-fail baseline.
 * - The query's subject IS the scan result (a jQuery collection), so actions
 *   chain straight onto it and a replaced node is re-queried on the next
 *   assertion retry — native `cy.get(sel).should(...)` semantics. The old
 *   `ProduceBox` capture-from-inside-the-callback is GONE (session 30),
 *   and with it the separate absence-tolerant chain (session 31): the
 *   absence-tolerant names ride the SAME strict query — the forwarded
 *   assertion gates the first invocation — while the one immediate read
 *   (`isVisible`) is a sync scan inside `root().then`, which has no
 *   non-emptiness gate.
 * - `null` is reserved for an absent ATTRIBUTE on a resolved element.
 *
 * Strictness: the harness enforces NONE. The query yields the whole match set
 * and the native command decides — click/type/select/trigger fail with "can
 * only be called on a single element", check/clear act on every match. That
 * makes the Cypress adapter agree with `cy.get(sel)` and DIVERGES from
 * Playwright, where the harness raises a strict-mode violation on any
 * multi-match action whichever the command.
 *
 * Reads (`getAttribute`, `textContent`, …) still resolve the FIRST match: the
 * Promise-returning forms return a single value, so widening them would change
 * the core API shape. Native cy is silent there too — it yields the whole set
 * and lets the assertion pick.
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
   * The scan chain: root scope -> `runtime.scan(ops, timeout, predicate)`,
   * gated by the following assertion or by non-emptiness (session 28 round
   * 6). `options.timeout` (a scan option threaded by the proxy) bounds the
   * query. There is ONE resolution path and ONE immediate path (sessions
   * 30/31): every forwarded assertion — absence-tolerant names included —
   * rides this query, and `visibleChain` scans inside `root().then`. The
   * ProduceBox capture and the `timeout: 0` absence chain are both gone.
   */
  private produce(
    predicate?: (element: Element) => boolean,
    options?: Record<string, unknown>,
  ): CypressChainable {
    const timeout =
      typeof options?.timeout === 'number' ? (options.timeout as number) : undefined;
    return this.runtime.scan(this.ops, timeout, predicate);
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
  // DO NOT BRIDGE TO PROMISES: the drain composes CHAINABLES, and a `then`
  // callback returning a Promise pauses the Cypress queue. See
  // environment.mdx.

  /**
   * Resolve, then act. The subject is the WHOLE match set and the harness
   * enforces no strictness of its own: the native command decides, exactly as
   * it does for `cy.get(sel).click()`. click/type/select/trigger fail with
   * "can only be called on a single element", check/clear act on every match.
   * DIVERGENCE from Playwright, where the harness raises a strict-mode
   * violation on any multi-match action whichever the command.
   *
   * @internal
   */
  actionChain(
    command: (chainable: CypressChainable) => CypressChainable,
    options?: Record<string, unknown>,
  ): CypressChainable {
    // With no assertion downstream the gate is NON-EMPTINESS — see
    // environment.mdx.
    return command(this.produce(undefined, options));
  }

  /**
   * The host itself as a resolved subject — the one chainable form with no
   * command appended. The subject is the whole match set as a jQuery
   * collection, so a forwarded assertion like `should('have.attr', …)` sees a
   * real subject rather than a plain array. Building it enqueues the scan, so
   * the harness proxy builds it only when a forwarded command is invoked,
   * never when it is read.
   *
   * `options.timeout` bounds the SCAN — how long the harness waits for its
   * element — and rides the query itself (`this.set('timeout', …)`), so it
   * now bounds the WHOLE retryable unit: scan AND the forwarded assertion
   * that follows, because the query re-queries on every retry. That is
   * native parity — `cy.get(sel, { timeout: 1500 }).should('exist')` fails
   * at 1500ms on a host that never arrives — and the old
   * `root(options)` propagation workaround is gone with it.
   *
   * @internal
   */
  hostChain(options?: Record<string, unknown>): CypressChainable {
    return this.actionChain((chainable) => chainable, options);
  }

  /** Resolve, then evaluate on the first match; null only when absent. */
  evaluateChain<Evaluate>(
    callback: (element: Element) => Evaluate,
  ): CypressChainable {
    // The query's subject IS the scan result — a failed scan retries to the
    // gate (assertion or non-emptiness) instead of throwing.
    return this.produce().then((subject) => {
      const element = toElements(subject)[0] ?? null;
      return element ? callback(element) : null;
    });
  }

  /**
   * The one immediate read: a synchronous scan inside `root().then`, `false`
   * when the element is absent (Playwright baseline). NOT the query at
   * `timeout: 0` — a `.then` consumer makes the gate non-emptiness, which
   * FAILS on an empty subject even at `timeout: 0` (session 30 T2), while a
   * `.then` on the root has no gate (T3). ONE invocation either way.
   *
   * @internal
   */
  visibleChain(): CypressChainable {
    return this.runtime.root().then(($roots) =>
      isVisibleSubject(scanOps(this.ops, $roots)),
    );
  }

  /**
   * One retry unit that re-runs the scan until the predicate holds on the
   * first match — the predicate FOLDS INTO the native query (session 28 round
   * 6, G4: emptiness-as-predicate converges), so the framework owns the
   * budget (explicit timeout, else defaultCommandTimeout). The predicate
   * receives a synchronous element view; an async predicate throws inside
   * the query, which rides the runner's retry-to-budget semantics (B4) and
   * fails the unit with the same end state.
   *
   * @internal
   */
  untilChain(
    predicate: (view: unknown) => boolean | Promise<boolean>,
    timeout?: number,
  ): CypressChainable {
    return this.produce(
      (element) => {
        const value = predicate(makeSyncView(element));
        if (isThenable(value)) {
          throw new Error(
            'until predicates must evaluate synchronously on Cypress',
          );
        }
        return Boolean(value);
      },
      timeout != null ? { timeout } : undefined,
    )
      // The query resolves the match set, not the boolean, so it is explicit.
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

/**
 * The scan the registered query runs, exported so the adapter's fake-driven
 * tests can emulate it without a runner (adapter.test.ts): one pure-JS pass
 * over the live DOM, identical semantics to the query body.
 */
export function scanOps(ops: readonly QueryOp[], subject: unknown): Element[] {
  return applyOps(ops, toElements(normalizeSubject(subject)));
}

function isChainable(value: unknown): value is CypressChainable {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as CypressChainable).then === 'function' &&
    typeof (value as CypressChainable).should === 'function'
  );
}

/**
 * The action/read lowering: ONE named operation on a locator becomes ONE
 * chainable. This is the whole of the Cypress backend's action surface —
 * `HarnessEnvironment.action` calls it and nothing else, so no flow is ever
 * recorded, compiled or queued here.
 *
 * @remarks Every method must hand back a CHAINABLE, never a native Promise: a
 * Promise returned from a queue callback pauses the drain and the commands it
 * enqueued never run. See environment.mdx.
 */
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
    case 'until':
      // The predicate FOLDS INTO the scan as a should(cb) retry unit, so the
      // runner owns the budget and the predicate receives a synchronous element
      // view — raw reads, never Promises. See untilChain.
      return loc.untilChain(
        args[0] as (view: unknown) => boolean | Promise<boolean>,
        (args[1] as { timeout?: number } | undefined)?.timeout,
      );
    default:
      throw new Error(`Unknown locator action: ${name}`);
  }
}

// ---------------------------------------------------------------------------
// Generator authoring on Cypress: the yield currency is the CHAINABLE, and
// nested drainables are INLINED into ONE flat queue. See environment.mdx.
// ---------------------------------------------------------------------------

/**
 * Marks an Action that already owns a Cypress queue representation, so the
 * drain pump can LINK it into the chain instead of `cy.wrap()`-ing a thenable
 * — which trips the runner's `command_returned_promise_and_commands` guard.
 */
export const CYPRESS_CHAINABLE: unique symbol = Symbol('cypress-chainable');

/**
 * The environment's queue seam, symbol-keyed on purpose: it is an
 * implementation detail, not authoring surface. A spec that reaches for it is
 * reaching for plumbing — harness values link with `.then` and assert inside
 * the callback. The conformance suite is the one legitimate consumer: it drives
 * the raw `action` seam to check backend parity, and that seam has no harness
 * in front of it to link.
 */
export const CYPRESS_QUEUE: unique symbol = Symbol('cypress-queue');

/** The Action unit a Cypress harness action method returns. */
export class CypressUnit<T> implements Action<T> {
  /**
   * BUILT AT CONSTRUCTION. An action invoked as a bare statement
   * (`trigger.click()`) has to enqueue like the native `cy.click()` it
   * stands in for, so there is no "never linked" case to protect against —
   * on this surface an action IS the test's command. Session 18 kept units
   * lazy against the opposite hazard (an abandoned unit leaking its queue
   * into the next test); that hazard came from a unit being built for a
   * value nobody read, which the queue-native surface removed.
   */
  readonly built: CypressChainable;

  readonly [CYPRESS_CHAINABLE]: () => CypressChainable = () => this.built;

  constructor(build: () => CypressChainable) {
    this.built = build();
  }

  /**
   * PURE CYPRESS: the chainable's own `then`, so linking a unit into a queue
   * stays in queue-land. There is no native-Promise bridge on this surface —
   * a bridge is what let a native DOM mutation race the scan, and a Cypress
   * chainable cannot resolve an outer Promise anyway (its `then` enqueues a
   * command and feeds the value into the callback).
   *
   * The declared `PromiseLike` return is core's Action contract; at runtime
   * the value is a CypressChainable. See CypressAction for the honest type.
   */
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.built.then(
      onfulfilled as any,
      onrejected as any,
    ) as unknown as PromiseLike<TResult1 | TResult2>;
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
            value: this.built as unknown as Action<any>,
          };
        }
        return { done: true, value: value as T };
      },
    };
  }
}

/**
 * Marks a {@link CypressDrainable}, so the pump recognises one at the consumer
 * boundary and links its already-built chain instead of bridging it.
 */
export const CYPRESS_DRAINABLE: unique symbol = Symbol('cypress-drainable');

/**
 * A harness generator method at the consumer boundary: queue-native `then`
 * (link it into the queue, assert inside the callback) plus the one-shot
 * iterator that lets an enclosing harness generator `yield*` it into the same
 * queue. Deliberately NOT core's Drainable — its `then` hands back a
 * chainable, and a PromiseLike would be the bridge shape this adapter
 * removed.
 */
export interface CypressDrainable<R> {
  readonly [CYPRESS_DRAINABLE]: true;
  readonly generator: Generator<any, R, any>;
  /** The one built chain, shared by `then` and by a `yield*` re-entry. */
  readonly [CYPRESS_CHAINABLE]: () => CypressChainable;
  then(
    onFulfilled?: (value: R) => unknown,
    onRejected?: (error: unknown) => unknown,
  ): CypressChainable<unknown>;
  [Symbol.iterator](): Iterator<CypressDrainable<R>, R, any>;
}

/** Type guard for a {@link CypressDrainable}. */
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
 * The chainable pump: ONE chain, fully resumable mid-drain.
 *
 * A nested drainable is LINKED onto that chain, never re-stepped: its own
 * chain was already built when the drainable was constructed, and pushing its
 * generator here would advance a consumed one and skip its first command. The
 * linked chain ends on the child's done value, so `step(next)` still feeds the
 * parent — `yield*` composition joins ONE queue and opens no second bridge
 * (dim-7 pin).
 */
function driveChainable(
  runtime: CypressRuntime,
  gen: Generator<any, any, any>,
): CypressChainable {
  const step = (value: unknown): CypressChainable => {
    let current = value;
    for (;;) {
      const result = gen.next(current);
      if (result.done) {
        // A generator may RETURN an action instead of yielding it; the done
        // value goes through the same queue-land lookup so the returned
        // action is linked, not wrapped as a thenable.
        const tail = nativeChainable(result.value);
        return tail ?? runtime.wrap(result.value);
      }
      const yielded = result.value;
      const chainable = nativeChainable(yielded);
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
function nativeChainable(value: unknown): CypressChainable | null {
  if (isChainable(value)) return value;
  if (typeof value !== 'object' || value === null) return null;
  // A harness generator method's drainable: link its ALREADY-BUILT chain onto
  // this one, never rebuild it — rebuilding advances past its first command.
  if (isCypressDrainable(value)) {
    return value[CYPRESS_CHAINABLE]();
  }
  const form = (value as Record<symbol, unknown>)[CYPRESS_CHAINABLE];
  if (typeof form === 'function') {
    return (form as () => CypressChainable).call(value);
  }
  return null;
}

/**
 * Builds the {@link CypressDrainable} that stands in for a harness generator
 * method.
 *
 * @remarks The chain is BUILT AT CONSTRUCTION and shared — see
 * `environment.mdx`.
 */
export function cypressDrainable<R>(
  gen: Generator<any, R, any>,
  runtime: CypressRuntime,
): CypressDrainable<R> {
  /**
   * BUILT AT CONSTRUCTION, like `CypressUnit`. A harness generator invoked as
   * a bare statement (`dialogContent.close()`) has to enqueue like the native
   * command it stands in for; left lazy, the drain never ran and the statement
   * was a silent no-op.
   *
   * The chain is built ONCE and shared. That matters because `driveChainable`
   * steps the generator synchronously at build time: a `yield*` re-entry
   * through `nativeChainable` has to link the SAME chain, or it would advance
   * an already-consumed generator and skip its first command.
   */
  const built: CypressChainable = driveChainable(runtime, gen);
  const self: CypressDrainable<R> = {
    [CYPRESS_DRAINABLE]: true,
    generator: gen,
    [CYPRESS_CHAINABLE]: () => built,
    then(onFulfilled, onRejected) {
      return built.then(onFulfilled as any, onRejected as any);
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
    throw new Error(`until predicates cannot use ${name} on Cypress`);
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
 * throwing should(cb) retried under defaultCommandTimeout, and actions become
 * one chainable each that the runner links in order. Specs never await:
 * `chain()` hands back the queue representation of any harness shape and the
 * body asserts inside
 * `.then()` — a bridged Promise in a test body is exactly what the
 * queue-reordering race (LEDGER session 20) lived in.
 */
export class CypressEnvironment extends HarnessEnvironment<CypressLocator> {
  constructor(rootElement: CypressLocator, private readonly runtime: CypressRuntime) {
    super(rootElement);
  }

  /**
   * Roots an environment on a caller-supplied runtime.
   *
   * @remarks The seam that keeps this package free of the `cypress` dependency
   * and lets fake-driven tests stub the document.
   */
  static fromCy(cy: CypressRuntime): CypressEnvironment {
    return new CypressEnvironment(new CypressLocator(cy), cy);
  }

  /**
   * The consumer entry: wires the global `cy` into the runtime seam and returns
   * the loader.
   *
   * @example
   * ```ts
   * const environment = CypressEnvironment.fromGlobalCy(cy);
   * const save = environment.getHarness(Button.with('Save'));
   * ```
   *
   * @remarks The fail listener is wired here too — bridges reject through it,
   * and specs assert negative outcomes from it. The concrete class comes back
   * (harness methods author chain compositions), but annotate as
   * `HarnessLoader<CypressLocator>` to consume only the loader surface.
   */
  static fromGlobalCy(cy: CypressGlobal): CypressEnvironment {
    registerScanQuery();
    return CypressEnvironment.fromCy({
      root: () => cy.root(),
      wrap: (subject) => cy.wrap(subject),
      // The strict scan is the registered native query, invoked from the
      // document root; the runner owns the retry gate (session 28 Phase 1).
      scan: (ops, timeout, predicate) =>
        (
          cy.root() as unknown as Chainable
        ).harnessScan(ops, timeout, predicate) as unknown as CypressChainable,
      onFail: (listener) => {
        cy.on('fail', listener);
      },
      press: (key) => cy.press(key),
    });
  }

  createEnvironment(element: CypressLocator): CypressEnvironment {
    return new CypressEnvironment(element, this.runtime);
  }

  documentRoot(): CypressLocator {
    return new CypressLocator(this.runtime);
  }

  /**
   * The queue-native seam: normalize ANY shape the harness surface hands back
   * — an action unit, a generator drainable, a raw chainable — into ONE
   * Cypress chainable, so a spec body links it into the queue and asserts
   * inside `.then()` instead of awaiting a bridge. Nothing is bridged, which
   * is the whole point: a bridged Promise is what let a native DOM mutation
   * race the bridge's scan, and what made a second sequential bridge stop the
   * runner. A value with no queue representation is wrapped.
   */
  chain<T>(value: T): CypressChainable {
    return nativeChainable(value) ?? this.runtime.wrap(value ?? null);
  }

  // The generator currency on Cypress: a chainable-backed unit. `flowChain` is
  // the whole of the action surface — there is no step recorder behind it, so a
  // harness drives the queue by yielding units and chainables, never a flow.
  action<T>(
    name: string,
    host: CypressLocator,
    args: unknown[],
  ): Action<T> {
    return new CypressUnit<T>(() => flowChain(host, name, args));
  }

  /**
   * Presses a key on the *page*, not on the host: `cy.press` sends to whatever
   * is focused, so no subject is resolved.
   *
   * @remarks The key is mapped and capability-checked synchronously, before any
   * `cy` command is enqueued — a command that fails mid-chain kills the queue
   * and the runner hides the real error behind "test was stopped".
   */
  keyboardPress(key: ParsedKey): Action<void> {
    const mapped = mapCypressKey(key);
    return new CypressUnit<void>(() =>
      // Anchored on root() first, so the press is never the very first command
      // of the queue.
      this.runtime
        .root()
        .then(() => this.runtime.press(mapped) as CypressChainable),
    );
  }

  /**
   * The consumer boundary. A harness is wrapped in a proxy that does two things
   * and nothing else:
   *
   * - generator methods become `CypressDrainable`s (queue-native `then`,
   *   BUILT at construction so a bare statement enqueues, linked `yield*` —
   *   nested drains join ONE queue, dim-7 dodge);
   * - every other method call passes through, and an unknown property is
   *   forwarded to the host's ELEMENT chainable — that is what puts raw
   *   Cypress commands (`should`, `invoke`, `get`, …) directly on a harness,
   *   with no plumbing from the test author.
   *
   * Action methods are NOT forwarded through the proxy: they already return a
   * `CypressUnit`, whose `then` is the chainable's own.
   */
  protected override wrap<T extends object>(harness: T): HarnessFor<T> {
    const runtime = this.runtime;
    const proxy = new Proxy(harness, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (typeof value === 'function') {
          return (...args: unknown[]) => {
            const result = Reflect.apply(value, target, args);
            return isGenerator(result)
              ? cypressDrainable(result, runtime)
              : result;
          };
        }
        if (typeof property === 'string' && FORWARDED_COMMANDS.has(property)) {
          let built: CypressChainable | null = null;
          return (...args: unknown[]) => {
            const host = (target as unknown as HarnessLike).host;
            // A trailing plain object on the STRING form of `should` is the
            // per-assertion timeout, and it bounds the WHOLE retryable unit.
            // See environment.mdx.
            const stringShould =
              property === 'should' && typeof args[0] === 'string';
            const scanOptions =
              stringShould && isScanOptions(args[args.length - 1])
                ? (args[args.length - 1] as Record<string, unknown>)
                : undefined;
            const chainable = (built ??= host.hostChain(scanOptions));
            const member = Reflect.get(chainable, property) as (
              ...a: unknown[]
            ) => unknown;
            return member.apply(
              chainable,
              scanOptions === undefined ? args : args.slice(0, -1),
            );
          };
        }
        return value;
      },
    });
    return proxy as unknown as HarnessFor<T>;
  }

  /**
   * IMPLEMENTATION DETAIL, not authoring surface: the queue representation of
   * any harness shape. Symbol-keyed because a test author who reaches for it
   * is reaching for the plumbing this adapter removed — specs link a harness
   * value with `.then` and assert inside the callback. The conformance spec
   * is the one consumer: it drives the raw `action` seam, which has no harness
   * in front of it to link.
   */
  readonly [CYPRESS_QUEUE]: (value: unknown) => CypressChainable = (
    value,
  ) => nativeChainable(value) ?? this.runtime.wrap(value ?? null);
}

/**
 * Parameter lifting on the Cypress side: a composed harness parameter arrives
 * as the Cypress authoring view, so `yield* target.method()` and
 * `target.click()` inside a harness body are already queue-native.
 */
type LiftedCypress<T> = T extends HarnessLike ? CypressHarnessFor<T> : T;
type LiftedCypressArgs<A extends unknown[]> = {
  [I in keyof A]: LiftedCypress<A[I]>;
};

/**
 * What a test author actually holds: the harness's own members re-typed for
 * Cypress (generators → drainables, actions → chainable-backed units),
 * intersected with the raw command surface the proxy forwards to the host's
 * element chainable. The command list deliberately omits every name a Harness
 * owns, so an intersection never has to arbitrate between two meanings.
 */
export type CypressHarnessFor<H> = CypressCommands & {
  [K in keyof H]: H[K] extends (...args: infer A) => Generator<any, infer R, any>
    ? (...args: LiftedCypressArgs<A>) => CypressDrainable<R>
    : H[K] extends (...args: infer A) => Action<infer R>
      ? (...args: A) => CypressAction<R>
      : H[K];
};

/**
 * The root-level loader a test author asks for. Same shape as core's
 * HarnessLoader, re-typed: a nested `getHarness` hands back the Cypress
 * authoring view, not core's Drainable-based one.
 */
export interface CypressLoader {
  readonly root: CypressLocator;
  getChildLoader<T extends HarnessLike>(query: HarnessQuery<T>): CypressLoader;
  getHarness<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): CypressHarnessFor<T>;
  getHarnessAtIndex<T extends HarnessLike>(
    index: number,
    query: HarnessQuery<T>,
  ): CypressHarnessFor<T>;
  locatorFor<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): () => CypressHarnessFor<T>;
}

function cypressLoader(
  loader: HarnessLoader<CypressLocator, CypressLocator>,
): CypressLoader {
  // The interface's own return types govern the public surface; inside the
  // facade the core authoring view and the Cypress one are the same object.
  const child = (harness: unknown): any => harness;
  return {
    get root() {
      return loader.root;
    },
    getChildLoader: (query) => cypressLoader(loader.getChildLoader(query)),
    getHarness: (...query) => child(loader.getHarness(...query)),
    getHarnessAtIndex: (index, query) =>
      child(loader.getHarnessAtIndex(index, query)),
    locatorFor: (...query) => () => child(loader.getHarness(...query)),
  };
}

// Resolved at CALL time, never at module load: importing this module outside the
// Cypress realm (the fake-driven unit tests) must stay side-effect free.
declare const cy: CypressGlobal;

/**
 * The test author's entry point: a harness resolved against the global `cy`,
 * with no environment to build and nothing to await.
 *
 * @example
 * ```ts
 * const dialog = getHarness(Dialog);
 * dialog.should('be.visible');
 * ```
 *
 * @remarks Several queries race — the first match wins.
 */
export function getHarness<T extends HarnessLike>(
  ...query: HarnessQuery<T>[]
): CypressHarnessFor<T> {
  return CypressEnvironment.fromGlobalCy(cy).getHarness(
    ...query,
  ) as unknown as CypressHarnessFor<T>;
}

/**
 * The root-level loader entry point: every harness resolved from it scopes
 * under the query's host.
 *
 * @example
 * ```ts
 * const sideNav = getLoader(SideNav);
 * const open = sideNav.getHarness(Button);
 * open.should('have.text', 'Open Dialog');
 * open.click();
 * ```
 *
 * @remarks `getLoader()` with no query stays at the document. Lazy either way —
 * nothing is enqueued until a command is linked into the queue.
 */
export function getLoader<T extends HarnessLike>(
  query?: HarnessQuery<T>,
): CypressLoader {
  const environment = CypressEnvironment.fromGlobalCy(cy);
  return cypressLoader(
    query ? environment.getChildLoader(query) : environment,
  );
}
