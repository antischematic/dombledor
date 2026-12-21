// Conformance, Cypress side: the harness path and the hand-rolled native cy
// baseline run the same matrix.ts cases.
//
// USAGE CONTRACT (queue-native, LEDGER session 21). A spec body never awaits:
// every op is normalized into ONE Cypress chainable (env.chain) and linked
// into the queue, and the expectation is asserted inside the same `.then`
// that receives the op's value. Two runner facts shape every test below:
//
//   - A failing command stops the queue — every later command is skipped. So a
//     negative outcome is asserted from a `cy.on('fail')` listener, the only
//     place a failure is observable, and a listener that throws fails the
//     test, which is how an unaccounted failure stays loud.
//   - Commands enqueued from inside a `.then` callback DO run, and their
//     assertion failures DO fail the test. A post-drain read therefore belongs
//     inside that callback, never after the queue.
//
// An 'ok' expectation registers NO fail listener, so an op that fails fails the
// test with its own message. 'discovery' expectations are gone — every
// dimension has been arbitrated — and `live()` makes an un-arbitrated case
// throw instead of skipping.

import {
  ABSENCE_CASES,
  ABSENCE_SELECTOR,
  ACCN_CASES,
  ATTR_CASES,
  CONFORMANCE_CASES,
  LABEL_CASES,
  ROLE_CASES,
  SET_CASES,
  TEXT_CASES,
  VISIBILITY_CASES,
  errorMessage,
  roleOptions,
} from './matrix.ts';
import type {
  ConformanceAction,
  SetExpr,
  TextQuery,
  VisibilityOutcome,
} from './matrix.ts';
import { HTMLHarness } from '@antischematic/dombledor';
import type {
  CypressChainable,
  CypressLocator,
} from '@antischematic/dombledor-cypress';
import {
  CypressEnvironment,
  getHarness,
} from '@antischematic/dombledor-cypress';
import { CYPRESS_QUEUE } from '@antischematic/dombledor-cypress/internal';

function useEnv(): CypressEnvironment {
  return CypressEnvironment.fromGlobalCy(cy);
}

/**
 * matrix.ts still carries 'discovery' in its expectation unions, but no case
 * uses it. Narrowing here keeps the dimension bodies to the two live outcomes
 * and makes an un-arbitrated case loud instead of silently skipping its
 * assertion.
 */
function live<T extends { outcome: string }>(
  expectation: T,
  id: string,
): Exclude<T, { outcome: 'discovery' }> {
  if (expectation.outcome === 'discovery') {
    throw new Error(`discovery expectation not arbitrated: ${id}`);
  }
  return expectation as Exclude<T, { outcome: 'discovery' }>;
}

/**
 * A negative outcome, queue-native: the fail listener is the only place a
 * command failure is observable — every later command in the queue is skipped
 * — and the listener's own assertion decides the test's outcome. Returns the
 * chainable to link into the queue; its trailing `then` catches the opposite
 * regression (the op SUCCEEDING when a failure was expected).
 */
function expectFailure(
  chainable: CypressChainable,
  fragment?: RegExp,
): CypressChainable {
  let failure: unknown = null;
  cy.on('fail', (error) => {
    failure = error;
    if (fragment) {
      expect(errorMessage(error)).to.match(fragment);
    }
  });
  return chainable.then(() => {
    expect(failure, 'expected the op to fail').to.not.equal(null);
  });
}

const dispatch = (
  chainable: CypressChainable,
  action: ConformanceAction,
): CypressChainable =>
  action === 'check'
    ? chainable.check()
    : action === 'clear'
      ? chainable.clear()
      : chainable.click();

// ---------------------------------------------------------------------------
// Dimension 1 (action actionability): the harness action path and the
// hand-rolled native cy.get() baseline. Both assert the same post-condition —
// window.clicks includes the case's mark — from inside the `.then` that
// follows the op.
// ---------------------------------------------------------------------------

for (const testCase of CONFORMANCE_CASES) {
  describe(`conformance: ${testCase.id}`, () => {
    beforeEach(() => {
      // Failing cases burn their whole retry budget; 2500ms keeps the suite
      // quick while staying above the fixture's trap latencies.
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
    });

    const paths = [
      ['cyHarness', 'harness action click'] as const,
      ['cyNative', 'native cy.get click'] as const,
    ];

    for (const [path, label] of paths) {
      const raw = testCase.expect[path];
      if (!raw) {
        continue;
      }
      const expectation = live(raw, testCase.id);
      const action: ConformanceAction = testCase.action ?? 'click';

      it(label, () => {
        const env = useEnv();
        // The harness path drives the raw `action` seam: the unit is built
        // with the named method already applied, so the chainable it links
        // performs the action exactly once.
        const chainable =
          path === 'cyNative'
            ? dispatch(cy.get(testCase.selector), action)
            : env[CYPRESS_QUEUE](
                env.action<unknown>(
                  action,
                  env.documentRoot().locator(testCase.selector),
                  [],
                ),
              );

        if (expectation.outcome === 'fail') {
          return expectFailure(chainable, expectation.fragment);
        }
        return chainable.then(() => {
          cy.window().its('clicks').should('include', testCase.mark);
        });
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dimension 2 (visibility): the observed result is a boolean, not an action
// outcome. The harness read is immediate — it resolves false on absence
// instead of failing — so only the native `should('be.visible')` baseline can
// fail, and that maps to expectFailure with no fragment.
// ---------------------------------------------------------------------------

for (const testCase of VISIBILITY_CASES) {
  describe(`conformance visibility: ${testCase.id}`, () => {
    beforeEach(() => {
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
    });

    const paths = [
      ['cyHarness', 'harness isVisible'] as const,
      ['cyNative', 'native be.visible'] as const,
    ];

    for (const [path, label] of paths) {
      const expectation: VisibilityOutcome | undefined = testCase.expect[path];
      if (!expectation) {
        continue;
      }
      it(label, () => {
        if (expectation === 'discovery') {
          throw new Error(
            `discovery expectation not arbitrated: ${testCase.id}`,
          );
        }
        if (path === 'cyNative') {
          if (testCase.revealDuringRetry) {
            // A plain timer (never a cy command) revealed inside a
            // then-callback: the retrying should() observes the trap appear
            // mid-retry. Both are enqueued before the queue drains.
            cy.window().then((w) => {
              setTimeout(() => {
                (w as { reveal?: () => void }).reveal?.();
              }, 400);
            });
          }
          const visible = cy.get(testCase.selector).should('be.visible');
          return expectation === 'visible'
            ? visible
            : expectFailure(visible);
        }
        const env = useEnv();
        return env[CYPRESS_QUEUE](
          env.action<boolean>(
            'isVisible',
            env.documentRoot().locator(testCase.selector),
            [],
          ),
        ).then((value) => {
            expect(Boolean(value), `visible=${String(value)}`).to.equal(
              expectation === 'visible',
            );
          });
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dimension 3 (text match): the observed result is the textContent of the
// FIRST matched element. The cy baseline has no exact flag: lower it to a
// ^...$ regex.
// ---------------------------------------------------------------------------

function nativeTextQuery(query: TextQuery): string | RegExp {
  if (query.text instanceof RegExp) {
    return query.text;
  }
  if (query.exact) {
    return new RegExp(`^${query.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  }
  return query.text;
}

for (const testCase of TEXT_CASES) {
  describe(`conformance text: ${testCase.id}`, () => {
    beforeEach(() => {
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
    });

    const paths = [
      ['cyHarness', 'harness getByText read'] as const,
      ['cyNative', 'native cy.contains read'] as const,
    ];

    for (const [path, label] of paths) {
      const raw = testCase.expect[path];
      if (!raw) {
        continue;
      }
      const expectation = live(raw, testCase.id);

      it(label, () => {
        const env = useEnv();
        // The native branch's Chainable<string> and the harness branch's
        // CypressChainable have no common `.then` signature when left as a
        // union, so both are widened to the seam's own type.
        const chainable: CypressChainable =
          path === 'cyNative'
            ? testCase.query.scope
              ? cy.get(testCase.query.scope).contains(
                  nativeTextQuery(testCase.query),
                )
              : cy.contains(nativeTextQuery(testCase.query))
            : env[CYPRESS_QUEUE](
                env.action<string | null>(
                  'textContent',
                  (testCase.query.scope
                    ? env.documentRoot().locator(testCase.query.scope)
                    : env.documentRoot()).getByText(
                    testCase.query.text,
                    testCase.query.exact != null
                      ? { exact: testCase.query.exact }
                      : undefined,
                  ),
                  [],
                ),
              );

        if (expectation.outcome === 'fail') {
          return expectFailure(chainable, expectation.fragment);
        }
        const assertText = (text: string | null): void => {
          if (expectation.text != null) {
            expect(text ?? '', `text=${JSON.stringify(text)}`).to.match(
              expectation.text,
            );
          }
        };
        return chainable.then((subject) => {
          if (path === 'cyNative') {
            const elements = Array.from(
              subject as unknown as ArrayLike<Element>,
            );
            assertText(elements[0]?.textContent ?? null);
            return;
          }
          // Both branches widen to the seam's CypressChainable, so the subject
          // comes back untyped.
          assertText(subject as string | null);
        });
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dimension 4 (accessible name): a getByRole(role, {name}) query resolves
// to the data-mark of its first match, or fails. cyNative is absent by
// design — the matrix keeps a three-path shape (the ledger method note
// keeps @testing-library/cypress out of scope); the harness name engine is
// diffed against Cypress 16.6's native getByRole in oracle.cy.ts instead.
// ---------------------------------------------------------------------------

for (const testCase of ACCN_CASES) {
  it(`conformance accn: ${testCase.id} — harness getByRole name read`, () => {
    const raw = testCase.expect.cyHarness;
    if (!raw) {
      return;
    }
    const expectation = live(raw, testCase.id);
    Cypress.config('defaultCommandTimeout', 2500);
    cy.visit('/conformance.html');
    const env = useEnv();
    const options =
      testCase.query.exact != null
        ? { name: testCase.query.name, exact: testCase.query.exact }
        : { name: testCase.query.name };
    const chainable = env[CYPRESS_QUEUE](
      env.action<string | null>(
        'getAttribute',
        env.documentRoot().getByRole(testCase.query.role, options),
        ['data-mark'],
      ),
    );

    if (expectation.outcome === 'fail') {
      return expectFailure(chainable, expectation.fragment);
    }
    return chainable.then((mark) => {
      expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
    });
  });
}

// ---------------------------------------------------------------------------
// Dimension 5 (label association): getByLabel(label) resolves to the
// data-mark of its first match, or fails. cyNative is absent by design —
// raw cy has no label-association engine (dimension-4 precedent).
// ---------------------------------------------------------------------------

for (const testCase of LABEL_CASES) {
  it(`conformance label: ${testCase.id} — harness getByLabel read`, () => {
    const raw = testCase.expect.cyHarness;
    if (!raw) {
      return;
    }
    const expectation = live(raw, testCase.id);
    Cypress.config('defaultCommandTimeout', 2500);
    cy.visit('/conformance.html');
    const env = useEnv();
    const options =
      testCase.query.exact != null
        ? { exact: testCase.query.exact }
        : undefined;
    const chainable = env[CYPRESS_QUEUE](
      env.action<string | null>(
        'getAttribute',
        env.documentRoot().getByLabel(testCase.query.label, options),
        ['data-mark'],
      ),
    );

    if (expectation.outcome === 'fail') {
      return expectFailure(chainable, expectation.fragment);
    }
    return chainable.then((mark) => {
      expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
    });
  });
}

// ---------------------------------------------------------------------------
// Dimension 6 (role + state): getByRole(role, options) resolves to the
// data-mark of its first match, or fails. cyNative is absent by design —
// the matrix keeps a three-path shape — though Cypress 16.6 does have a
// native getByRole now; oracle.cy.ts diffs the harness engine against it.
// Options come from roleOptions() so name/state/level filters ride the same
// query surface the PW loop exercises.
// ---------------------------------------------------------------------------

for (const testCase of ROLE_CASES) {
  it(`conformance role: ${testCase.id} — harness getByRole state read`, () => {
    const raw = testCase.expect.cyHarness;
    if (!raw) {
      return;
    }
    const expectation = live(raw, testCase.id);
    Cypress.config('defaultCommandTimeout', 2500);
    cy.visit('/conformance.html');
    const env = useEnv();
    const chainable = env[CYPRESS_QUEUE](
      env.action<string | null>(
        'getAttribute',
        env
          .documentRoot()
          .getByRole(testCase.query.role, roleOptions(testCase.query)),
        ['data-mark'],
      ),
    );

    if (expectation.outcome === 'fail') {
      return expectFailure(chainable, expectation.fragment);
    }
    return chainable.then((mark) => {
      expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
    });
  });
}

// ---------------------------------------------------------------------------
// Dimension 7 (set algebra): a bounded nth(i) loop reads data-mark at each
// index until the first failure (end-of-set). cyNative is absent by design —
// raw cy has no set engine (dimensions 4–6 precedent). The 600ms command
// timeout only bounds the deliberate end-of-set probe.
//
// SEQUENTIAL, not parallel: the probe limit used to fan out into 12 concurrent
// chains gathered with Promise.all, because a SECOND sequential bridge stopped
// the runner. Queue-native there is no bridge to stop — each read is enqueued
// in index order and a failure at index k simply ends the queue, which is
// exactly the "loop until the first failure" the dimension describes. Marks
// are therefore in index order.
// ---------------------------------------------------------------------------

const SET_TIMEOUT = 600;
const SET_PROBE_LIMIT = 12;

function resolveSetExpr(root: CypressLocator, expr: SetExpr): CypressLocator {
  if ('base' in expr) {
    if (expr.base === 'selector') {
      return root.locator(expr.selector);
    }
    if (expr.base === 'role') {
      return root.getByRole(expr.role, expr.options ?? {});
    }
    if (expr.base === 'text') {
      return root.getByText(
        expr.text,
        expr.exact != null ? { exact: expr.exact } : {},
      );
    }
    return root.getByTestId(expr.testId);
  }
  if ('and' in expr) {
    return resolveSetExpr(root, expr.and[0]).and(resolveSetExpr(root, expr.and[1]));
  }
  if ('or' in expr) {
    return resolveSetExpr(root, expr.or[0]).or(resolveSetExpr(root, expr.or[1]));
  }
  if ('first' in expr) {
    return resolveSetExpr(root, expr.first).first();
  }
  if ('last' in expr) {
    return resolveSetExpr(root, expr.last).last();
  }
  if ('nth' in expr) {
    return resolveSetExpr(root, expr.nth.inner).nth(expr.nth.index);
  }
  throw new Error(`unreachable set expr: ${JSON.stringify(expr)}`);
}

for (const testCase of SET_CASES) {
  it(`conformance set: ${testCase.id} — harness set read`, () => {
    const raw = testCase.expect.cyHarness;
    if (!raw) {
      return;
    }
    const expectation = live(raw, testCase.id);
    Cypress.config('defaultCommandTimeout', SET_TIMEOUT);
    cy.visit('/conformance.html');
    const env = useEnv();
    const base = resolveSetExpr(env.documentRoot(), testCase.expr);
    const marks: string[] = [];
    let terminal = false;

    const verdict = (firstError: string | null): void => {
      if (expectation.outcome === 'ok') {
        expect(marks, `error=${firstError ?? 'none'}`).to.deep.equal(
          expectation.marks,
        );
        return;
      }
      expect(firstError, `marks=${JSON.stringify(marks)}`).not.to.equal(null);
      expect(firstError ?? '').to.match(expectation.fragment);
    };

    cy.on('fail', (error) => {
      // A failure the verdict does not account for is re-raised: a listener
      // that throws fails the test.
      if (terminal) {
        throw error;
      }
      terminal = true;
      verdict(errorMessage(error));
    });

    for (let index = 0; index < SET_PROBE_LIMIT; index++) {
      env[CYPRESS_QUEUE](
        env.action<string | null>('getAttribute', base.nth(index), [
          'data-mark',
        ]),
      ).then((mark) => {
        marks.push((mark as string | null) ?? 'null');
      });
    }
    // Reached only when every probe resolved; a failed probe stops the queue
    // and the verdict runs from the fail listener instead.
    cy.then(() => {
      terminal = true;
      verdict(null);
    });
  });
}

// ---------------------------------------------------------------------------
// Dimension 8 (testId + attribute selectors): getByTestId(id) or
// locator(selector) resolves to the data-mark of its first match, or fails.
// cyNative (cy.get) baselines the selector queries only — raw cy has no
// getByTestId (dimensions 4–6 precedent).
// ---------------------------------------------------------------------------

for (const testCase of ATTR_CASES) {
  for (const [path, label] of [
    ['cyHarness', 'harness testId/selector read'],
    ['cyNative', 'native cy.get read'],
  ] as const) {
    const raw = testCase.expect[path];
    if (!raw) {
      continue;
    }
    const expectation = live(raw, testCase.id);
    it(`conformance attr: ${testCase.id} — ${label}`, () => {
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
      const env = useEnv();
      const chainable =
        path === 'cyNative'
          ? cy.get(testCase.query.selector as string)
          : env[CYPRESS_QUEUE](
              env.action<string | null>(
                'getAttribute',
                testCase.query.testId != null
                  ? env.documentRoot().getByTestId(testCase.query.testId)
                  : env
                      .documentRoot()
                      .locator(testCase.query.selector as string),
                ['data-mark'],
              ),
            );

      if (expectation.outcome === 'fail') {
        return expectFailure(chainable, expectation.fragment);
      }
      return chainable.then((subject) => {
        const mark =
          path === 'cyNative'
            ? (Array.from(subject as unknown as ArrayLike<Element>)[0]
                ?.getAttribute('data-mark') ?? null)
            : subject;
        expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(
          expectation.mark,
        );
      });
    });
  }
}

// ---------------------------------------------------------------------------
// Dimension 9 (absence tolerance): CYPRESS-ONLY, so this is the one dimension
// with no Playwright mirror. On an absent host the harness's forwarded
// assertion has to land on the same side of the line as the native
// `cy.get(absent)` baseline — and the line is ENUMERATED, which the control
// case pins. See matrix.ts for the full reasoning.
// ---------------------------------------------------------------------------

/** The host every case in this dimension is absent. */
class AbsentPart extends HTMLHarness {
  static hostSelector = ABSENCE_SELECTOR;
}

for (const testCase of ABSENCE_CASES) {
  describe(`conformance absence: ${testCase.id}`, () => {
    beforeEach(() => {
      // The control case burns its whole retry budget; 2500ms keeps the suite
      // quick, exactly as the other dimensions do.
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
    });

    for (const [path, label] of [
      ['cyHarness', 'harness forwarded assertion'],
      ['cyNative', 'native cy.get assertion'],
    ] as const) {
      const expectation = testCase.expect[path];
      if (!expectation) {
        continue;
      }
      it(label, () => {
        // The standalone entry point rather than `useEnv()`: core's loader
        // types `getHarness` as `HarnessFor<T>`, which carries the harness's
        // own methods but NOT the forwarded Cypress command surface this
        // dimension asserts on.
        const chainable: CypressChainable =
          path === 'cyNative'
            ? cy.get(ABSENCE_SELECTOR).should(...testCase.args)
            : getHarness(AbsentPart).should(...testCase.args);

        if (expectation.outcome === 'fail') {
          return expectFailure(chainable, expectation.fragment);
        }
        // 'ok' needs no post-condition: on an absent host the assertion
        // PASSING is the whole observation.
        return chainable;
      });
    }
  });
}