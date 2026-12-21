import type { Locator, Page } from '@playwright/test';
import type { Action } from '@antischematic/dombledor';
import { promiseAction } from '@antischematic/dombledor';
import { HarnessEnvironment } from '@antischematic/dombledor';
import { FlowBuilder, sequentialExecutor } from '@antischematic/dombledor/internal';
import type { ParsedKey } from '@antischematic/dombledor';
import type { HarnessQuery } from '@antischematic/dombledor';

/**
 * The step recorder, module-private on purpose: `action` is the only seam a
 * harness crosses, so a flow never has to be reachable from the environment.
 */
function flowAt(root: Locator): FlowBuilder<Locator> {
  return new FlowBuilder([], root, sequentialExecutor);
}

/**
 * The Playwright environment: a `HarnessEnvironment` rooted on a `Page` (or a
 * `Locator`) that supplies only the root-scoping and document seams, because
 * Playwright's `Locator` already satisfies the full `TestLocator` contract.
 *
 * @example
 * ```ts
 * const environment = PlaywrightEnvironment.fromPage(page);
 * const save = environment.getHarness(Button.with('Save'));
 * await save.click();
 * ```
 *
 * @remarks Rooted on the Page, NOT on a locator: Playwright builds a locator's
 * selector from its whole chain, so a root prefix would leak into every
 * recorded selector. See `environment.mdx`.
 */
export class PlaywrightEnvironment extends HarnessEnvironment<
  Locator,
  Locator | Page
> {
  constructor(root: Locator | Page) {
    super(root);
  }

  /**
   * Roots an environment on a `Page`.
   *
   * @example
   * ```ts
   * class Login extends PlaywrightEnvironment {}
   * const login = Login.fromPage(page);   // a Login, not the base env
   * ```
   *
   * @remarks Polymorphic through `this`, so a subclass's factory stays its own
   * type.
   */
  static fromPage<T extends typeof PlaywrightEnvironment>(
    this: T,
    page: Page,
  ): InstanceType<T> {
    return new this(page) as InstanceType<T>;
  }

  /**
   * Roots an environment on a `Locator`: every query then scopes under that
   * element.
   */
  static fromLocator(locator: Locator): PlaywrightEnvironment {
    return new PlaywrightEnvironment(locator);
  }

  /**
   * Both a lowered host and a document scope are valid roots, so the seam
   * accepts either and hands back the same environment class.
   */
  createEnvironment(element: Locator | Page): PlaywrightEnvironment {
    return new PlaywrightEnvironment(element);
  }

  /**
   * The `Action` unit: the recorded flow with the named method already applied.
   *
   * @remarks Awaitable (sequential interpreter) and `yield*`-able (`Action`
   * one-shot iterator), so no adapter-side wrapper type is needed. `until`
   * needs no special case — the recorder's own `until` step is exactly what a
   * harness `until` routes to.
   */
  action<T>(name: string, host: Locator, args: unknown[]): Action<T> {
    return (flowAt(host) as any)[name](...args);
  }

  /**
   * Presses a key on the *page*, not on the host: the key lands on whatever
   * the page has focused, so the caller owns focus first.
   *
   * @remarks Playwright is the key-vocabulary baseline, so the mapping is only
   * re-serialization of the parsed key.
   */
  keyboardPress(key: ParsedKey): Action<void> {
    const shortcut = [...key.modifiers, key.key].join('+');
    return promiseAction(this.documentRoot().keyboard.press(shortcut));
  }

  /**
   * The document scope. A `Locator` root narrows to its page; a `Page` root
   * already is it. Either way the scope handed back lowers prefix-free.
   */
  documentRoot(): Page {
    // A Locator carries a `page()` member, a Page does not — the discriminator
    // holds at runtime as well as in the types.
    return 'page' in this.root ? this.root.page() : this.root;
  }

  /**
   * Lowers a `content:` query against the document scope.
   *
   * @remarks Playwright re-roots the inner locator of `filter({ has })` under
   * the outer candidate, so an inner chain carrying a root prefix can never
   * match inside it. Do not lower against the (possibly narrowed) root. See
   * `environment.mdx`.
   */
  protected override contentQuery(query: HarnessQuery<any>): Locator {
    return this.resolveQuery(query, this.documentRoot()).locator;
  }
}