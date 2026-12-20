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
import type { FlowBuilder } from './flow.ts';
import type { Key } from './keys.ts';
import { parseKey } from './keys.ts';
import { HarnessPredicate } from './predicate.ts';
import type {
  HarnessConstructor,
  HarnessLike,
  HarnessQuery,
  WithQuery,
} from './predicate.ts';
import { HarnessFor } from './drain.ts';

// Harness actions are recorded steps, not executing promises: each returns an
// Action over the harness host — awaitable at a call boundary, and
// `yield*`-able inside a harness generator (authoring surface). The Flow
// vocabulary (steps, reads, returnWith) is internal: generators replace it at
// the authoring level.
export class Harness {
  constructor(protected readonly environment: HarnessEnvironment<any>) {}

  get host(): TestLocator<any> {
    return this.environment.root;
  }

  protected createFlow(): FlowBuilder<TestLocator<any>> {
    return this.environment.createFlow(this.host);
  }

  // Action methods route through the environment seam so each backend owns
  // the unit shape: a recorded FlowBuilder on Playwright, a chainable-based
  // CypressUnit on Cypress. Both satisfy Action<T>.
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
  // Page-level convenience, not a harness-scoped action: the key lands on
  // whatever the page has focused, so the caller owns focus first. The key is
  // parsed here — the one validation point — so a bad key never reaches a
  // runner, and each backend receives the same normalized structure.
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

  protected documentRoot(): HarnessEnvironment<any> {
    return this.environment.documentRootEnvironment();
  }

  protected locatorFor<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): () => HarnessFor<T> {
    return this.environment.locatorFor(...query);
  }

  // The returned harness is a proxy whose generator methods drain at the
  // call boundary (Drainable). Inside a generator body the yield* currency
  // is the Action — proxies pass those through untouched.
  protected getHarness<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): HarnessFor<T> {
    return this.environment.getHarness(...query);
  }
}

export class HTMLHarness extends Harness {
  static with<U extends Harness>(
    this: HarnessConstructor<U>,
    query: WithQuery,
  ): HarnessPredicate<U> {
    return new HarnessPredicate(query, this);
  }
}