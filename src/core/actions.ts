import type { Queryable } from './locator.ts';

export interface TimeoutOptions {
  timeout?: number;
}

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

export interface FillOptions {
  force?: boolean;
  timeout?: number;
}

export interface DispatchEventOptions {
  timeout?: number;
}

export interface SelectOption {
  label?: string;
  value?: string;
  index?: number;
}

export type SelectOptionValues =
  | string
  | readonly string[]
  | readonly SelectOption[];

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Action/read contract (conformance dimension 1, LEDGER.md):
 *
 * - ACTIONS are STRICT: an action whose target query matches multiple
 *   elements must fail (never act on a subset). Playwright Locators satisfy
 *   this natively; adapters that scan for elements themselves (Cypress
 *   harness) enforce it at the single point where resolution meets action.
 * - READS resolve the FIRST match; `null` is reserved for an absent
 *   attribute on a resolved element.
 */
export interface Actions {
  blur(options?: TimeoutOptions): Promise<void>;
  boundingBox(): Promise<BoundingBox | null>;
  check(options?: TimeoutOptions): Promise<void>;
  clear(options?: TimeoutOptions): Promise<void>;
  click(options?: ClickOptions): Promise<void>;
  dispatchEvent(
    type: string,
    eventInit?: Record<string, unknown>,
    options?: DispatchEventOptions,
  ): Promise<void>;
  fill(value: string, options?: FillOptions): Promise<void>;
  focus(options?: TimeoutOptions): Promise<void>;
  getAttribute(
    name: string,
    options?: TimeoutOptions,
  ): Promise<string | null>;
  hover(options?: TimeoutOptions): Promise<void>;
  isVisible(): Promise<boolean>;
  selectOption(
    values: SelectOptionValues,
    options?: TimeoutOptions,
  ): Promise<string[]>;
  textContent(options?: TimeoutOptions): Promise<string | null>;
}

// The unified locator: query algebra plus actions, resolved together. This is
// the shape a Playwright Locator satisfies natively and what a
// testing-library-backed adapter composes from closures plus waitFor.
export type TestLocator<E> = Queryable<E> & Actions;