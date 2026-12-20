// Conformance dimension 1 (action actionability), Playwright side: the
// harness flow path (native locators: strict mode + auto-waiting for free)
// and the native page.locator().click() baseline run the same matrix.ts
// cases. Expectations are provisional until the discovery run.

import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { CONFORMANCE_FIXTURE } from './fixture.ts';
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
import type { SetExpr } from './matrix.ts';
import type { QueryRoot } from '../core/environment.ts';
import { PlaywrightEnvironment } from '../playwright/environment.ts';

// Failing cases burn their whole timeout budget; 1500ms keeps the suite
// quick while staying above the trap latencies baked into the fixture
// (late DOM at 600ms, moving-trap freeze at 1000ms).
const TIMEOUT = 1500;

async function captureFailure(action: () => unknown): Promise<unknown> {
  try {
    await action();
    return null;
  } catch (error) {
    return error;
  }
}

async function clicksOf(page: {
  evaluate: (fn: () => unknown) => Promise<unknown>;
}): Promise<string[]> {
  const clicks = await page.evaluate(
    () => (window as unknown as { clicks?: string[] }).clicks ?? [],
  );
  return Array.isArray(clicks) ? clicks : [];
}

for (const testCase of CONFORMANCE_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path}`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      const action = testCase.action ?? 'click';
      const dispatch = (locator: {
        click(o?: unknown): unknown;
        check(o?: unknown): unknown;
        clear(o?: unknown): unknown;
      }) =>
        action === 'check'
          ? locator.check({ timeout: TIMEOUT })
          : action === 'clear'
            ? locator.clear({ timeout: TIMEOUT })
            : locator.click({ timeout: TIMEOUT });
      const error = await captureFailure(() => {
        if (path === 'pwNative') {
          return dispatch(page.locator(testCase.selector));
        }
        const env = PlaywrightEnvironment.fromPage(page);
        const flow = env
          .createFlow(env.documentRoot().locator(testCase.selector));
        return action === 'check'
          ? flow.check({ timeout: TIMEOUT })
          : action === 'clear'
            ? flow.clear({ timeout: TIMEOUT })
            : flow.click({ timeout: TIMEOUT });
      });

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY ${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} clicks=${JSON.stringify(await clicksOf(page))}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        expect(error, error ? errorMessage(error) : '').toBeNull();
        expect(await clicksOf(page)).toContain(testCase.mark);
        return;
      }

      if (error == null) {
        throw new Error('expected the action to fail, but it succeeded');
      }
      const message = errorMessage(error);
      if (!expectation.fragment.test(message)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${message}`);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Dimension 2 (visibility): both paths read a boolean; the immediate reads
// (harness isVisible, PW isVisible) resolve without retrying, so the
// hidden-until-revealed trap is only ever seen by the retrying native path
// on the Cypress side.
// ---------------------------------------------------------------------------

for (const testCase of VISIBILITY_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (visibility)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let error: unknown = null;
      let visible = false;
      try {
        if (path === 'pwNative') {
          visible = await page.locator(testCase.selector).isVisible();
        } else {
          const env = PlaywrightEnvironment.fromPage(page);
          visible = Boolean(
            await env
              .createFlow(env.documentRoot().locator(testCase.selector))
              .isVisible(),
          );
        }
      } catch (readError) {
        error = readError;
      }

      if (expectation === 'discovery') {
        console.log(
          `DISCOVERY vis:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} visible=${visible}`,
        );
        return;
      }

      const expectedVisible = expectation === 'visible';
      if (visible !== expectedVisible) {
        throw new Error(
          `visible=${visible} error=${error ? errorMessage(error) : 'none'}; ` +
            `expected ${expectation}`,
        );
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Dimension 3 (text match): the observed result is the textContent of the
// FIRST matched element (the harness read rule). The native PW baseline is
// strict — a multi-match read fails with a strict-mode violation, which is
// itself arbitration data. The runner prints console.log, so discovery
// outcomes land in the output normally here.
// ---------------------------------------------------------------------------

for (const testCase of TEXT_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (text)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let error: unknown = null;
      let text: string | null = null;
      try {
        const options =
          testCase.query.exact != null
            ? { exact: testCase.query.exact }
            : undefined;
        const locator = testCase.query.scope
          ? page.locator(testCase.query.scope).getByText(testCase.query.text, options)
          : page.getByText(testCase.query.text, options);
        if (path === 'pwNative') {
          text = await locator.textContent({ timeout: TIMEOUT });
        } else {
          const env = PlaywrightEnvironment.fromPage(page);
          // FlowBuilder does not refine its value type (same as isVisible in
          // the visibility loop), hence the cast.
          text = (await env
            .createFlow(locator)
            .textContent({ timeout: TIMEOUT })) as string | null;
        }
      } catch (readError) {
        error = readError;
      }

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY text:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} ` +
            `text=${text === null ? 'null' : JSON.stringify(text.slice(0, 160))}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        if (error != null) {
          throw new Error(`unexpected failure: ${errorMessage(error)}`);
        }
        if (expectation.text != null && !expectation.text.test(text ?? '')) {
          throw new Error(
            `text=${JSON.stringify(text)} did not match /${expectation.text}/`,
          );
        }
        return;
      }

      if (error == null) {
        throw new Error('expected the read to fail, but it succeeded');
      }
      const message = errorMessage(error);
      if (!expectation.fragment.test(message)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${message}`);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Dimension 4 (accessible name): a getByRole(role, {name}) query resolves to
// the data-mark of its first match, or fails. cyNative is absent by design —
// raw cy has no accessible-name engine. The native PW baseline is strict
// (multi-match reads fail), which is itself data.
// ---------------------------------------------------------------------------

for (const testCase of ACCN_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (accn)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let error: unknown = null;
      let mark: string | null = null;
      try {
        const options =
          testCase.query.exact != null
            ? { name: testCase.query.name, exact: testCase.query.exact }
            : { name: testCase.query.name };
        const locator = page.getByRole(testCase.query.role, options);
        if (path === 'pwNative') {
          mark = await locator.getAttribute('data-mark', { timeout: TIMEOUT });
        } else {
          const env = PlaywrightEnvironment.fromPage(page);
          // FlowBuilder does not refine its value type, hence the cast.
          mark = (await env
            .createFlow(locator)
            .getAttribute('data-mark', { timeout: TIMEOUT })) as string | null;
        }
      } catch (readError) {
        error = readError;
      }

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY accn:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        if (error != null) {
          throw new Error(`unexpected failure: ${errorMessage(error)}`);
        }
        if (mark !== expectation.mark) {
          throw new Error(`mark=${JSON.stringify(mark)}; expected ${expectation.mark}`);
        }
        return;
      }

      if (error == null) {
        throw new Error('expected the query to fail, but it resolved');
      }
      const message = errorMessage(error);
      if (!expectation.fragment.test(message)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${message}`);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Dimension 5 (label association): getByLabel(label) resolves to the
// data-mark of its first match, or fails. cyNative is absent by design —
// raw cy has no label-association engine (dimension-4 precedent).
// ---------------------------------------------------------------------------

for (const testCase of LABEL_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (label)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let error: unknown = null;
      let mark: string | null = null;
      try {
        const options =
          testCase.query.exact != null ? { exact: testCase.query.exact } : undefined;
        const locator = page.getByLabel(testCase.query.label, options);
        if (path === 'pwNative') {
          mark = await locator.getAttribute('data-mark', { timeout: TIMEOUT });
        } else {
          const env = PlaywrightEnvironment.fromPage(page);
          // FlowBuilder does not refine its value type, hence the cast.
          mark = (await env
            .createFlow(locator)
            .getAttribute('data-mark', { timeout: TIMEOUT })) as string | null;
        }
      } catch (readError) {
        error = readError;
      }

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY label:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        if (error != null) {
          throw new Error(`unexpected failure: ${errorMessage(error)}`);
        }
        if (mark !== expectation.mark) {
          throw new Error(`mark=${JSON.stringify(mark)}; expected ${expectation.mark}`);
        }
        return;
      }

      if (error == null) {
        throw new Error('expected the query to fail, but it resolved');
      }
      const message = errorMessage(error);
      if (!expectation.fragment.test(message)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${message}`);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Dimension 6 (role + state): getByRole(role, options) resolves to the
// data-mark of its first match, or fails. cyNative is absent by design —
// raw cy has no role engine (dimensions 4–5 precedent).
// ---------------------------------------------------------------------------

for (const testCase of ROLE_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (role)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let error: unknown = null;
      let mark: string | null = null;
      try {
        const locator = page.getByRole(
          testCase.query.role,
          roleOptions(testCase.query),
        );
        if (path === 'pwNative') {
          mark = await locator.getAttribute('data-mark', { timeout: TIMEOUT });
        } else {
          const env = PlaywrightEnvironment.fromPage(page);
          // FlowBuilder does not refine its value type, hence the cast.
          mark = (await env
            .createFlow(locator)
            .getAttribute('data-mark', { timeout: TIMEOUT })) as string | null;
        }
      } catch (readError) {
        error = readError;
      }

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY role:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        if (error != null) {
          throw new Error(`unexpected failure: ${errorMessage(error)}`);
        }
        if (mark !== expectation.mark) {
          throw new Error(`mark=${JSON.stringify(mark)}; expected ${expectation.mark}`);
        }
        return;
      }

      if (error == null) {
        throw new Error('expected the query to fail, but it resolved');
      }
      const message = errorMessage(error);
      if (!expectation.fragment.test(message)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${message}`);
      }
    });
  }
}
// ---------------------------------------------------------------------------
// Dimension 7 (set algebra): the expression resolves to an ordered SET, but
// the harness read surface is first-match only — so the observation is a
// uniform bounded nth(i) loop on ALL paths: read data-mark at each index,
// treat the first failure as end-of-set. The collected list pins order,
// multiplicity (dedup) and size at once. cyNative is absent by design —
// raw cy has no set engine to baseline against (dimensions 4–6 precedent).
// SET_TIMEOUT is deliberately short: in-range reads resolve on the first
// scan (static fixture); the timeout only bounds the deliberate end-of-set
// probe and the empty-set failure.
// ---------------------------------------------------------------------------

const SET_TIMEOUT = 600;
const SET_PROBE_LIMIT = 12;

// The document scope is the lowering root: only core selectors are applied to
// it, and the result algebra (and/or/first/last/nth) runs on what they return.
// That keeps this valid for both a Page and a Locator root.
function resolveSetExpr(root: QueryRoot<Locator>, expr: SetExpr): Locator {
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
        expr.exact != null ? { exact: expr.exact } : undefined,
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
  readNth: (index: number) => Promise<string | null>,
): Promise<{ marks: string[]; firstError: string | null }> {
  const marks: string[] = [];
  let firstError: string | null = null;
  for (let index = 0; index < SET_PROBE_LIMIT; index++) {
    try {
      marks.push((await readNth(index)) ?? 'null');
    } catch (error) {
      if (firstError === null) {
        firstError = errorMessage(error);
      }
      break;
    }
  }
  return { marks, firstError };
}

for (const testCase of SET_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (set)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let marks: string[] = [];
      let firstError: string | null = null;
      try {
        const env = PlaywrightEnvironment.fromPage(page);
        const expr = resolveSetExpr(env.documentRoot(), testCase.expr);
        const readNth =
          path === 'pwNative'
            ? async (index: number) =>
                expr
                  .nth(index)
                  .getAttribute('data-mark', { timeout: SET_TIMEOUT })
            : async (index: number) =>
                (await env
                  .createFlow(expr.nth(index))
                  .getAttribute('data-mark', { timeout: SET_TIMEOUT })) as
                  | string
                  | null;
        ({ marks, firstError } = await observeSetRead(readNth));
      } catch (outerError) {
        firstError = errorMessage(outerError);
      }

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY set:${testCase.id}/${path}: ` +
            `marks=${JSON.stringify(marks)} error=${firstError ?? 'none'}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        expect(
          marks,
          `marks=${JSON.stringify(marks)} error=${firstError ?? 'none'}`,
        ).toEqual(expectation.marks);
        return;
      }

      if (firstError === null) {
        throw new Error(
          `expected the set read to fail, but it resolved: ${JSON.stringify(marks)}`,
        );
      }
      if (!expectation.fragment.test(firstError)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${firstError}`);
      }
    });
  }
}


// ---------------------------------------------------------------------------
// Dimension 8 (testId + attribute selectors): getByTestId(id) or
// locator(selector) resolves to the data-mark of its first match, or fails.
// cyNative is absent for testId queries (raw cy has no getByTestId —
// dimensions 4–6 precedent); selector queries carry the cy.get baseline in
// the cy spec.
// ---------------------------------------------------------------------------

for (const testCase of ATTR_CASES) {
  for (const path of ['pwHarness', 'pwNative'] as const) {
    const expectation = testCase.expect[path];
    if (!expectation) {
      continue;
    }
    test(`${testCase.id} — ${path} (attr)`, async ({ page }) => {
      await page.setContent(CONFORMANCE_FIXTURE);
      let error: unknown = null;
      let mark: string | null = null;
      try {
        const locator =
          testCase.query.testId != null
            ? page.getByTestId(testCase.query.testId)
            : page.locator(testCase.query.selector as string);
        if (path === 'pwNative') {
          mark = await locator.getAttribute('data-mark', { timeout: TIMEOUT });
        } else {
          const env = PlaywrightEnvironment.fromPage(page);
          // FlowBuilder does not refine its value type, hence the cast.
          mark = (await env
            .createFlow(locator)
            .getAttribute('data-mark', { timeout: TIMEOUT })) as string | null;
        }
      } catch (readError) {
        error = readError;
      }

      if (expectation.outcome === 'discovery') {
        console.log(
          `DISCOVERY attr:${testCase.id}/${path}: ` +
            `error=${error ? errorMessage(error) : 'none'} mark=${JSON.stringify(mark)}`,
        );
        return;
      }

      if (expectation.outcome === 'ok') {
        if (error != null) {
          throw new Error(`unexpected failure: ${errorMessage(error)}`);
        }
        if (mark !== expectation.mark) {
          throw new Error(`mark=${JSON.stringify(mark)}; expected ${expectation.mark}`);
        }
        return;
      }

      if (error == null) {
        throw new Error('expected the query to fail, but it resolved');
      }
      const message = errorMessage(error);
      if (!expectation.fragment.test(message)) {
        throw new Error(`expected /${expectation.fragment}/ in: ${message}`);
      }
    });
  }
}
