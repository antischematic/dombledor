import type { Locator, Page } from '@playwright/test';
import type { Action } from '../core/action.ts';
import { promiseAction } from '../core/action.ts';
import { HarnessEnvironment } from '../core/environment.ts';
import { FlowBuilder, sequentialExecutor } from '../core/flow.ts';
import type { ParsedKey } from '../core/keys.ts';
import type { HarnessQuery } from '../core/predicate.ts';

// Playwright's Locator natively satisfies TestLocator<Locator>: the query
// algebra (locator/getBy*/filter/and/or/first/last/nth), the actions, lazy
// resolution, auto-waiting and strict mode all come from the framework. The
// adapter only supplies the environment contract (root scoping + document).
//
// The environment roots on the Page, not on a locator. Playwright builds a
// locator's selector from its whole chain, so any root prefix leaks into every
// recorded selector; rooted on the Page the harness's first selector *is* the
// start of the chain, and the trace reads prefix-free. A Page is not a Locator,
// so the environment carries two type parameters rather than one: E is the host
// type (always a real Locator, produced by narrowing) and R is the root type
// (Locator | Page). Both are QueryRoots and the core only ever applies core
// selectors to the root, so the union is sound at the one place it is used.
export class PlaywrightEnvironment extends HarnessEnvironment<
  Locator,
  Locator | Page
> {
  constructor(root: Locator | Page) {
    super(root);
  }

  // Polymorphic: Login.fromPage(page) must yield a Login, not the base env.
  static fromPage<T extends typeof PlaywrightEnvironment>(
    this: T,
    page: Page,
  ): InstanceType<T> {
    return new this(page) as InstanceType<T>;
  }

  // A locator subject scopes queries under itself, so the root narrows to it.
  static fromLocator(locator: Locator): PlaywrightEnvironment {
    return new PlaywrightEnvironment(locator);
  }

  // Both a lowered host and a document scope are valid roots, so the seam
  // accepts either and hands back the same environment class.
  createEnvironment(element: Locator | Page): PlaywrightEnvironment {
    return new PlaywrightEnvironment(element);
  }

  createFlow(root: Locator): FlowBuilder<Locator> {
    return new FlowBuilder([], root, sequentialExecutor);
  }

  // The Playwright unit is the recorded FlowBuilder itself: awaitable
  // (sequential interpreter) and `yield*`-able (Action one-shot iterator).
  action<T>(name: string, host: Locator, args: unknown[]): Action<T> {
    return (this.createFlow(host) as any)[name](...args);
  }

  // Page-scoped, so no flow is recorded: the key goes to the focused element,
  // whatever the caller left focused. Playwright is the vocabulary baseline, so
  // the mapping is just re-serialization.
  keyboardPress(key: ParsedKey): Action<void> {
    const shortcut = [...key.modifiers, key.key].join('+');
    return promiseAction(this.documentRoot().keyboard.press(shortcut));
  }

  // A Locator root narrows to its page; a Page root already is the document
  // scope. Either way the scope handed back lowers prefix-free.
  documentRoot(): Page {
    // A Locator carries a `page()` member, a Page does not — the discriminator
    // holds at runtime as well as in the types.
    return 'page' in this.root ? this.root.page() : this.root;
  }

  // Playwright re-roots the inner locator of filter({has}) under the outer
  // candidate, so an inner chain carrying a root prefix can never match inside
  // it. Lower content queries against the document scope, never against the
  // (possibly narrowed) root.
  protected override contentQuery(query: HarnessQuery<any>): Locator {
    return this.resolveQuery(query, this.documentRoot()).locator;
  }
}