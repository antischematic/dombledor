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

// A FlowBuilder is a recorded pipeline of steps against a root locator, never
// an executing process. Awaiting it once at the call boundary runs the steps
// (sequentially on Playwright; compiled into a single pipeline on Cypress).
// Building a flow must never use async/await: steps are data.

export type FlowReads = Record<string, unknown>;

export interface FlowContext<E, R> {
  loc: E;
  reads: R;
}

export type FlowStep<E> =
  | { op: 'action'; fn: (loc: E, reads: FlowReads) => unknown }
  | { op: 'read'; key: string; fn: (loc: E, reads: FlowReads) => unknown }
  // The raw predicate: each backend interprets it its own way — Playwright
  // polls it, Cypress compiles it into a should(cb) retry unit.
  | { op: 'until'; predicate: (loc: E) => boolean | Promise<boolean>; timeout?: number }
  | { op: 'root'; locator: TestLocator<any> }
  // `return`/`returnWith`: produces the flow's resolved value. Backends run
  // these AFTER every earlier step has settled, so returnWith sees all reads
  // (on Cypress the read captures are queued callbacks — build-time evaluation
  // would observe an empty context).
  | { op: 'final'; fn: (loc: E, reads: FlowReads) => unknown };

// Steps are awaited sequentially, each against the locator the previous step
// left in scope; `root` steps re-point later steps. The executor is injected
// per backend (sequential-await on Playwright, single-pipeline compile on
// Cypress), so the core never touches a runner.
export type FlowExecutor<E> = (
  steps: ReadonlyArray<FlowStep<E>>,
  root: E,
  reads: FlowReads,
) => Promise<unknown>;

// `until` polling budget for backends that cannot delegate the wait to the
// framework (Playwright). The Cypress executor will map it onto should(cb)
// retrying under defaultCommandTimeout instead.
export const DEFAULT_FLOW_TIMEOUT_MS = 5_000;
const FLOW_POLL_INTERVAL_MS = 50;

export class FlowTimeoutError extends Error {
  constructor(message = 'Flow timed out') {
    super(message);
    this.name = 'FlowTimeoutError';
  }
}

// A flow awaits to its `return`/`returnWith` value; recorded reads are
// consumed inside the flow via returnWith's context, not by the awaiting
// caller.
export class FlowBuilder<
  E extends TestLocator<E>,
  R extends FlowReads = FlowReads,
  V = unknown,
> implements Action<V>
{
  // `steps` and `rootLocator` are readable by adapters: a backend whose queue
  // is not promise-native (Cypress chainables) compiles a flow into that
  // representation so a runner can link it instead of awaiting `execute()`.
  constructor(
    readonly steps: ReadonlyArray<FlowStep<E>>,
    readonly rootLocator: E,
    private readonly executor: FlowExecutor<E>,
  ) {}

  private withStep(step: FlowStep<E>): FlowBuilder<E, R, V> {
    return new FlowBuilder([...this.steps, step], this.rootLocator, this.executor);
  }

  // V is phantom — the type the recorded flow resolves to. Each step method
  // declares its true resolved value so `yield* unwrap(builder)` infers the
  // resumed type at every generator call site.
  private stepWith<Resolved>(step: FlowStep<E>): FlowBuilder<E, R, Resolved> {
    return this.withStep(step) as unknown as FlowBuilder<E, R, Resolved>;
  }

  blur(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.blur(options) });
  }
  boundingBox(): FlowBuilder<E, R, BoundingBox | null> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.boundingBox() });
  }
  check(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.check(options) });
  }
  clear(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.clear(options) });
  }
  click(options?: ClickOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.click(options) });
  }
  dispatchEvent(
    type: string,
    eventInit?: Record<string, unknown>,
    options?: DispatchEventOptions,
  ): FlowBuilder<E, R, void> {
    return this.stepWith({
      op: 'action',
      fn: (loc) => loc.dispatchEvent(type, eventInit, options),
    });
  }
  fill(value: string, options?: FillOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.fill(value, options) });
  }
  focus(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.focus(options) });
  }
  hover(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.hover(options) });
  }
  selectOption(
    values: SelectOptionValues,
    options?: TimeoutOptions,
  ): FlowBuilder<E, R, string[]> {
    return this.stepWith({
      op: 'action',
      fn: (loc) => loc.selectOption(values, options),
    });
  }

  read<K extends string, Read>(
    key: K,
    fn: (loc: E) => Read | Promise<Read>,
  ): FlowBuilder<E, R & Record<K, Read>, Read> {
    return new FlowBuilder<E, R & Record<K, Read>, Read>(
      [...this.steps, { op: 'read', key, fn }],
      this.rootLocator,
      this.executor,
    );
  }

  getAttribute(name: string, options?: TimeoutOptions): FlowBuilder<E, R, string | null> {
    return this.stepWith({
      op: 'action',
      fn: (loc) => loc.getAttribute(name, options),
    });
  }

  isVisible(): FlowBuilder<E, R, boolean> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.isVisible() });
  }

  textContent(options?: TimeoutOptions): FlowBuilder<E, R, string | null> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.textContent(options) });
  }

  until(
    predicate: (loc: E) => boolean | Promise<boolean>,
    options: { timeout?: number } = {},
  ): FlowBuilder<E, R, boolean> {
    return this.stepWith({ op: 'until', predicate, timeout: options.timeout });
  }

  root<E2 extends TestLocator<E2>>(locator: E2): FlowBuilder<E2, R, V> {
    // The executor still starts at the ORIGINAL root: the recorded root step
    // re-points the locator in scope for subsequent steps only, so steps
    // recorded before the re-root keep running against the previous root.
    return new FlowBuilder<E2, R, V>(
      [...this.steps, { op: 'root', locator }] as FlowStep<E2>[],
      this.rootLocator as unknown as E2,
      this.executor as unknown as FlowExecutor<E2>,
    );
  }

  return<T>(value: T): FlowBuilder<E, R, T> {
    return new FlowBuilder<E, R, T>(
      [...this.steps, { op: 'final', fn: () => value }],
      this.rootLocator,
      this.executor,
    );
  }

  returnWith<T>(
    fn: (context: FlowContext<E, R>) => T | Promise<T>,
  ): FlowBuilder<E, R, T> {
    return new FlowBuilder<E, R, T>(
      [...this.steps, { op: 'final', fn: (loc, reads) => fn({ loc, reads: reads as R }) }],
      this.rootLocator,
      this.executor,
    );
  }

  then<TResult1 = V, TResult2 = never>(
    onfulfilled?:
      | ((value: V) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  execute(): Promise<V> {
    const reads: FlowReads = {};
    return this.executor(this.steps, this.rootLocator, reads).then(
      (result) => result as V,
    );
  }

  // The Action protocol: `yield* flow` inside a harness generator. The
  // one-shot iterator yields the flow itself once — the runner awaits it
  // (then/execute) — and completes with the resumed (resolved) value, so
  // the yield* expression infers V with no annotations.
  [Symbol.iterator](): Iterator<Action<any>, V, any> {
    let delivered = false;
    return {
      next: (value?: unknown) => {
        if (!delivered) {
          delivered = true;
          return { done: false, value: this };
        }
        return { done: true, value: value as V };
      },
    };
  }
}

// The Playwright backend: a plain sequential-await interpreter. Locator calls
// are native and lazily re-resolved by the framework, so awaiting each step in
// order gets auto-waiting and late-DOM retries for free. `until` polls here
// (isVisible-style immediates need a budget); the Cypress backend maps the
// same step onto should(cb) retrying under the framework timeout instead.
export const sequentialExecutor: FlowExecutor<any> = async (steps, root, reads) => {
  let loc: any = root;
  let result: unknown;
  for (const step of steps) {
    if (step.op === 'root') {
      loc = step.locator;
      continue;
    }
    if (step.op === 'until') {
      result = await pollPredicate(step.predicate, loc, step.timeout);
      continue;
    }
    result = await step.fn(loc, reads);
    if (step.op === 'read') {
      reads[step.key] = result;
    }
  }
  return result;
};

async function pollPredicate(
  predicate: (loc: any) => boolean | Promise<boolean>,
  loc: any,
  timeout?: number,
): Promise<boolean> {
  const deadline = Date.now() + (timeout ?? DEFAULT_FLOW_TIMEOUT_MS);
  for (;;) {
    if (await predicate(loc)) {
      return true;
    }
    if (Date.now() > deadline) {
      throw new FlowTimeoutError('Flow predicate never became true');
    }
    await new Promise((resolve) => setTimeout(resolve, FLOW_POLL_INTERVAL_MS));
  }
}