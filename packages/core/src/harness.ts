import type { Action } from './action.ts';
import type {
  BoundingBox,
  ClickOptions,
  DispatchEventOptions,
  FillOptions,
  SelectOptionValues,
  TestLocator,
  TimeoutOptions,
} from './actions.ts';
import type { HarnessEnvironment } from './environment.ts';
import type { Key } from './keys.ts';
import { parseKey } from './keys.ts';
import { HarnessPredicate } from './predicate.ts';
import type {
  HarnessConstructor,
  HarnessLike,
  HarnessQuery,
  WithQuery,
} from './predicate.ts';
import type { HarnessFor } from './drain.ts';

/**
 * The base class of every harness. Its action methods return recorded steps
 * rather than executing promises, and its protected members are the
 * authoring surface a subclass composes other harnesses from.
 *
 * @example
 * ```ts
 * class Button extends HTMLHarness {
 *   static hostSelector = '[data-slot=button]';
 *
 *   // A generator, not an async function: `await` is not legal here, and the
 *   // drain loop is what awaits each yielded Action.
 *   *state() {
 *     return {
 *       mark: yield* this.getAttribute('data-mark'),
 *       visible: yield* this.isVisible(),
 *     };
 *   }
 * }
 * ```
 *
 * @remarks The action methods mirror {@link Actions} member for member but
 * return `Action<T>` rather than `Promise<T>` — same semantics, recorded
 * instead of executed. {@link Harness.until} is the one addition, and it has
 * no `Actions` counterpart because a wait is not an element operation. All of
 * them route through the environment seam, so each backend owns the unit shape
 * and no flow ever has to be exposed. See `harness.mdx`.
 */
export class Harness {
  constructor(protected readonly environment: HarnessEnvironment<any>) {}

  /** The element this harness resolved to — the scope every query lowers from. */
  get host(): TestLocator<any> {
    return this.environment.root;
  }

  /** Moves focus off the element. */
  blur(options?: TimeoutOptions): Action<void> {
    return this.environment.action('blur', this.host, [options]);
  }
  boundingBox(): Action<BoundingBox | null> {
    return this.environment.action('boundingBox', this.host, []);
  }
  check(options?: TimeoutOptions): Action<void> {
    return this.environment.action('check', this.host, [options]);
  }
  clear(options?: TimeoutOptions): Action<void> {
    return this.environment.action('clear', this.host, [options]);
  }
  click(options?: ClickOptions): Action<void> {
    return this.environment.action('click', this.host, [options]);
  }
  dispatchEvent(
    type: string,
    eventInit?: Record<string, unknown>,
    options?: DispatchEventOptions,
  ): Action<void> {
    return this.environment.action('dispatchEvent', this.host, [
      type,
      eventInit,
      options,
    ]);
  }
  fill(value: string, options?: FillOptions): Action<void> {
    return this.environment.action('fill', this.host, [value, options]);
  }
  focus(options?: TimeoutOptions): Action<void> {
    return this.environment.action('focus', this.host, [options]);
  }
  getAttribute(
    name: string,
    options?: TimeoutOptions,
  ): Action<string | null> {
    return this.environment.action('getAttribute', this.host, [name, options]);
  }
  hover(options?: TimeoutOptions): Action<void> {
    return this.environment.action('hover', this.host, [options]);
  }
  isVisible(): Action<boolean> {
    return this.environment.action('isVisible', this.host, []);
  }
  /**
   * Presses a key on the *page*, not on this harness's host: the key lands on
   * whatever the page has focused, so the caller owns focus first.
   *
   * @example
   * ```ts
   * *dismiss() {
   *   yield* this.focus();
   *   yield* this.press('Escape');
   * }
   * ```
   *
   * @throws {UnsupportedKeyError} for a key string that is not shape-valid.
   * @remarks The one validation point: the key is parsed here so a bad key
   * never reaches a runner, and every backend receives the same normalized
   * structure. No timeout option — a bare key press has nothing to wait on.
   */
  press(key: Key): Action<void> {
    return this.environment.keyboardPress(parseKey(key));
  }
  selectOption(
    values: SelectOptionValues,
    options?: TimeoutOptions,
  ): Action<string[]> {
    return this.environment.action('selectOption', this.host, [values, options]);
  }
  textContent(options?: TimeoutOptions): Action<string | null> {
    return this.environment.action('textContent', this.host, [options]);
  }

  /**
   * Waits until `predicate` holds for this harness's host, resolving to `true`.
   *
   * @example
   * ```ts
   * *openAndSettle() {
   *   yield* this.click();
   *   yield* this.panel.until((host) => host.isVisible());
   * }
   * ```
   *
   * @throws {FlowTimeoutError} when the predicate never becomes true inside the
   * budget (Playwright only — see the remarks).
   * @remarks The ONE place the backends diverge. Playwright polls the predicate
   * against a real locator and honours `options.timeout`, defaulting to 5000ms;
   * Cypress folds it into a `should(cb)` retry unit bounded by
   * `defaultCommandTimeout` instead, and hands the predicate a synchronous
   * element view whose reads return RAW values — never Promises. So write the
   * predicate against raw reads, which is the intersection of both.
   */
  until(
    predicate: (host: TestLocator<any>) => boolean | Promise<boolean>,
    options?: { timeout?: number },
  ): Action<boolean> {
    return this.environment.action('until', this.host, [predicate, options]);
  }

  /**
   * A loader scoped to the document rather than to this harness's host — the
   * escape hatch for querying something the host does not contain.
   *
   * @example
   * ```ts
   * // The dialog portals as a sibling of the trigger, so the host cannot
   * // scope it: re-root at the document first.
   * const dialog = this.documentRoot().getHarness(DialogPart);
   * ```
   */
  protected documentRoot(): HarnessEnvironment<any> {
    return this.environment.documentRootLoader();
  }

  /**
   * A *deferred* {@link Harness.getHarness}: the query is resolved when the
   * returned function is invoked, not now. Use it to compose a harness before
   * the element it names exists.
   */
  protected locatorFor<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): () => HarnessFor<T> {
    return this.environment.locatorFor(...query);
  }

  /**
   * The harness a query resolves, wrapped for the consumer boundary.
   *
   * @example
   * ```ts
   * // One query: racing candidates with several.
   * const save = this.getHarness(Button.with('Save'));
   * const either = this.getHarness(Button.with('Save'), Button.with('OK'));
   * ```
   *
   * @remarks The result is a proxy whose generator methods drain at the call
   * boundary ({@link HarnessFor}). Inside a generator body the `yield*`
   * currency is the `Action` — proxies pass those through untouched.
   */
  protected getHarness<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): HarnessFor<T> {
    return this.environment.getHarness(...query);
  }
}

/**
 * The harness base for HTML documents. Adds the `with` query shorthand;
 * behaviour is otherwise identical to {@link Harness}.
 */
export class HTMLHarness extends Harness {
  /**
   * Builds a {@link HarnessPredicate} constraining this harness class.
   *
   * @example
   * ```ts
   * Button.with('Save');                        // by text
   * Button.with({ name: 'Save', exact: true }); // by filters
   * Button.with(DialogPart.with('Confirm'));    // by a descendant query
   * ```
   */
  static with<U extends Harness>(
    this: HarnessConstructor<U>,
    query: WithQuery,
  ): HarnessPredicate<U> {
    return new HarnessPredicate(query, this);
  }
}