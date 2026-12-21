import type { TestLocator } from './actions.ts';
import type { HarnessFor } from './drain.ts';
import type { QueryRoot } from './environment.ts';
import type { HarnessLike, HarnessQuery } from './predicate.ts';

/**
 * The consumer-facing face of the harness system: a factory that scopes
 * harness queries to one root. Tests and page objects hold a loader; the
 * backend seams on `HarnessEnvironment` stay behind it.
 *
 * @example
 * ```ts
 * const dialog = loader.getChildLoader(DialogPart);
 * const confirm = dialog.getHarness(Button.with('Confirm'));
 * await confirm.click();
 * ```
 *
 * @typeParam E — the host type: a real element satisfying the full
 * `TestLocator` contract.
 * @typeParam R — the lowering root, which a backend may widen beyond `E`
 * (Playwright roots on `Locator | Page`).
 *
 * @remarks Synchronous by contract: resolving a query only records ops, so
 * resolution waits at the `await`/`yield*` boundary, never at the call. And
 * every locator resolves to AT MOST ONE element — a query matching many fails
 * just as one matching none does, which is why the set-shaped CDK members
 * (`getAllHarnesses`, `countHarnesses`, `hasHarness`, `getHarnessOrNull`,
 * `getAllChildLoaders`) are absent here. See `loader.mdx`, which also records
 * the do-not-break rule that all four imports above stay `import type`: they
 * close a cycle with `environment.ts` that only types, never runtime, need.
 */
export interface HarnessLoader<
  E extends TestLocator<E>,
  R extends QueryRoot<E> = E,
> {
  /**
   * The one scope every query lowers from: the loader's root element, or on
   * Playwright its document scope.
   */
  readonly root: R;

  /**
   * A loader scoped to the single host a query resolves: every query on the
   * child lowers under that element.
   *
   * @example
   * ```ts
   * // At document scope Button would match four buttons; scoped to the one
   * // dialog host, exactly one.
   * const submit = loader.getChildLoader(DialogPart).getHarness(Button);
   * ```
   *
   * @remarks One query, not a race — scoping names one element; racing
   * candidates belongs to {@link HarnessLoader.getHarness}. Synchronous and
   * lazy: the child's first query pays the wait.
   */
  getChildLoader<T extends HarnessLike>(query: HarnessQuery<T>): HarnessLoader<E, R>;

  /**
   * The single harness a query resolves, wrapped for the consumer boundary
   * (`HarnessFor`: generator methods drain at the call boundary).
   *
   * @example
   * ```ts
   * const save = loader.getHarness(Button.with('Save'));
   * // Several queries race: the first match wins.
   * const either = loader.getHarness(Button.with('Save'), Button.with('OK'));
   * ```
   */
  getHarness<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): HarnessFor<T>;

  /**
   * The single harness at `index` among a query's matches — the loader-level
   * twin of the locator algebra's `nth(i)`.
   *
   * @example
   * ```ts
   * const second = loader.getHarnessAtIndex(1, Row);
   * ```
   *
   * @remarks One query, like {@link HarnessLoader.getChildLoader}: the index
   * pins exactly one element, so the wait is well-defined and racing
   * candidates belongs to {@link HarnessLoader.getHarness}.
   */
  getHarnessAtIndex<T extends HarnessLike>(
    index: number,
    query: HarnessQuery<T>,
  ): HarnessFor<T>;

  /**
   * A deferred {@link HarnessLoader.getHarness}: resolution happens when the
   * returned function is invoked, not now.
   *
   * @example
   * ```ts
   * // Compose the harness before the element it names exists.
   * const save = loader.locatorFor(Button.with('Save'));
   * await save().click();
   * ```
   */
  locatorFor<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): () => HarnessFor<T>;
}