// Conformance dimension 1 (action actionability), Cypress side: the harness
// flow path and the hand-rolled native cy.get().click() baseline run the
// same matrix.ts cases. Expectations are provisional until the discovery
// run; 'discovery' cases log the actual outcome instead of asserting and
// feed the arbitration in LEDGER.md.

import {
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
import type {
  CypressChainable,
  CypressLocator,
  CypressRuntime,
} from '../cypress/environment.ts';
import { CypressEnvironment } from '../cypress/environment.ts';

function useEnv(): CypressEnvironment {
  const runtime: CypressRuntime = {
    root: () => cy.root(),
    wrap: (subject) => cy.wrap(subject),
    onFail: (listener) => {
      cy.on('fail', listener);
    },
    press: (key) => cy.press(key),
  };
  return CypressEnvironment.fromCy(runtime);
}

async function captureFailure(action: () => unknown): Promise<unknown> {
  try {
    await action();
    return null;
  } catch (error) {
    return error;
  }
}

function currentClicks(): Promise<unknown> {
  return new Promise((resolve) => {
    cy.window().then((w) => resolve((w as { clicks?: unknown }).clicks));
  });
}

for (const testCase of CONFORMANCE_CASES) {
  describe(`conformance: ${testCase.id}`, () => {
    beforeEach(() => {
      // Failing cases burn their whole retry budget; 2500ms keeps the suite
      // quick while staying above the fixture's trap latencies.
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
    });

    const paths = [
      ['cyHarness', 'harness flow click'] as const,
      ['cyNative', 'native cy.get click'] as const,
    ];

    for (const [path, label] of paths) {
      const expectation = testCase.expect[path];
      if (!expectation) {
        continue;
      }
      const action: ConformanceAction = testCase.action ?? 'click';
      const dispatch = (chainable: CypressChainable): CypressChainable =>
        action === 'check'
          ? chainable.check()
          : action === 'clear'
            ? chainable.clear()
            : chainable.click();

      it(label, async () => {
        let nativeClicks: unknown = null;
        const error = await captureFailure(() => {
          if (path === 'cyNative') {
            // Two runner hazards shape this bridge (probe-verified,
            // probe-native-fail.cy.ts + probe-lenient.cy.ts):
            // 1. A failing RAW command must not be awaited — the runner
            //    masks it as an opaque "test was stopped"; the fail
            //    listener carries the real message.
            // 2. After AWAITING a lenient-action chainable, enqueuing a
            //    follow-up command can stop the test — so clicks are
            //    captured inside the chain and EVERYTHING is enqueued
            //    synchronously, before the body awaits the bridge.
            return new Promise((resolve, reject) => {
              cy.on('fail', (failError) => reject(failError));
              dispatch(cy.get(testCase.selector))
                .then(() => cy.window())
                .then((w) => {
                  nativeClicks = (w as { clicks?: unknown }).clicks;
                  resolve(null);
                });
            });
          }
          const env = useEnv();
          const flow = env
            .createFlow(env.documentRoot().locator(testCase.selector));
          return action === 'check'
            ? flow.check()
            : action === 'clear'
              ? flow.clear()
              : flow.click();
        });

        if (expectation.outcome === 'discovery') {
          const clicks = nativeClicks ?? (await currentClicks());
          // eslint-disable-next-line no-console
          console.log(
            `DISCOVERY ${testCase.id}/${path}: ` +
              `error=${error ? errorMessage(error) : 'none'} clicks=${JSON.stringify(clicks)}`,
          );
          return;
        }

        if (expectation.outcome === 'ok') {
          expect(error).to.equal(
            null,
            `unexpected failure: ${error ? errorMessage(error) : ''}`,
          );
          if (path === 'cyNative') {
            expect(Array.isArray(nativeClicks)).to.equal(true);
            expect(nativeClicks as string[]).to.include(testCase.mark);
          } else {
            cy.window().its('clicks').should('include', testCase.mark);
          }
          return;
        }

        expect(error).not.to.equal(null);
        expect(errorMessage(error)).to.match(expectation.fragment);
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dimension 2 (visibility): the observed result is a boolean, not an action
// outcome. Same runner-hazard discipline as dimension 1 — the native bridge
// enqueues EVERYTHING synchronously before the body awaits it, and the real
// failure message arrives via the cy.on('fail') listener.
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
      it(label, async () => {
        let error: unknown = null;
        let visible: boolean;
        if (path === 'cyNative') {
          error = await captureFailure(() =>
            new Promise((resolve, reject) => {
              cy.on('fail', (failError) => reject(failError));
              if (testCase.revealDuringRetry) {
                // A plain timer (never a cy command) revealed inside a
                // then-callback: the retrying should() below observes the
                // trap appear mid-retry. Nothing is enqueued after the body
                // awaits the bridge.
                cy.window().then((w) => {
                  setTimeout(() => {
                    (w as { reveal?: () => void }).reveal?.();
                  }, 400);
                });
              }
              cy.get(testCase.selector)
                .should('be.visible')
                .then(() => resolve(true));
            }),
          );
          visible = error == null;
        } else {
          const env = useEnv();
          const flow = env
            .createFlow(env.documentRoot().locator(testCase.selector));
          try {
            // FlowBuilder.isVisible does not refine its value type, hence the
            // Boolean() coercion.
            visible = Boolean(await flow.isVisible());
          } catch (flowError) {
            error = flowError;
            visible = false;
          }
        }

        if (expectation === 'discovery') {
          // eslint-disable-next-line no-console
          console.log(
            `DISCOVERY vis:${testCase.id}/${path}: ` +
              `error=${error ? errorMessage(error) : 'none'} visible=${visible}`,
          );
          return;
        }

        const expectedVisible = expectation === 'visible';
        expect(
          visible,
          `visible=${visible} error=${error ? errorMessage(error) : 'none'}`,
        ).to.equal(expectedVisible);
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dimension 3 (text match): the observed result is the textContent of the
// FIRST matched element. Same runner-hazard discipline as dimension 2 —
// the native bridge enqueues EVERYTHING synchronously before the body
// awaits it, and the real failure message arrives via the cy.on('fail')
// listener.
// ---------------------------------------------------------------------------

/** The cy baseline has no exact flag: lower it to a ^...$ regex. */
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
      const expectation = testCase.expect[path];
      if (!expectation) {
        continue;
      }
      it(label, async () => {
        let error: unknown = null;
        let text: string | null = null;
        if (path === 'cyNative') {
          let nativeText: string | null = null;
          error = await captureFailure(() =>
            new Promise((resolve, reject) => {
              cy.on('fail', (failError) => reject(failError));
              const contains: CypressChainable = testCase.query.scope
                ? cy
                    .get(testCase.query.scope)
                    .contains(nativeTextQuery(testCase.query))
                : cy.contains(nativeTextQuery(testCase.query));
              contains.then(($el) => {
                const elements = Array.from(
                  $el as unknown as ArrayLike<Element>,
                );
                nativeText = elements[0]?.textContent ?? null;
                resolve(null);
                return null;
              });
            }),
          );
          text = nativeText;
        } else {
          const env = useEnv();
          const base = testCase.query.scope
            ? env.documentRoot().locator(testCase.query.scope)
            : env.documentRoot();
          const options =
            testCase.query.exact != null
              ? { exact: testCase.query.exact }
              : undefined;
          try {
            // FlowBuilder does not refine its value type, hence the cast.
            text = (await env
              .createFlow(base.getByText(testCase.query.text, options))
              .textContent()) as string | null;
          } catch (flowError) {
            error = flowError;
          }
        }

        if (expectation.outcome === 'discovery') {
          // eslint-disable-next-line no-console
          console.log(
            `DISCOVERY text:${testCase.id}/${path}: ` +
              `error=${error ? errorMessage(error) : 'none'} text=${JSON.stringify(text)}`,
          );
          return;
        }

        if (expectation.outcome === 'ok') {
          expect(error, error ? errorMessage(error) : '').to.equal(null);
          if (expectation.text != null) {
            expect(text ?? '', `text=${JSON.stringify(text)}`).to.match(
              expectation.text,
            );
          }
          return;
        }

        expect(error).not.to.equal(null);
        expect(errorMessage(error)).to.match(expectation.fragment);
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dimension 4 (accessible name): a getByRole(role, {name}) query resolves
// to the data-mark of its first match, or fails. cyNative is absent by
// design — raw cy has no accessible-name engine (the ledger method note
// keeps @testing-library/cypress out of scope).
// ---------------------------------------------------------------------------

for (const testCase of ACCN_CASES) {
  it(`conformance accn: ${testCase.id} — harness getByRole name read`, async () => {
    const expectation = testCase.expect.cyHarness;
    if (!expectation) {
      return;
    }
    Cypress.config('defaultCommandTimeout', 2500);
    cy.visit('/conformance.html');
    let error: unknown = null;
    let mark: string | null = null;
    const env = useEnv();
    const options =
      testCase.query.exact != null
        ? { name: testCase.query.name, exact: testCase.query.exact }
        : { name: testCase.query.name };
    try {
      // FlowBuilder does not refine its value type, hence the cast.
      mark = (await env
        .createFlow(
          env.documentRoot().getByRole(testCase.query.role, options),
        )
        .getAttribute('data-mark')) as string | null;
    } catch (flowError) {
      error = flowError;
    }

    if (expectation.outcome === 'discovery') {
      // eslint-disable-next-line no-console
      console.log(
        `DISCOVERY accn:${testCase.id}/cyHarness: ` +
          `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
      );
      return;
    }

    if (expectation.outcome === 'ok') {
      expect(error, error ? errorMessage(error) : '').to.equal(null);
      expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
      return;
    }

    expect(error).not.to.equal(null);
    expect(errorMessage(error)).to.match(expectation.fragment);
  });
}

// ---------------------------------------------------------------------------
// Dimension 5 (label association): getByLabel(label) resolves to the
// data-mark of its first match, or fails. cyNative is absent by design —
// raw cy has no label-association engine (dimension-4 precedent).
// ---------------------------------------------------------------------------

for (const testCase of LABEL_CASES) {
  it(`conformance label: ${testCase.id} — harness getByLabel read`, async () => {
    const expectation = testCase.expect.cyHarness;
    if (!expectation) {
      return;
    }
    Cypress.config('defaultCommandTimeout', 2500);
    cy.visit('/conformance.html');
    let error: unknown = null;
    let mark: string | null = null;
    const env = useEnv();
    const options =
      testCase.query.exact != null ? { exact: testCase.query.exact } : undefined;
    try {
      // FlowBuilder does not refine its value type, hence the cast.
      mark = (await env
        .createFlow(env.documentRoot().getByLabel(testCase.query.label, options))
        .getAttribute('data-mark')) as string | null;
    } catch (flowError) {
      error = flowError;
    }

    if (expectation.outcome === 'discovery') {
      // eslint-disable-next-line no-console
      console.log(
        `DISCOVERY label:${testCase.id}/cyHarness: ` +
          `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
      );
      return;
    }

    if (expectation.outcome === 'ok') {
      expect(error, error ? errorMessage(error) : '').to.equal(null);
      expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
      return;
    }

    expect(error).not.to.equal(null);
    expect(errorMessage(error)).to.match(expectation.fragment);
  });
}

// ---------------------------------------------------------------------------
// Dimension 6 (role + state): getByRole(role, options) resolves to the
// data-mark of its first match, or fails. cyNative is absent by design —
// raw cy has no role engine (dimensions 4–5 precedent). Options come from
// roleOptions() so name/state/level filters ride the same query surface the
// PW loop exercises.
// ---------------------------------------------------------------------------

for (const testCase of ROLE_CASES) {
  it(`conformance role: ${testCase.id} — harness getByRole state read`, async () => {
    const expectation = testCase.expect.cyHarness;
    if (!expectation) {
      return;
    }
    Cypress.config('defaultCommandTimeout', 2500);
    cy.visit('/conformance.html');
    let error: unknown = null;
    let mark: string | null = null;
    const env = useEnv();
    try {
      // FlowBuilder does not refine its value type, hence the cast.
      mark = (await env
        .createFlow(
          env
            .documentRoot()
            .getByRole(testCase.query.role, roleOptions(testCase.query)),
        )
        .getAttribute('data-mark')) as string | null;
    } catch (flowError) {
      error = flowError;
    }

    if (expectation.outcome === 'discovery') {
      // eslint-disable-next-line no-console
      console.log(
        `DISCOVERY role:${testCase.id}/cyHarness: ` +
          `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
      );
      return;
    }

    if (expectation.outcome === 'ok') {
      expect(error, error ? errorMessage(error) : '').to.equal(null);
      expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
      return;
    }

    expect(error).not.to.equal(null);
    expect(errorMessage(error)).to.match(expectation.fragment);
  });
}

// ---------------------------------------------------------------------------
// Dimension 7 (set algebra): a bounded nth(i) loop reads data-mark at each
// index until the first failure (end-of-set). cyNative is absent by design —
// raw cy has no set engine (dimensions 4–6 precedent). The 600ms command
// timeout only bounds the deliberate end-of-set probe.
//
// HAZARD discipline (probe-set-hazard.cy.ts): a SECOND command enqueued
// after the body resumed from an awaited bridge stops the runner — so all
// SET_PROBE_LIMIT chains are enqueued synchronously up front (Promise.all
// calls execute() on each FlowBuilder before the first await). Resolves
// push their mark in FIFO order; the first failing chain (end-of-set or
// empty set) rejects the all and partial marks survive.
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

async function observeSetRead(
  env: CypressEnvironment,
  expr: CypressLocator,
): Promise<{ marks: string[]; firstError: string | null }> {
  const marks: string[] = [];
  const chains: PromiseLike<unknown>[] = [];
  for (let index = 0; index < SET_PROBE_LIMIT; index++) {
    chains.push(
      env
        .createFlow(expr.nth(index))
        .getAttribute('data-mark')
        .then((mark) => {
          marks.push((mark as string | null) ?? 'null');
        }),
    );
  }
  let firstError: string | null = null;
  try {
    await Promise.all(chains);
  } catch (error) {
    firstError = errorMessage(error);
  }
  return { marks, firstError };
}

for (const testCase of SET_CASES) {
  it(`conformance set: ${testCase.id} — harness set read`, async () => {
    const expectation = testCase.expect.cyHarness;
    if (!expectation) {
      return;
    }
    Cypress.config('defaultCommandTimeout', SET_TIMEOUT);
    cy.visit('/conformance.html');
    const env = useEnv();
    let payload: { marks: string[]; firstError: string | null };
    try {
      payload = await observeSetRead(
        env,
        resolveSetExpr(env.documentRoot(), testCase.expr),
      );
    } catch (error) {
      payload = { marks: [], firstError: errorMessage(error) };
    }

    if (expectation.outcome === 'discovery') {
      // eslint-disable-next-line no-console
      console.log(
        `DISCOVERY set:${testCase.id}/cyHarness: ` +
          `marks=${JSON.stringify(payload.marks)} error=${payload.firstError ?? 'none'}`,
      );
      return;
    }

    if (expectation.outcome === 'ok') {
      expect(
        payload.marks,
        `error=${payload.firstError ?? 'none'}`,
      ).to.deep.equal(expectation.marks);
      return;
    }

    expect(
      payload.firstError,
      `marks=${JSON.stringify(payload.marks)}`,
    ).not.to.equal(null);
    expect(payload.firstError ?? '').to.match(expectation.fragment);
  });
}

// ---------------------------------------------------------------------------
// Dimension 8 (testId + attribute selectors): getByTestId(id) or
// locator(selector) resolves to the data-mark of its first match, or fails.
// cyNative (cy.get) baselines the selector queries only — raw cy has no
// getByTestId (dimensions 4–6 precedent). ONE harness bridge per test
// (dimension-7 pin: two consecutive awaited bridges stop the runner), and
// the native bridge stays all-synchronous-enqueue with fail-listener
// rejection (dimension-1/3 canonical shape).
// ---------------------------------------------------------------------------

for (const testCase of ATTR_CASES) {
  for (const [path, label] of [
    ['cyHarness', 'harness testId/selector read'],
    ['cyNative', 'native cy.get read'],
  ] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    it(`conformance attr: ${testCase.id} — ${label}`, async () => {
      Cypress.config('defaultCommandTimeout', 2500);
      cy.visit('/conformance.html');
      let error: unknown = null;
      let mark: string | null = null;
      if (path === 'cyNative') {
        error = await captureFailure(
          () =>
            new Promise((resolve, reject) => {
              cy.on('fail', (failError) => reject(failError));
              cy.get(testCase.query.selector as string).then(($el) => {
                const elements = Array.from(
                  $el as unknown as ArrayLike<Element>,
                );
                mark = elements[0]?.getAttribute('data-mark') ?? null;
                resolve(null);
                return null;
              });
            }),
        );
      } else {
        const env = useEnv();
        const base = env.documentRoot();
        try {
          const locator =
            testCase.query.testId != null
              ? base.getByTestId(testCase.query.testId)
              : base.locator(testCase.query.selector as string);
          // FlowBuilder does not refine its value type, hence the cast.
          mark = (await env
            .createFlow(locator)
            .getAttribute('data-mark')) as string | null;
        } catch (flowError) {
          error = flowError;
        }
      }

      if (expectation.outcome === 'discovery') {
        // eslint-disable-next-line no-console
        console.log(
          `DISCOVERY attr:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        expect(error, error ? errorMessage(error) : '').to.equal(null);
        expect(mark, `mark=${JSON.stringify(mark)}`).to.equal(expectation.mark);
        return;
      }

      expect(error).not.to.equal(null);
      expect(errorMessage(error)).to.match(expectation.fragment);
    });
  }
}