// Oracle (LEDGER decision-21 item 6): diff the harness getByRole against the
// NATIVE cy.getByRole on the SAME fixture. One pass validates the whole
// matching engine — accname computation, role resolution, ARIA-tree
// exclusion — instead of one-phenomenon-at-a-time probes.
//
// Scope notes:
//   - Cypress 16.6 has getByRole natively and NOTHING else (no getByLabel /
//     getByText / getByTestId in the typings), so the oracle covers the
//     role dimension only (ACCN_CASES + ROLE_CASES).
//   - Cases carrying a state/level filter are skipped: the native option
//     surface is name/hidden/native only. The harness pins those filters in
//     conformance.cy.ts as before.
//   - The native `name` option takes a string that must match the WHOLE name,
//     while the harness TextMatch defaults to ci substring. To keep the
//     oracle about name COMPUTATION rather than string semantics, every
//     string is lowered to an anchored RegExp (exact → /^…$/ case-sensitive,
//     non-exact → /…/i substring), mirroring nativeTextQuery's precedent.
//     RegExp names pass through unchanged.
//   - `native: false` rides every native read: it only widens matching
//     (implicit + role-attribute), which is what the harness engine does, and
//     it lets role-div-button participate without per-case special-casing.
//   - Agreement is asserted on the resolved data-mark; a native MULTI-match
//     count is logged (the matrix pins harness first-match READS already).
//
// Queue contract: same as conformance.cy.ts — the fail listener is the only
// place a negative outcome is observable, and a listener that throws fails
// the test. Each engine's read runs in its own test because a failing command
// stops the queue: the harness and the native read cannot share one.

import { ACCN_CASES, ROLE_CASES, errorMessage, roleOptions } from './matrix.ts';
import type { RoleQuery } from './matrix.ts';
import { CypressEnvironment } from '@antischematic/dombledor-cypress';
import { CYPRESS_QUEUE } from '@antischematic/dombledor-cypress/internal';

type Outcome =
  | { outcome: 'ok'; mark: string | null; count?: number }
  | { outcome: 'fail'; message: string };

const store = new Map<string, { harness?: Outcome; native?: Outcome }>();

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nativeName(query: { name?: string | RegExp; exact?: boolean }): string | RegExp | undefined {
  const name = query.name;
  if (name == null) return undefined;
  if (name instanceof RegExp) return name;
  return query.exact
    ? new RegExp(`^${escapeRegExp(name)}$`)
    : new RegExp(escapeRegExp(name), 'i');
}

// Adjudicated divergences (LEDGER session 28): the harness tracks
// Playwright's accessible-name engine, and the native cy engine does not.
// These cases are documented, not bugs — the compare step logs and moves on.
const KNOWN_DIVERGENCES: Record<string, string> = {
  'accn-prefill-placeholder':
    'placeholder as last-resort name: harness+PW match (matrix allAccnOk), '
    + 'native cy.getByRole computes no name for the empty textbox '
    + '(dom-accessibility-api strict accname excludes placeholder).',
};

// The native option surface is name/hidden/native only — a state/level
// filter cannot be expressed, so such cases are not oracle-able.
function oracleable(query: RoleQuery): boolean {
  return query.checked == null
    && query.expanded == null
    && query.pressed == null
    && query.selected == null
    && query.level == null;
}

const oracleCases: readonly { id: string; query: RoleQuery }[] = [
  ...ACCN_CASES.map((c) => ({ id: c.id, query: c.query as RoleQuery })),
  ...ROLE_CASES.map((c) => ({ id: c.id, query: c.query })),
].filter((c) => oracleable(c.query));

for (const { id, query } of oracleCases) {
  describe(`oracle: ${id}`, () => {
    it(`oracle harness ${id}`, () => {
      Cypress.config('defaultCommandTimeout', 1000);
      cy.visit('/conformance.html');
      const entry = store.get(id) ?? {};
      store.set(id, entry);
      cy.on('fail', (error) => {
        entry.harness = { outcome: 'fail', message: errorMessage(error) };
      });
      const env = CypressEnvironment.fromGlobalCy(cy);
      env[CYPRESS_QUEUE](
        env.action<string | null>(
          'getAttribute',
          env.documentRoot().getByRole(query.role, roleOptions(query)),
          ['data-mark'],
        ),
      ).then((mark) => {
        entry.harness = { outcome: 'ok', mark };
      });
    });

    it(`oracle native ${id}`, () => {
      Cypress.config('defaultCommandTimeout', 1000);
      cy.visit('/conformance.html');
      const entry = store.get(id) ?? {};
      store.set(id, entry);
      cy.on('fail', (error) => {
        entry.native = { outcome: 'fail', message: errorMessage(error) };
      });
      cy.getByRole(query.role, { name: nativeName(query), native: false }).then(($el) => {
        if ($el.length > 1) {
          cy.log(`oracle ${id}: native multi-match count=${$el.length}`);
        }
        entry.native = {
          outcome: 'ok',
          mark: ($el[0] as HTMLElement | undefined)?.dataset?.mark ?? null,
          count: $el.length,
        };
      });
    });

    it(`oracle compare ${id}`, () => {
      const entry = store.get(id);
      const harness = entry?.harness;
      const native = entry?.native;
      expect(harness, `harness read for ${id} did not record an outcome`).to.not.equal(undefined);
      expect(native, `native read for ${id} did not record an outcome`).to.not.equal(undefined);
      const divergence = KNOWN_DIVERGENCES[id];
      if (divergence) {
        console.log(`oracle ${id}: known divergence — ${divergence}`);
        return;
      }
      const h = harness as Outcome;
      const n = native as Outcome;
      if (h.outcome === 'fail') {
        expect(
          n.outcome,
          `harness failed (${h.message}) but native resolved ${n.outcome === 'ok' ? `mark=${n.mark}` : 'and failed'}`,
        ).to.equal('fail');
      } else {
        expect(
          n,
          `harness resolved mark=${h.mark} but native ${n.outcome === 'ok' ? `resolved mark=${n.mark}` : `failed (${n.message})`}`,
        ).to.satisfy((v: Outcome) => v.outcome === 'ok' && v.mark === h.mark);
      }
    });
  });
}