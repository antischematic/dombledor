// LEGACY structural seam — internal only (Cypress path until its migration).
// Playwright's FlowBuilder and the Cypress adapter's chainables both satisfy
// it structurally; the Cypress generator probe writes `yield* unwrap(unit)`.
// Superseded on the public surface by Action<T> (action.ts): bare
// `yield* action`, no unwrap wrapper.

export interface Unit<T> {
  then(
    onFulfilled?: (value: T) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ): unknown;
}

export function* unwrap<T>(unit: Unit<T>): Generator<Unit<T>, T, any> {
  return yield unit;
}