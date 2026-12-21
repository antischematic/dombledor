/**
 * The runner-agnostic unit a harness generator yields: awaitable at a call
 * boundary, and delegatable inside another generator via `yield*`.
 *
 * @example
 * ```ts
 * class Button extends HTMLHarness {
 *   *submit() {
 *     await this.click();
 *     return this.getAttribute('data-state');
 *   }
 * }
 *
 * class Form extends HTMLHarness {
 *   *submitAll() {
 *     yield* this.getHarness(Button.with('Save')).submit();
 *   }
 * }
 * ```
 *
 * @remarks The single-yield iterator is load-bearing: drop it and every
 * `yield*` in every harness body silently resolves to `undefined`. See
 * `action.mdx`.
 */
export interface Action<T> extends PromiseLike<T> {
  [Symbol.iterator](): Iterator<Action<any>, T, any>;
}

/**
 * The {@link Action} shape over a native Promise that is already running —
 * for operations a backend has nothing to record, where the promise *is* the
 * unit.
 *
 * @example
 * ```ts
 * // HarnessEnvironment.keyboardPress has no locator to bind a step to.
 * return promiseAction(page.keyboard.press('Enter'));
 * ```
 */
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