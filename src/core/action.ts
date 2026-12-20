// Action<T> is the runner-agnostic unit a harness generator yields: it is
// both awaitable (then) and delegatable (a one-shot Symbol.iterator that
// yields the unit itself once and completes with the value the runner
// resumed with — the awaited unit's result). So `yield* unit` infers T at
// every call site with no annotations and no unwrap wrapper, and
// `await unit` executes it.
//
// FlowBuilder (internal) implements Action on Playwright. The Cypress
// chainable-based unit arrives with the Cypress migration; until then
// generators there keep the structural Unit seam from unit.ts.
export interface Action<T> extends PromiseLike<T> {
  [Symbol.iterator](): Iterator<Action<any>, T, any>;
}

// The Action shape over an already-running native Promise — for operations
// that are not locator steps (see HarnessEnvironment.keyboardPress), where a
// backend has nothing to record and the promise is the unit itself.
export function promiseAction<T>(promise: Promise<T>): Action<T> {
  const action: Action<T> = {
    then: (onfulfilled, onrejected) => promise.then(onfulfilled, onrejected),
    [Symbol.iterator]: () => {
      let delivered = false;
      return {
        next: (value?: unknown) => {
          if (!delivered) {
            delivered = true;
            return { done: false, value: action };
          }
          return { done: true, value: value as T };
        },
      };
    },
  };
  return action;
}