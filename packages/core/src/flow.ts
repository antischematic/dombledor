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

/** The accumulator a flow's `read` steps write into. */
export type FlowReads = Record<string, unknown>;

/**
 * What a `final` step is handed: the locator in scope and every read the flow
 * has recorded so far.
 */
export interface FlowContext<E, R> {
  loc: E;
  reads: R;
}

/**
 * One recorded step of a flow. The union is data — nothing here executes.
 *
 * @remarks `final` steps run AFTER every earlier step has settled, so
 * `returnWith` observes all reads. Each backend interprets `until` its own way
 * and requires its predicate to be synchronous. See `flow.mdx`.
 */
export type FlowStep<E> =
  | { op: 'action'; fn: (loc: E, reads: FlowReads) => unknown }
  | { op: 'read'; key: string; fn: (loc: E, reads: FlowReads) => unknown }
  // The raw predicate: each backend interprets it its own way — Playwright
  // polls it, Cypress compiles it into a should(cb) retry unit.
  | { op: 'until'; predicate: (loc: E) => boolean | Promise<boolean>; timeout?: number }
  | { op: 'root'; locator: TestLocator<any> }
  | { op: 'final'; fn: (loc: E, reads: FlowReads) => unknown };

/**
 * The executor that runs a flow's recorded steps. Injected per backend
 * (sequential-await on Playwright, single-pipeline compile on Cypress), so
 * the core never touches a runner.
 *
 * @remarks Steps run sequentially, each against the locator the previous step
 * left in scope; a `root` step re-points later steps only.
 */
export type FlowExecutor<E> = (
  steps: ReadonlyArray<FlowStep<E>>,
  root: E,
  reads: FlowReads,
) => Promise<unknown>;

/**
 * The `until` polling budget for backends that cannot delegate the wait to
 * the framework.
 *
 * @remarks Playwright polls with this budget and throws {@link
 * FlowTimeoutError} on expiry; the Cypress backend maps the same step onto
 * `should(cb)` retrying under `defaultCommandTimeout` instead, so this constant
 * does not bound it.
 */
export const DEFAULT_FLOW_TIMEOUT_MS = 5_000;
const FLOW_POLL_INTERVAL_MS = 50;

/**
 * Thrown when an `until` predicate never becomes true within its budget.
 */
export class FlowTimeoutError extends Error {
  constructor(message = 'Flow timed out') {
    super(message);
    this.name = 'FlowTimeoutError';
  }
}

/**
 * A recorded pipeline of steps against a root locator, and the only way to
 * build one. Awaiting it once at the call boundary runs the steps.
 *
 * @example
 * ```ts
 * // Backend-side, module-private: a harness never reaches this.
 * function flowAt(root: Locator): FlowBuilder<Locator> {
 *   return new FlowBuilder([], root, sequentialExecutor);
 * }
 *
 * const step = flowAt(host)
 *   .fill('ada')
 *   .click()
 *   .returnWith(({ reads }) => reads.mark);
 *
 * const mark = await step;          // runs the pipeline
 * yield* step;                      // or composes into a harness generator
 * ```
 *
 * @remarks Internal: this class is exported only from the `./internal` subpath.
 * A harness composes generator `yield*` instead — see `harness.mdx`.
 *
 * @typeParam E — the locator steps run against.
 * @typeParam R — the reads recorded so far, widened by each `read` step.
 * @typeParam V — phantom: the type the recorded flow resolves to.
 *
 * @remarks Building a flow must NEVER use `async`/`await` — steps are data,
 * and awaiting inside a builder executes at build time. A flow awaits to its
 * `return`/`returnWith` value; recorded reads are consumed inside the flow via
 * `returnWith`'s context, not by the awaiting caller. See `flow.mdx`.
 */
export class FlowBuilder<
  E extends TestLocator<E>,
  R extends FlowReads = FlowReads,
  V = unknown,
> implements Action<V>
{
  constructor(
    /**
     * The recorded steps, in order. Readable by adapters: a backend whose
     * queue is not promise-native (Cypress chainables) compiles the flow into
     * that representation so a runner can link it instead of awaiting
     * {@link FlowBuilder.execute}.
     */
    readonly steps: ReadonlyArray<FlowStep<E>>,
    /** The locator the executor starts from. */
    readonly rootLocator: E,
    private readonly executor: FlowExecutor<E>,
  ) {}

  private withStep(step: FlowStep<E>): FlowBuilder<E, R, V> {
    return new FlowBuilder([...this.steps, step], this.rootLocator, this.executor);
  }

  /**
   * `V` is phantom — the type the recorded flow resolves to. Each step method
   * declares its true resolved value so a bare `yield* builder` infers the
   * resumed type at every generator call site.
   */
  private stepWith<Resolved>(step: FlowStep<E>): FlowBuilder<E, R, Resolved> {
    return this.withStep(step) as unknown as FlowBuilder<E, R, Resolved>;
  }

  /** Records a `blur` step. */
  blur(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.blur(options) });
  }
  /** Records a `boundingBox` step. */
  boundingBox(): FlowBuilder<E, R, BoundingBox | null> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.boundingBox() });
  }
  /** Records a `check` step. */
  check(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.check(options) });
  }
  /** Records a `clear` step. */
  clear(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.clear(options) });
  }
  /** Records a `click` step. */
  click(options?: ClickOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.click(options) });
  }
  /** Records a `dispatchEvent` step. */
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
  /** Records a `fill` step. */
  fill(value: string, options?: FillOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.fill(value, options) });
  }
  /** Records a `focus` step. */
  focus(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.focus(options) });
  }
  /** Records a `hover` step. */
  hover(options?: TimeoutOptions): FlowBuilder<E, R, void> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.hover(options) });
  }
  /** Records a `selectOption` step. */
  selectOption(
    values: SelectOptionValues,
    options?: TimeoutOptions,
  ): FlowBuilder<E, R, string[]> {
    return this.stepWith({
      op: 'action',
      fn: (loc) => loc.selectOption(values, options),
    });
  }

  /**
   * Records a step that stores a value under `key`, widening the flow's reads
   * type. The value is available to later `read` steps and to
   * {@link FlowBuilder.returnWith}.
   *
   * @example
   * ```ts
   * const flow = root.getAttribute('data-mark')
   *   .read('mark', (_, reads) => reads.mark)
   *   .returnWith(({ reads }) => reads.mark);
   * ```
   */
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

  /** Records a `getAttribute` step. */
  getAttribute(name: string, options?: TimeoutOptions): FlowBuilder<E, R, string | null> {
    return this.stepWith({
      op: 'action',
      fn: (loc) => loc.getAttribute(name, options),
    });
  }

  /** Records an `isVisible` step. */
  isVisible(): FlowBuilder<E, R, boolean> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.isVisible() });
  }

  /** Records a `textContent` step. */
  textContent(options?: TimeoutOptions): FlowBuilder<E, R, string | null> {
    return this.stepWith({ op: 'action', fn: (loc) => loc.textContent(options) });
  }

  /**
   * Records a step that waits until `predicate` holds, resolving to `true`.
   *
   * @example
   * ```ts
   * yield* root.until((loc) => loc.isVisible());
   * ```
   *
   * @remarks Each backend interprets the predicate its own way — Playwright
   * polls it within {@link DEFAULT_FLOW_TIMEOUT_MS}, Cypress folds it into a
   * `should(cb)` retry unit. On Cypress the predicate must evaluate
   * synchronously; the element view it receives returns raw values, never
   * Promises. See `flow.mdx`.
   */
  until(
    predicate: (loc: E) => boolean | Promise<boolean>,
    options: { timeout?: number } = {},
  ): FlowBuilder<E, R, boolean> {
    return this.stepWith({ op: 'until', predicate, timeout: options.timeout });
  }

  /**
   * Re-points the locator later steps run against, and narrows the flow's host
   * type to it.
   *
   * @remarks The executor still starts at the ORIGINAL root: the recorded root
   * step re-points the locator in scope for subsequent steps only, so steps
   * recorded before the re-root keep running against the previous root.
   */
  root<E2 extends TestLocator<E2>>(locator: E2): FlowBuilder<E2, R, V> {
    return new FlowBuilder<E2, R, V>(
      [...this.steps, { op: 'root', locator }] as FlowStep<E2>[],
      this.rootLocator as unknown as E2,
      this.executor as unknown as FlowExecutor<E2>,
    );
  }

  /** Records the flow's resolved value. */
  return<T>(value: T): FlowBuilder<E, R, T> {
    return new FlowBuilder<E, R, T>(
      [...this.steps, { op: 'final', fn: () => value }],
      this.rootLocator,
      this.executor,
    );
  }

  /**
   * Records a resolved value computed from the flow's context — the locator in
   * scope and every read recorded so far.
   *
   * @example
   * ```ts
   * const mark = root
   *   .read('mark', (loc) => loc.getAttribute('data-mark'))
   *   .returnWith(({ reads }) => reads.mark);
   * ```
   *
   * @remarks Runs AFTER every earlier step has settled, which is what makes the
   * reads visible. Build-time evaluation would observe an empty context.
   */
  returnWith<T>(
    fn: (context: FlowContext<E, R>) => T | Promise<T>,
  ): FlowBuilder<E, R, T> {
    return new FlowBuilder<E, R, T>(
      [...this.steps, { op: 'final', fn: (loc, reads) => fn({ loc, reads: reads as R }) }],
      this.rootLocator,
      this.executor,
    );
  }

  /** Runs the flow when awaited. See {@link FlowBuilder.execute}. */
  then<TResult1 = V, TResult2 = never>(
    onfulfilled?:
      | ((value: V) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  /**
   * Runs the recorded steps through the injected executor, with a fresh reads
   * accumulator, resolving to the flow's `return`/`returnWith` value.
   */
  execute(): Promise<V> {
    const reads: FlowReads = {};
    return this.executor(this.steps, this.rootLocator, reads).then(
      (result) => result as V,
    );
  }

  /**
   * The {@link Action} protocol: `yield* flow` inside a harness generator.
   *
   * @remarks The one-shot iterator yields the flow itself once — the runner
   * awaits it (`then`/`execute`) — and completes with the resumed (resolved)
   * value, so the `yield*` expression infers `V` with no annotations.
   */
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

/**
 * The Playwright backend's executor: a plain sequential-await interpreter.
 *
 * @remarks Locator calls are native and lazily re-resolved by the framework,
 * so awaiting each step in order gets auto-waiting and late-DOM retries for
 * free. `until` polls here (an `isVisible`-style immediate needs a budget);
 * the Cypress backend maps the same step onto `should(cb)` retrying under the
 * framework timeout instead. See `flow.mdx`.
 */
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