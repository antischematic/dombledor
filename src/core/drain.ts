// The consumer side of generator-authored harnesses. A harness class declares
// `*method()` generators; the environment's getHarness hands back a proxy in
// which every generator method returns a Drainable — awaiting it runs the
// sequential drain loop and resolves with the generator's return value. The
// drainable is ALSO iterable (one-shot, yielding itself), so
// `yield* harness.method()` inside another generator composes: the outer
// runner awaits the yielded drainable, which drains the inner generator to
// completion.
//
// `HarnessFor<H>` is the contract at BOTH boundaries — a harness author's
// parameters and a test author's `getHarness` result are the same type. The
// bare class is not usable as one: `Harness` has protected members, so no mapped
// view is assignable to it. What the mapping changes is the generator methods,
// which read as `Drainable` — awaitable in a test, `yield*`-composable in a
// harness body, because a drainable is both thenable and iterable. Everything
// else, including a method that returns a nested harness, passes through.
//
// A harness author declares a composed parameter as the bare authoring type
// (`target: LeafPart`); parameter lifting rewrites it to `HarnessFor<LeafPart>`
// so the argument a test passes is already right. Writing `HarnessFor<TextBox>`
// explicitly works too — the mapping is idempotent.
//
// HARNESS CODE MUST NOT USE ASYNC GENERATORS. A harness method is driven by
// `next()`, and an `async *m()`'s `next()` returns a Promise the drain loop
// never awaits, so the call resolves to `undefined` silently (and on Cypress
// the runner reports `command_returned_promise_and_commands`). Never needed:
// yield the work and let the drain await it. This is a convention — nothing in
// the type system rejects an `async *m()`.

import type { HarnessLike } from './predicate.ts';

export interface Drainable<R> {
  then<TResult1 = R, TResult2 = never>(
    onfulfilled?: ((value: R) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2>;
  [Symbol.iterator](): Iterator<Drainable<R>, R, any>;
}

// Parameter lifting: a harness that composes another declares the authoring
// type (`target: LeafPart`), and the mapping rewrites harness-typed parameters
// to `HarnessFor<T>`, so the argument a test passes is already right.
// Idempotent — a mapped method returns `Drainable`, not a `Generator`, so it
// falls through the mapping's last branch untouched.
type LiftedHarness<T> = T extends HarnessLike ? HarnessFor<T> : T;
type LiftedArgs<A extends unknown[]> = { [I in keyof A]: LiftedHarness<A[I]> };

// The consumer-side view: generator methods become Drainable-returning, so a
// test awaits them; action methods, fields and `host` pass through. Async
// generators are NOT diagnosed — falling to the last branch leaves them
// callable, which is the documented convention against using them.
export type HarnessFor<H> = {
  [K in keyof H]: H[K] extends (...args: infer A) => Generator<any, infer R, any>
    ? (...args: LiftedArgs<A>) => Drainable<R>
    : H[K];
};

export function isGenerator(value: unknown): value is Generator<any, any, any> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Generator).next === 'function' &&
    typeof (value as Generator).throw === 'function' &&
    typeof (value as Generator).return === 'function'
  );
}

// Wrap a harness generator call in a Drainable: the drain loop (the same
// sequential pull/await the Playwright probes pinned) runs once, lazily, on
// the first await; the iterator lets an enclosing generator delegate to it.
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

// Wrap a harness instance so generator-method calls drain at the boundary
// while everything else passes through untouched. The receiver is the proxy,
// so getters (e.g. `host`) observe the proxy — harmless, they only read
// `environment`/`root`. `drain` is the backend seam: the default is
// the native-Promise loop (Playwright); Cypress supplies a chainable pump.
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