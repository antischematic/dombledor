import {
  expect as baseExpect,
  Expect,
  ExpectMatcherState,
  Locator,
  MatcherReturnType,
  Page,
} from '@playwright/test';
import type { TestLocator } from '@antischematic/dombledor';
import { Harness } from '@antischematic/dombledor';
import type { HarnessQuery } from '@antischematic/dombledor';
import { PlaywrightEnvironment } from './environment.ts';
import type { HarnessFor } from '@antischematic/dombledor';

// The custom expect wrapper: a subject-unwrapping proxy plus the `toHave`
// harness matcher. See expect.mdx.

const locatorMatchers = new Set([
  'toBeAttached',
  'toBeChecked',
  'toBeDisabled',
  'toBeEnabled',
  'toBeEditable',
  'toBeEmpty',
  'toBeFocused',
  'toBeHidden',
  'toBeInViewport',
  'toBeVisible',
  'toContainClass',
  'toContainText',
  'toHaveAccessibleDescription',
  'toHaveAccessibleErrorMessage',
  'toHaveAccessibleName',
  'toHaveAttribute',
  'toHaveCSS',
  'toHaveClass',
  'toHaveCount',
  'toHaveId',
  'toHaveJSProperty',
  'toHaveRole',
  'toHaveScreenshot',
  'toHaveText',
  'toHaveValue',
  'toHaveValues',
  'toMatchAriaSnapshot',
] as const);

type LocatorMatchers = typeof locatorMatchers extends Set<infer R> ? R : never;

// DO NOT NARROW: Playwright keeps a custom matcher only when its first parameter
// is a SUPERtype of the expect() actual, and HarnessFor<Harness> is
// structurally NOT assignable to Harness. See expect.mdx.
type ExpectSubject =
  | Locator
  // A page-rooted environment unwraps to its document scope, which is a Page.
  | Page
  | Harness
  | HarnessFor<Harness>
  | PlaywrightEnvironment
  // The Playwright backend's hosts ARE raw Locators, typed as the library
  // algebra; accepting the algebra keeps `expect(harness.host)` usable.
  | TestLocator<any>;

type BaseMatchers = Pick<
  ReturnType<typeof baseExpect<Locator>>,
  LocatorMatchers
>;
type ExtendedMatchers = {
  [key in keyof BaseMatchers]: (
    subject: ExpectSubject,
    ...rest: Parameters<BaseMatchers[key]>
  ) => Promise<MatcherReturnType>;
};

/**
 * Reduces a subject to the locator or page Playwright's matchers expect.
 *
 * @remarks Harness instances may be drain proxies (`getHarness` wraps them);
 * `instanceof` and the `host` getter pass through the proxy unchanged.
 */
function unwrapSubject(subject: unknown): unknown {
  if (subject instanceof Harness) {
    return subject.host as unknown as Locator;
  }
  if (subject instanceof PlaywrightEnvironment) {
    return subject.root;
  }
  return subject;
}

/**
 * The environment a subject's queries lower from: the subject itself when it is
 * one, otherwise a fresh environment rooted on it.
 *
 * @remarks A subject is either an element scope (a locator, or a component
 * environment narrowed to its host) or the document itself (a `Page`); the
 * constructor accepts both roots, so no caller has to discriminate.
 */
function environmentFor(subject: unknown): PlaywrightEnvironment {
  return subject instanceof PlaywrightEnvironment
    ? subject
    : new PlaywrightEnvironment(subject as Locator | Page);
}

/**
 * Wraps a Playwright `Expect` so its first argument is unwrapped before the
 * matchers see it, and every re-declared locator matcher accepts a harness
 * subject.
 *
 * @example
 * ```ts
 * const expect = withProxy(baseExpect.extend({ toHave }));
 * await expect(harness).toBeVisible();
 * await expect.soft(harness).toBeVisible();   // soft unwraps too
 * ```
 */
export function withProxy<T>(
  expectInstance: Expect<T>,
): Expect<T & ExtendedMatchers> {
  const applyHandler: ProxyHandler<any> = {
    apply(target, thisArg, args) {
      if (args.length > 0) {
        args[0] = unwrapSubject(args[0]);
      }
      return Reflect.apply(target, thisArg, args);
    },
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      // Ensures expect.soft(harness) also unwraps the subject
      if (prop === 'soft' && typeof value === 'function') {
        return new Proxy(value, applyHandler);
      }
      return value;
    },
  };

  return new Proxy(expectInstance, applyHandler);
}

/**
 * The matcher set {@link expect} exposes: Playwright's locator matchers,
 * re-declared to take an {@link ExpectSubject}, plus `toHave`.
 */
export interface HarnessMatchers extends ExtendedMatchers {
  /**
   * Asserts that a harness query resolves — to a visible element, or to none
   * when negated.
   *
   * @example
   * ```ts
   * await expect(dialog).toHave(Button.with('Confirm'));
   * await expect(dialog).not.toHave(Button.with('Cancel'), { timeout: 500 });
   * ```
   *
   * @remarks Several queries are awaited in parallel, and the timeout defaults
   * to the matcher state's own. See `expect.mdx`.
   */
  toHave(
    this: ExpectMatcherState,
    subject: ExpectSubject,
    query: HarnessQuery<any> | HarnessQuery<any>[],
    options?: { timeout?: number },
  ): Promise<MatcherReturnType>;
}

async function toHave(
  this: ExpectMatcherState,
  subject: ExpectSubject,
  query: HarnessQuery<any> | HarnessQuery<any>[],
  options?: { timeout?: number },
): Promise<MatcherReturnType> {
  const queries = Array.isArray(query) ? query : [query];
  const scope = 'host' in subject ? subject.host : subject;
  const environment = environmentFor(scope);
  const negated = this.isNot;
  await Promise.all(
    queries.map((entry) =>
      environment.getHarness(entry).host.waitFor({
        state: negated ? 'hidden' : 'visible',
        timeout: options?.timeout ?? this.timeout,
      }),
    ),
  );
  // Playwright fails a matcher when `pass === isNot`, so a satisfied `not`
  // must report the positive outcome as false rather than true.
  return {
    pass: !negated,
    message: () =>
      negated
        ? 'Expected no visible match for harness query'
        : 'Match found for harness query',
  };
}

/**
 * The package's `expect`: Playwright's locator matchers, widened to accept
 * harnesses and environments as subjects, plus the `toHave` harness matcher.
 *
 * @example
 * ```ts
 * import { expect } from '@antischematic/dombledor-playwright';
 *
 * const save = environment.getHarness(Button.with('Save'));
 * await expect(save).toBeVisible();
 * await expect(save.host).toHaveText('Save');
 * await expect(dialog).toHave(Button.with('Confirm'));
 * ```
 */
export const expect: Expect<HarnessMatchers> = withProxy(
  baseExpect.extend({
    toHave,
  }),
);