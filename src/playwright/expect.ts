import {
  expect as baseExpect,
  Expect,
  ExpectMatcherState,
  Locator,
  MatcherReturnType,
  Page,
} from '@playwright/test';
import type { TestLocator } from '../core/actions.ts';
import { Harness } from '../core/harness.ts';
import type { HarnessQuery } from '../core/predicate.ts';
import { PlaywrightEnvironment } from './environment.ts';
import { HarnessFor } from '../core/drain.ts';

// The custom expect wrapper, ported from the pre-promotion @libs/test (whose
// subject-unwrapping the LEDGER had called obsolete — it is preserved here as
// the stable lib's public API, rewritten for the new surface: a harness host
// IS a raw Locator, and an environment is rooted on the document, so the
// subject a page-rooted environment unwraps to is its document scope).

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

// Playwright's ToUserMatcherObject filter keeps a custom matcher only when its
// first parameter is a SUPERtype of the expect() actual. A getHarness() result
// is `HarnessFor<H>` — a mapped type structurally NOT assignable to the Harness
// class (protected members do not survive the mapping) — so the union must
// carry it too, or the re-declared matchers silently vanish for harness
// subjects.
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

// Harness instances may be drain proxies (getHarness wraps them) — instanceof
// and the `host` getter pass through the proxy unchanged.
function unwrapSubject(subject: unknown): unknown {
  if (subject instanceof Harness) {
    return subject.host as unknown as Locator;
  }
  if (subject instanceof PlaywrightEnvironment) {
    return subject.root;
  }
  return subject;
}

// A subject is either an element scope (a locator, or a component environment
// narrowed to its host) or the document itself (a Page). The constructor
// accepts both roots, so no caller has to discriminate.
function environmentFor(subject: unknown): PlaywrightEnvironment {
  return subject instanceof PlaywrightEnvironment
    ? subject
    : new PlaywrightEnvironment(subject as Locator | Page);
}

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

export interface HarnessMatchers extends ExtendedMatchers {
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
  await Promise.all(
    queries.map((entry) =>
      environment.getHarness(entry).host.waitFor({
        state: this.isNot ? 'hidden' : 'visible',
        timeout: options?.timeout ?? this.timeout,
      }),
    ),
  );
  return {
    pass: true,
    message: () => 'Match found for harness query',
  };
}

export const expect: Expect<HarnessMatchers> = withProxy(
  baseExpect.extend({
    toHave,
  }),
);