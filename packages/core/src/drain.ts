import type { HarnessLike } from './predicate.ts';

/**
 * The result of calling a harness generator method: awaitable at a test's call
 * boundary, and `yield*`-composable inside another harness generator.
 *
 * @example
 * ```ts
 * const state: string = await form.submit();      // runs the drain loop
 * yield* form.submit();                            // composes into a caller
 * ```
 *
 * @remarks Runs the loop once, lazily, on the first await. See `drain.mdx`.
 */
export interface Drainable<R> {
  then<TResult1 = R, TResult2 = never>(
    onfulfilled?: ((value: R) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2>;
  [Symbol.iterator](): Iterator<Drainable<R>, R, any>;
}

/**
 * Parameter lifting: a harness that composes another declares the authoring
 * type (`target: LeafPart`), and the mapping rewrites harness-typed parameters
 * to `HarnessFor<T>`, so the argument a test passes is already right.
 * Idempotent — a mapped method returns `Drainable`, not a `Generator`, so it
 * falls through the mapping's last branch untouched.
 */
type LiftedHarness<T> = T extends HarnessLike ? HarnessFor<T> : T;
type LiftedArgs<A extends unknown[]> = { [I in keyof A]: LiftedHarness<A[I]> };

/**
 * The consumer-side view of a harness class: generator methods become
 * {@link Drainable}-returning, so a test awaits them; action methods, fields
 * and `host` pass through untouched.
 *
 * @example
 * ```ts
 * class Form extends HTMLHarness {
 *   constructor(
 *     environment: HarnessEnvironment<any>,
 *     private readonly save: HarnessFor<Button>,
 *   ) {
 *     super(environment);
 *   }
 *   *submit() {
 *     yield* this.save.click();
 *   }
 * }
 *
 * const form = environment.getHarness(Form.with(Button.with('Save')));
 * await form.submit();
 * ```
 *
 * @remarks Harness code must NOT use `async *method()` — the drain loop never
 * awaits a generator's promise, so the call resolves to `undefined` silently.
 * Nothing in the type system rejects it. See `drain.mdx`.
 */
export type HarnessFor<H> = {
  [K in keyof H]: H[K] extends (...args: infer A) => Generator<any, infer R, any>
    ? (...args: LiftedArgs<A>) => Drainable<R>
    : H[K];
};

/**
 * Duck-type test for a generator object: an object with `next`, `throw` and
 * `return` as functions. Structural rather than `instanceof`, because a
 * generator produced across a runner boundary need not share a prototype.
 */
export function isGenerator(value: unknown): value is Generator<any, any, any> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Generator).next === 'function' &&
    typeof (value as Generator).throw === 'function' &&
    typeof (value as Generator).return === 'function'
  );
}

/**
 * Wraps a harness generator call in a {@link Drainable}: the sequential
 * pull/await loop runs once, lazily, on the first await; the iterator lets an
 * enclosing generator delegate to it.
 *
 * @example
 * ```ts
 * const done = drainable(myHarness.submit());
 * // nothing has run yet — awaiting is what starts the drain
 * await done;
 * ```
 */
export function drainable<R>(gen: Generator<any, R, any>): Drainable<R> {
  let running: Promise<R> | null = null;
  const run = (): Promise<R> =>
    (running ??= (async () => {
      let step = gen.next();
      while (!step.done) {
        step = gen.next(await step.value);
      }
      return step.value as R;
    })());
  const self: Drainable<R> = {
    then(onfulfilled, onrejected) {
      return run().then(onfulfilled, onrejected);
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
 * Wraps a harness instance so generator-method calls drain at the boundary
 * while everything else passes through untouched.
 *
 * @example
 * ```ts
 * const view = wrapHarness(new Button(environment), myChainableDrain);
 * view.click(); // Drainable pumped by the runner's own queue
 * ```
 *
 * @param drain The backend seam. The default is the native-Promise loop
 * (Playwright); a queued runner supplies its own drainable.
 * @remarks The proxy is the `Reflect.get` receiver, so getters observe it.
 * Harmless today — they only read `environment`/`root` — but not by accident.
 * See `drain.mdx`.
 */
export function wrapHarness<T extends object>(
  harness: T,
  drain: <R>(gen: Generator<any, R, any>) => Drainable<R> = drainable,
): HarnessFor<T> {
  return new Proxy(harness as HarnessFor<T>, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== 'function') {
        return value;
      }
      return (...args: unknown[]) => {
        const result = Reflect.apply(value, target, args);
        return isGenerator(result) ? drain(result) : result;
      };
    },
  });
}