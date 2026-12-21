import type { Queryable } from './locator.ts';

/**
 * Per-call override for how long an action waits for its target. Omitted means
 * the backend's default.
 */
export interface TimeoutOptions {
  timeout?: number;
}

/**
 * Options for {@link Actions.click}.
 *
 * @example
 * ```ts
 * await button.click({ button: 'right', modifiers: ['Shift'] });
 * ```
 */
export interface ClickOptions {
  button?: 'left' | 'right' | 'middle';
  clickCount?: number;
  delay?: number;
  force?: boolean;
  modifiers?: Array<'Alt' | 'Control' | 'ControlOrMeta' | 'Meta' | 'Shift'>;
  position?: { x: number; y: number };
  steps?: number;
  timeout?: number;
  trial?: boolean;
}

/** Options for {@link Actions.fill}. */
export interface FillOptions {
  force?: boolean;
  timeout?: number;
}

/** Options for {@link Actions.dispatchEvent}. */
export interface DispatchEventOptions {
  timeout?: number;
}

/**
 * One way of naming a `<option>`: by its visible label, its `value`, or its
 * position among the select's options.
 */
export interface SelectOption {
  label?: string;
  value?: string;
  index?: number;
}

/**
 * What {@link Actions.selectOption} accepts: one option, several, or a mix of
 * the {@link SelectOption} forms.
 *
 * @example
 * ```ts
 * await country.selectOption('de');
 * await tags.selectOption(['eu', 'at']);
 * await menu.selectOption([{ label: 'Save', index: 0 }]);
 * ```
 */
export type SelectOptionValues =
  | string
  | readonly string[]
  | readonly SelectOption[];

/** The box a resolved element occupies, in page coordinates. */
export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The action half of the locator contract: everything here returns a Promise
 * and resolves exactly one element, or fails.
 *
 * @remarks STRICT — a query matching multiple elements must fail, never act on
 * a subset. See `actions.mdx` for why reads differ.
 */
export interface Actions {
  /** Moves focus off the element. */
  blur(options?: TimeoutOptions): Promise<void>;
  /** The element's box, or `null` when it is not rendered. */
  boundingBox(): Promise<BoundingBox | null>;
  /** Checks a checkbox or radio, leaving an already-checked one alone. */
  check(options?: TimeoutOptions): Promise<void>;
  /** Empties an input or textarea's value. */
  clear(options?: TimeoutOptions): Promise<void>;
  /** Presses the element once. */
  click(options?: ClickOptions): Promise<void>;
  /**
   * Dispatches a synthetic event of `type` on the element, bypassing whatever
   * the runner's own actionability checks would do.
   */
  dispatchEvent(
    type: string,
    eventInit?: Record<string, unknown>,
    options?: DispatchEventOptions,
  ): Promise<void>;
  /** Replaces the element's value, focusing it first. */
  fill(value: string, options?: FillOptions): Promise<void>;
  /** Moves focus onto the element. */
  focus(options?: TimeoutOptions): Promise<void>;
  /**
   * The element's attribute value, or `null` when the attribute is absent.
   * `null` never means "no element" — an unresolved read fails.
   */
  getAttribute(
    name: string,
    options?: TimeoutOptions,
  ): Promise<string | null>;
  /** Moves the pointer over the element without pressing. */
  hover(options?: TimeoutOptions): Promise<void>;
  /** Whether the element is in the layout and not hidden. */
  isVisible(): Promise<boolean>;
  /**
   * Selects one or more options on a `<select>`, resolving with the `value` of
   * each option actually selected.
   */
  selectOption(
    values: SelectOptionValues,
    options?: TimeoutOptions,
  ): Promise<string[]>;
  /** The element's text content with markup stripped, or `null` if absent. */
  textContent(options?: TimeoutOptions): Promise<string | null>;
}

/**
 * The unified locator: the query algebra plus the action contract, resolved
 * together. A Playwright `Locator` satisfies this natively; a
 * testing-library-backed adapter composes it from closures plus `waitFor`.
 *
 * @example
 * ```ts
 * // A harness host is a TestLocator, so queries and actions chain freely.
 * getHarness(Button.with('Save')).host.getByRole('img').click();
 * ```
 */
export type TestLocator<E> = Queryable<E> & Actions;