import type { Action } from './action.ts';
import type { TestLocator } from './actions.ts';
import { wrapHarness } from './drain.ts';
import type { HarnessFor } from './drain.ts';
import type { ParsedKey } from './keys.ts';
import type {
  AriaRole,
  RoleOptions,
  TextMatch,
  TextOptions,
} from './locator.ts';
import type { HarnessLoader } from './loader.ts';
import { HarnessPredicate } from './predicate.ts';
import type {
  HarnessConstructor,
  HarnessFilters,
  HarnessLike,
  HarnessQuery,
} from './predicate.ts';

/**
 * The query surface a lowering root must provide — and the ONLY surface the
 * environment ever applies to its root.
 *
 * @remarks Playwright's `Page` and `Locator` both satisfy it with identical
 * semantics, which is what lets a single environment be rooted on either.
 * Everything else in the `Queryable` algebra (`and`/`or`/`filter`/`first`/
 * `last`/`nth`) and every action run on *results*, never on the root — so a
 * query that cannot start with one of these eight has no valid lowering and
 * must throw. See `environment.mdx`.
 */
export interface QueryRoot<E> {
  locator(selector: string): E;
  getByRole(role: AriaRole, options?: RoleOptions): E;
  getByText(text: TextMatch, options?: TextOptions): E;
  getByAltText(altText: TextMatch, options?: TextOptions): E;
  getByLabel(label: TextMatch, options?: TextOptions): E;
  getByPlaceholder(placeholder: TextMatch, options?: TextOptions): E;
  getByTestId(testId: string): E;
  getByTitle(title: TextMatch, options?: TextOptions): E;
}

function pickDefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry != null),
  ) as Partial<T>;
}

/**
 * Interprets declarative queries as compositions of the `Queryable` algebra.
 * It never resolves anything itself, and gains racing (`or`/`and`/`first`/
 * `nth`) for free because the algebra lives on `E`.
 *
 * @typeParam E — the host type: what a harness narrows to after lowering,
 * always a real element satisfying the full `TestLocator` contract.
 * @typeParam R — the root type: the scope queries lower *from*, which a backend
 * may widen beyond `E`. Playwright's document root is a `Page`, a valid
 * `QueryRoot` but not a locator. The default keeps single-root backends
 * (Cypress, fakes) spelled as they were.
 *
 * @example
 * ```ts
 * class FakeEnvironment extends HarnessEnvironment<FakeLocator> {
 *   createEnvironment(element: FakeLocator) { return new FakeEnvironment(element); }
 *   documentRoot() { return this.root; }
 *   action<T>() { throw new Error('not supported'); }
 *   keyboardPress() { throw new Error('not supported'); }
 * }
 *
 * const button = new FakeEnvironment(documentRoot).getHarness(Button.with('Save'));
 * ```
 *
 * @remarks Two type parameters, one root: `root` is never duplicated, so a
 * document-rooted environment reads its host by narrowing it through
 * `createEnvironment`. See `environment.mdx`.
 */
export abstract class HarnessEnvironment<
  E extends TestLocator<E>,
  R extends QueryRoot<E> = E,
> implements HarnessLoader<E, R> {
  constructor(
    /**
     * The one scope every query lowers from. Never duplicated: a
     * document-rooted environment reads its host by narrowing this through
     * `createEnvironment`, which is why no second root field exists.
     */
    readonly root: R
  ) {}

  /**
   * Roots a new environment. Accepts either a lowered element or a root
   * scope, because both are valid places to root an environment: a harness
   * host (`E`) and the document (`R`).
   */
  abstract createEnvironment(element: E | R): HarnessEnvironment<E, R>;

  /** The document scope, as a `QueryRoot` that need not be a locator. */
  abstract documentRoot(): R;

  /**
   * Backend seam: the `Action` unit a harness action method returns for this
   * host. Playwright records the call into a flow and awaits it natively;
   * Cypress returns a chainable-based unit whose iterator yields the
   * chainable, so generator pumps stay inside the queue.
   *
   * @remarks The ONLY action surface: every {@link Harness} action method —
   * `until` included — routes through here, so a backend drives a harness
   * without ever exposing a flow. A backend that records steps keeps them in a
   * module-private builder, never on the class.
   */
  abstract action<T>(name: string, host: E, args: unknown[]): Action<T>;

  /**
   * Backend seam for the page-level keyboard convenience — NOT a locator
   * action: the key goes to whatever the page has focused, so the caller owns
   * focus before pressing (Playwright `page.keyboard`, Cypress `cy.press`).
   *
   * @remarks The key arrives already parsed and shape-validated (see
   * `keys.ts`); the backend maps it to its own syntax and rejects what it
   * cannot express. No timeout option — a bare key press has nothing to wait
   * on.
   */
  abstract keyboardPress(key: ParsedKey): Action<void>;

  /**
   * Backend seam: how a constructed harness is wrapped for the consumer
   * boundary. The default drains generator methods with the native-Promise
   * loop (Playwright); queued backends override with their own drainable.
   */
  protected wrap<T extends object>(harness: T): HarnessFor<T> {
    return wrapHarness(harness);
  }

  /** A loader scoped to the document instead of to this environment's root. */
  documentRootLoader(): HarnessEnvironment<E, R> {
    return this.createEnvironment(this.documentRoot());
  }

  /**
   * A deferred {@link HarnessEnvironment.getHarness}: resolution happens when
   * the returned function is invoked, not now.
   */
  locatorFor<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): () => HarnessFor<T> {
    return () => this.getHarness(...query);
  }

  /**
   * A loader scoped to the single host a query resolves: every query on the
   * child lowers under that element.
   *
   * @example
   * ```ts
   * // At document scope Button would match four buttons; scoped to the one
   * // dialog host, exactly one.
   * const submit = environment
   *   .documentRootLoader()
   *   .getChildLoader(DialogPart)
   *   .getHarness(Button);
   * ```
   *
   * @remarks One query, not a race — scoping names one element; racing
   * candidates belongs to {@link HarnessEnvironment.getHarness}. Synchronous
   * and lazy: `resolveQuery` only RECORDS ops/locators, so the child's first
   * query pays the wait.
   */
  getChildLoader<T extends HarnessLike>(
    query: HarnessQuery<T>,
  ): HarnessLoader<E, R> {
    const { locator } = this.resolveQuery(query);
    return this.createEnvironment(locator);
  }

  /**
   * The consumer boundary: the constructed harness is wrapped so its generator
   * methods drain at the call boundary (see `drain.ts`). Action methods and
   * queries pass through untouched.
   *
   * @example
   * ```ts
   * const save = environment.getHarness(Button.with('Save'));
   * // Several queries race: the first match wins.
   * const either = environment.getHarness(Button.with('Save'), Button.with('OK'));
   * ```
   */
  getHarness<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): HarnessFor<T> {
    const [first, ...rest] = query.map((entry) => this.resolveQuery(entry));
    let locator = first.locator;
    for (const entry of rest) {
      locator = locator.or(entry.locator);
    }
    if (rest.length > 0) {
      locator = locator.first();
    }
    return this.wrap(
      this.createComponentHarness(first.harnessType, locator),
    );
  }

  /**
   * The harness at index `i` among a query's matches — the loader-level twin
   * of the locator algebra's `nth(i)`.
   *
   * @example
   * ```ts
   * // The second row of a grid, whichever elements the query matches.
   * const row = environment.getHarnessAtIndex(1, Row.with('data-slot=row'));
   * ```
   *
   * @remarks `nth` pins exactly one element among the matches, so the strict
   * single-element contract holds and the wait is defined: the backend waits
   * for the i-th match to exist.
   */
  getHarnessAtIndex<T extends HarnessLike>(
    index: number,
    query: HarnessQuery<T>,
  ): HarnessFor<T> {
    const { harnessType, locator } = this.resolveQuery(query);
    return this.wrap(
      this.createComponentHarness(harnessType, locator.nth(index)),
    );
  }

  protected createComponentHarness<T extends HarnessLike>(
    harnessType: HarnessConstructor<T>,
    element: E,
  ): T {
    return new harnessType(this.createEnvironment(element));
  }

  /**
   * Lowers a `content:` (descendant) query. Overridden by backends whose
   * runtime re-roots the inner locator of `filter({ has })`.
   *
   * @remarks Playwright re-roots it under the outer candidate, so an inner
   * selector carrying an element prefix (e.g. `body >>`) can never match
   * inside it; the Playwright environment lowers against a prefix-less
   * document scope instead. See `environment.mdx`.
   */
  protected contentQuery(
    query: HarnessQuery<any>,
    root: QueryRoot<E> = this.root,
  ): E {
    return this.resolveQuery(query, root).locator;
  }

  protected resolveQuery<T extends HarnessLike>(
    query: HarnessQuery<T>,
    root: QueryRoot<E> = this.root,
  ): { harnessType: HarnessConstructor<T>; locator: E } {
    if (typeof query === 'function') {
      return {
        harnessType: query,
        locator: this.hostLocator(query.hostSelector, {}, root),
      };
    }
    const resolved = query instanceof HarnessPredicate ? query.build() : query;
    const { harnessType, ...filters } = resolved;
    return {
      harnessType,
      locator: this.hostLocator(harnessType.hostSelector, filters, root),
    };
  }

  /**
   * Lowers one query to a locator: merges the harness class's `hostSelector`
   * with the caller's filters, then intersects the `getBy*`/`id` results.
   */
  protected hostLocator(
    hostSelector: string | HarnessFilters,
    filters: HarnessFilters,
    root: QueryRoot<E> = this.root,
  ): E {
    const merged: HarnessFilters = {
      ...(typeof hostSelector === 'string' ? {} : hostSelector),
      ...filters,
    };
    // An object host carries no selector of its own, so the scope starts
    // empty: the first getBy*/id query becomes it and everything after
    // intersects. A string host lowers straight off the root.
    let locator: E | undefined =
      typeof hostSelector === 'string' ? root.locator(hostSelector) : undefined;

    const roleOptions = pickDefined({
      name: merged.name,
      exact: merged.exact,
      checked: merged.checked,
      expanded: merged.expanded,
      level: merged.level,
      pressed: merged.pressed,
      selected: merged.selected,
    });
    const getByQueries: Array<{
      value: unknown;
      query: (value: any) => E;
    }> = [
      {
        value: merged.role,
        query: (value) => root.getByRole(value as AriaRole, roleOptions),
      },
      {
        value: merged.placeholder,
        query: (value) =>
          root.getByPlaceholder(value as TextMatch, { exact: merged.exact }),
      },
      {
        value: merged.altText,
        query: (value) =>
          root.getByAltText(value as TextMatch, { exact: merged.exact }),
      },
      {
        value: merged.title,
        query: (value) =>
          root.getByTitle(value as TextMatch, { exact: merged.exact }),
      },
    ];
    for (const { value, query } of getByQueries) {
      if (value == null) {
        continue;
      }
      const next = query(value);
      locator = locator == null ? next : locator.and(next);
    }
    if (merged.id != null) {
      const byId = root.locator(`[id=${JSON.stringify(merged.id)}]`);
      locator = locator == null ? byId : locator.and(byId);
    }
    if (locator == null) {
      // First-selector rule — see environment.mdx.
      throw new Error(
        'A harness query must start with a core selector: a hostSelector string, or one of the "role", "placeholder", "altText", "title" or "id" options',
      );
    }
    if (merged.text != null) {
      // filter({ hasText }) has no exact option; an explicit `exact` lowers
      // through getByText instead — see environment.mdx.
      if (typeof merged.text === 'string' && merged.exact != null) {
        locator = locator.getByText(merged.text, { exact: merged.exact });
      } else {
        locator = locator.filter({ hasText: merged.text });
      }
    }
    if (merged.content != null) {
      const contents = Array.isArray(merged.content)
        ? merged.content
        : [merged.content];
      for (const content of contents) {
        locator = locator.filter({ has: this.contentQuery(content, root) });
      }
    }
    return locator;
  }
}