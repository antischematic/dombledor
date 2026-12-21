// Runner-agnostic conformance matrix for LEDGER.md dimension 1 (action
// actionability; click plus the multi-match strictness follow-up on the
// lenient actions check/clear). Each case runs through up to four paths:
//
//   cyHarness  harness path on Cypress (scan + real cy action)
//   cyNative   hand-rolled cy.get(sel).click() baseline
//   pwHarness  harness path on Playwright (native locators)
//   pwNative   page.locator(sel).click() baseline
//
// Expectations are PROVISIONAL until the discovery run: 'discovery' paths
// record the actual outcome (logged, never asserted) and are arbitrated into
// ok/fail entries in the LEDGER before the dimension is marked settled.

import type { AriaRole, RoleOptions, TextMatch } from '@antischematic/dombledor';

export type ConformancePath =
  | 'cyHarness'
  | 'cyNative'
  | 'pwHarness'
  | 'pwNative';

export type CaseExpectation =
  | { outcome: 'ok' }
  | { outcome: 'fail'; fragment: RegExp }
  | { outcome: 'discovery' };

/** The action exercised by a case; defaults to 'click' (dimension 1). */
export type ConformanceAction = 'click' | 'check' | 'clear';

export interface ConformanceCase {
  id: string;
  selector: string;
  /** The data-mark expected in window.clicks when outcome is 'ok'. */
  mark: string;
  action?: ConformanceAction;
  expect: Partial<Record<ConformancePath, CaseExpectation>>;
}

const all = (expectation: CaseExpectation): Record<ConformancePath, CaseExpectation> => ({
  cyHarness: expectation,
  cyNative: expectation,
  pwHarness: expectation,
  pwNative: expectation,
});

export const CONFORMANCE_CASES: readonly ConformanceCase[] = [
  {
    id: 'click-ok',
    selector: '[data-mark=ok]',
    mark: 'ok',
    expect: all({ outcome: 'ok' }),
  },
  {
    id: 'click-hidden',
    selector: '[data-mark=hidden]',
    mark: 'hidden',
    expect: all({ outcome: 'fail', fragment: /visib/i }),
  },
  {
    id: 'click-disabled',
    selector: '[data-mark=disabled]',
    mark: 'disabled',
    expect: all({ outcome: 'fail', fragment: /disab|enabl/i }),
  },
  {
    id: 'click-covered',
    selector: '[data-mark=covered]',
    mark: 'covered',
    expect: all({ outcome: 'fail', fragment: /cover|intercept/i }),
  },
  {
    id: 'click-late',
    selector: '[data-mark=late]',
    mark: 'late',
    expect: all({ outcome: 'ok' }),
  },
  {
    id: 'click-moving',
    selector: '[data-mark=moving]',
    mark: 'moving',
    expect: all({ outcome: 'ok' }),
  },
  {
    // The harness enforces NO strictness of its own (2026-12-21): the query
    // yields the whole match set and the native command decides. So cyHarness
    // now equals cyNative — the same "can only be called on a single element"
    // failure `cy.get(sel).click()` gives. DIVERGENCE from Playwright, where
    // the harness raises a strict-mode violation on every multi-match action.
    id: 'click-multi',
    selector: '[data-mark=multi]',
    mark: 'multi',
    expect: {
      cyHarness: { outcome: 'fail', fragment: /single element/i },
      cyNative: { outcome: 'fail', fragment: /single element/i },
      pwHarness: { outcome: 'fail', fragment: /strict/i },
      pwNative: { outcome: 'fail', fragment: /strict/i },
    },
  },
  {
    // Pinned by probe-lenient.cy.ts on 16.6: native .check() is LENIENT —
    // no error, acts on ALL matched elements (both ended up checked). The
    // harness now inherits that instead of failing on the multi-match.
    id: 'check-multi',
    selector: '[data-mark=multi-check]',
    mark: 'multi-check',
    action: 'check',
    expect: {
      cyHarness: { outcome: 'ok' },
      cyNative: { outcome: 'ok' },
      pwHarness: { outcome: 'fail', fragment: /strict/i },
      pwNative: { outcome: 'fail', fragment: /strict/i },
    },
  },
  {
    // Pinned by probe-lenient.cy.ts on 16.6: native .clear() raises NO
    // error on multi-match but acts on the FIRST element only — silently
    // weaker than its own documented lenient (all) contract. The harness now
    // inherits that first-only behaviour instead of failing on the match set.
    id: 'clear-multi',
    selector: '[data-mark=multi-clear]',
    mark: 'multi-clear',
    action: 'clear',
    expect: {
      cyHarness: { outcome: 'ok' },
      cyNative: { outcome: 'ok' },
      pwHarness: { outcome: 'fail', fragment: /strict/i },
      pwNative: { outcome: 'fail', fragment: /strict/i },
    },
  },
];

// ---------------------------------------------------------------------------
// Dimension 2: visibility. Unlike dimension 1 the observed result is a
// BOOLEAN (is the element visible?), not an action outcome:
//
//   cyHarness  harness path .isVisible() — the one immediate read (no retry)
//   cyNative   cy.get(sel).should('be.visible') — the retrying assertion
//   pwHarness  harness path .isVisible() — native PW locator semantics
//   pwNative   page.locator(sel).isVisible() — Playwright baseline
// ---------------------------------------------------------------------------

export type VisibilityOutcome = 'visible' | 'invisible' | 'discovery';

export interface VisibilityCase {
  id: string;
  selector: string;
  /** cyNative path only: reveal a hidden-until-revealed trap mid-retry, so
   *  the retrying native assertion observes it appear while the immediate
   *  reads must already have resolved false. */
  revealDuringRetry?: boolean;
  expect: Partial<Record<ConformancePath, VisibilityOutcome>>;
}

const visAll = (
  outcome: VisibilityOutcome,
): Record<ConformancePath, VisibilityOutcome> => ({
  cyHarness: outcome,
  cyNative: outcome,
  pwHarness: outcome,
  pwNative: outcome,
});

export const VISIBILITY_CASES: readonly VisibilityCase[] = [
  {
    id: 'vis-ok',
    selector: '[data-mark=vis-ok]',
    expect: visAll('visible'),
  },
  {
    // Discovery + probe-opacity.cy.ts (Cypress 16.6 / Electron 150) settled
    // the definition question — and INVERTED the ledger's premise: native
    // `be.visible` (and its patched jQuery `:visible`) count opacity:0 as
    // NOT visible, while the harness scan and BOTH Playwright paths are
    // bounding-box based and count it visible. Divergence: harness wins
    // (the PW contract is the harness's semantics source); native cy is
    // stricter here.
    id: 'vis-opacity',
    selector: '[data-mark=vis-opacity]',
    expect: {
      cyHarness: 'visible',
      cyNative: 'invisible',
      pwHarness: 'visible',
      pwNative: 'visible',
    },
  },
  {
    id: 'vis-hidden',
    selector: '[data-mark=vis-hidden]',
    expect: visAll('invisible'),
  },
  {
    // visibility:hidden is inherited: the child computes hidden too.
    id: 'vis-inherited',
    selector: '[data-mark=vis-inherited]',
    expect: visAll('invisible'),
  },
  {
    // Empty bounding box (zero size) — invisible on every definition.
    id: 'vis-zero',
    selector: '[data-mark=vis-zero]',
    expect: visAll('invisible'),
  },
  {
    // The immediacy arbitration (LEDGER "isVisible is the one immediate
    // read — Playwright baseline"): the trap is hidden until the cyNative
    // path reveals it mid-retry, so only the retrying native assertion can
    // ever see it. Harness + PW paths read once, before any reveal, and must
    // resolve false.
    id: 'vis-late',
    selector: '[data-mark=vis-late]',
    revealDuringRetry: true,
    expect: {
      cyHarness: 'invisible',
      cyNative: 'visible',
      pwHarness: 'invisible',
      pwNative: 'invisible',
    },
  },
];

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : typeof error === 'object' && error !== null
      ? String((error as { message?: unknown }).message ?? error)
      : String(error);
}

// ---------------------------------------------------------------------------
// Dimension 3: text match. The observed result is the textContent of the
// FIRST matched element (the harness read rule), captured as a string or a
// failure message:
//
//   cyHarness  harness path getByText(...).textContent() — aria.ts scan
//   cyNative   cy.contains(...) baseline (exact strings lowered to ^...$
//              regexes — cy has no exact flag)
//   pwHarness  harness path getByText(...).textContent() — native PW locators
//   pwNative   page[.locator(scope)].getByText(...).textContent() baseline
//
// A query may be scoped to a container so the match set is comparable
// across paths (document-root queries drag in html/body-level matches).
// ---------------------------------------------------------------------------

export interface TextQuery {
  text: TextMatch;
  /** Harness/PW exact flag; the cyNative baseline lowers it to a regex. */
  exact?: boolean;
  /** CSS scope for the query root; defaults to the document root. */
  scope?: string;
}

export type TextExpectation =
  | { outcome: 'ok'; text?: RegExp }
  | { outcome: 'fail'; fragment: RegExp }
  | { outcome: 'discovery' };

export interface TextCase {
  id: string;
  query: TextQuery;
  expect: Partial<Record<ConformancePath, TextExpectation>>;
}

export const TEXT_CASES: readonly TextCase[] = [
  {
    id: 'text-ok',
    query: { text: 'Hello World' },
    expect: allTextOk(/^Hello World$/),
  },
  {
    // Default string matching: case-insensitive substring on the harness/PW
    // paths. DIVERGENCE (discovery): cy.contains is CASE-SENSITIVE for
    // strings — 'goodbye MOON' never matched 'Goodbye Moon' natively.
    // Harness wins (PW contract); native cy is stricter here.
    id: 'text-ci',
    query: { text: 'goodbye MOON' },
    expect: {
      cyHarness: { outcome: 'ok', text: /^Goodbye Moon$/ },
      cyNative: { outcome: 'fail', fragment: /Expected to find content/i },
      pwHarness: { outcome: 'ok', text: /^Goodbye Moon$/ },
      pwNative: { outcome: 'ok', text: /^Goodbye Moon$/ },
    },
  },
  {
    // The fixture text carries a newline + indentation; both sides of the
    // match are whitespace-normalized on every path (conforms — the
    // resolved textContent keeps the raw whitespace).
    id: 'text-ws',
    query: { text: 'Alpha Beta' },
    expect: allTextOk(/Alpha\s+Beta/),
  },
  {
    // exact: case-sensitive whole-string (both sides normalized). The
    // cyNative baseline lowers the flag to ^...$ — cy has no exact option.
    // Conforms on all four paths.
    id: 'text-exact',
    query: { text: 'Delta Gamma', exact: true },
    expect: allTextOk(/^Delta Gamma$/),
  },
  {
    // Negative exact: exact is CASE-SENSITIVE — the case difference defeats
    // the match on every path (cy via its lowered regex). Conforms.
    id: 'text-exact-ci',
    query: { text: 'delta gamma', exact: true },
    expect: allTextFail(),
  },
  {
    // RegExp is used as-is, tested against whitespace-normalized text.
    // Conforms on all four paths.
    id: 'text-regex',
    query: { text: /^Epsilon Zeta$/ },
    expect: allTextOk(/^Epsilon Zeta$/),
  },
  {
    // The needle lives inside a <script> subtree. Conforms — ALL FOUR
    // paths exclude script/style content from text matching (the harness
    // via SKIP_TAGS, cy natively, PW via its text engine; discovery).
    id: 'text-script',
    query: { text: 'HiddenSecret' },
    expect: allTextFail(),
  },
  {
    // input[type=button] text is its value attribute on the harness/PW
    // contract (resolved textContent is '' — the match is on the value,
    // the read is raw textContent). DIVERGENCE (discovery): cy.contains
    // matches text content only and never finds 'Press Me'. Harness wins.
    id: 'text-input',
    query: { text: 'Press Me' },
    expect: {
      cyHarness: { outcome: 'ok', text: /^$/ },
      cyNative: { outcome: 'fail', fragment: /Expected to find content/i },
      pwHarness: { outcome: 'ok', text: /^$/ },
      pwNative: { outcome: 'ok', text: /^$/ },
    },
  },
  {
    // The nested trap, scoped to the wrapper div. Discovery exposed the
    // dimension's BACKEND BUG (1↔2): the pre-fix aria.ts scan pushed every
    // ancestor whose aggregated text matched (first match = the wrapper,
    // 'Outer Inner'), while BOTH PW paths resolved the deepest span only —
    // probe round 4 pinned the PW rule: aggregated-text matching with
    // DEEPEST-ONLY results (an ancestor is dropped when a descendant
    // matches). walkText now implements that; all four paths conform.
    // cyNative also confirmed: cy.contains matches descendants only (the
    // scoped subject itself is NOT a candidate) and is deepest-only too.
    id: 'text-nested',
    query: { text: 'Inner', scope: '[data-mark=text-nested]' },
    expect: allTextOk(/^Inner$/),
  },
];

function allTextOk(text?: RegExp): Record<ConformancePath, TextExpectation> {
  const expectation: TextExpectation = { outcome: 'ok', ...(text ? { text } : {}) };
  return {
    cyHarness: expectation,
    cyNative: expectation,
    pwHarness: expectation,
    pwNative: expectation,
  };
}

function allTextFail(): Record<ConformancePath, TextExpectation> {
  return {
    cyHarness: { outcome: 'fail', fragment: /but never found it/i },
    cyNative: { outcome: 'fail', fragment: /Expected to find content/i },
    pwHarness: { outcome: 'fail', fragment: /timeout/i },
    pwNative: { outcome: 'fail', fragment: /timeout/i },
  };
}

// ---------------------------------------------------------------------------
// Dimension 4: accessible name. Raw cy has NO accessible-name engine
// (getByRole/@testing-library are out of scope per the ledger method note),
// so cyNative is deliberately absent — this dimension compares the harness
// on both backends (cy: aria.ts computeAccessibleName wiring; pw: native PW
// locators) and the observed result is the data-mark of the FIRST resolved
// element via a getByRole(role, {name}) query + getAttribute read.
// ---------------------------------------------------------------------------

export interface AccnQuery {
  role: AriaRole;
  name: TextMatch;
  /** Case-sensitive whole-string name matching (default: ci substring). */
  exact?: boolean;
}

export type AccnExpectation =
  | { outcome: 'ok'; mark: string }
  | { outcome: 'fail'; fragment: RegExp }
  | { outcome: 'discovery' };

export interface AccnCase {
  id: string;
  query: AccnQuery;
  expect: Partial<Record<ConformancePath, AccnExpectation>>;
}

export const ACCN_CASES: readonly AccnCase[] = [
  {
    // Baseline: button text IS its accessible name. Conforms on all paths.
    id: 'accn-button-text',
    query: { role: 'button', name: 'Press Send', exact: true },
    expect: allAccnOk('accn-button'),
  },
  {
    // input[type=button] is role BUTTON and its value is the name —
    // both engines agree (conforms). NB: input[type=submit] also maps to
    // role 'button'; there is no 'submit' role (probe round 5 R5f/g).
    id: 'accn-input-value',
    query: { role: 'button', name: 'Compute Totals', exact: true },
    expect: allAccnOk('accn-value'),
  },
  {
    // label[for] association feeds the name (conforms).
    id: 'accn-label',
    query: { role: 'textbox', name: 'Email address', exact: true },
    expect: allAccnOk('accn-label'),
  },
  {
    id: 'accn-arialabel',
    query: { role: 'textbox', name: 'Search site', exact: true },
    expect: allAccnOk('accn-arialabel'),
  },
  {
    // aria-labelledby with two ids: the name is the concatenation
    // ('Full Name', whole-string — conformance).
    id: 'accn-labelledby',
    query: { role: 'textbox', name: 'Full Name', exact: true },
    expect: allAccnOk('accn-labelledby'),
  },
  {
    // title as the ONLY name source: PW and dom-accessibility-api both use
    // it (accname last resort; conforms).
    id: 'accn-title',
    query: { role: 'textbox', name: 'Hover hint', exact: true },
    expect: allAccnOk('accn-title'),
  },
  {
    // Fallback order on ONE input carrying label[for] + aria-label +
    // title: aria-label wins (conforms; probe round 5 confirms the
    // ordering label > title > placeholder, aria-label above all).
    id: 'accn-order-aria',
    query: { role: 'textbox', name: 'Aria Label', exact: true },
    expect: allAccnOk('accn-order'),
  },
  {
    id: 'accn-order-title',
    query: { role: 'textbox', name: 'Title Hint', exact: true },
    expect: allAccnFail(),
  },
  {
    id: 'accn-order-native',
    query: { role: 'textbox', name: 'Native Label', exact: true },
    expect: allAccnFail(),
  },
  {
    // A display:none child does NOT contribute to the button's name
    // (ARIA tree exclusion; conforms on all paths).
    id: 'accn-hidden-excluded',
    query: { role: 'button', name: 'Save and Delete', exact: true },
    expect: allAccnFail(),
  },
  {
    // ...and the visible part alone is the name ('Save', whole-string).
    id: 'accn-hidden-visible',
    query: { role: 'button', name: 'Save', exact: true },
    expect: allAccnOk('accn-hidden'),
  },
  {
    // textbox value is NEVER part of the computed name (conforms).
    id: 'accn-prefill-value',
    query: { role: 'textbox', name: 'Prefilled', exact: true },
    expect: allAccnFail(),
  },
  {
    // DIVERGENCE FOUND + FIXED (backend bug, 1↔2): PW counts the
    // placeholder as a textbox name LAST RESORT; dom-accessibility-api
    // returns '' for it. aria.ts accessibleName now falls back to the
    // placeholder attribute when the computed name is empty (probe round 5
    // pinned the ordering: label and title both beat placeholder).
    id: 'accn-prefill-placeholder',
    query: { role: 'textbox', name: 'Type here', exact: true },
    expect: allAccnOk('accn-prefill'),
  },
];

// Partial: cyNative is deliberately absent for dimension 4.
function allAccnOk(mark: string): Partial<Record<ConformancePath, AccnExpectation>> {
  const expectation: AccnExpectation = { outcome: 'ok', mark };
  return {
    cyHarness: expectation,
    pwHarness: expectation,
    pwNative: expectation,
  };
}

function allAccnFail(): Partial<Record<ConformancePath, AccnExpectation>> {
  return {
    cyHarness: { outcome: 'fail', fragment: /but never found it/i },
    pwHarness: { outcome: 'fail', fragment: /timeout/i },
    pwNative: { outcome: 'fail', fragment: /timeout/i },
  };
}

// ---------------------------------------------------------------------------
// Dimension 5: label association. Same three-path shape as dimension 4 —
// raw cy has no label-association engine — and the same observation
// (getByLabel resolves to the first match's data-mark, or fails), so the
// AccnExpectation shape is reused. cy engine: aria.ts labelCandidates
// (label[for] map, wrapping labels via el.labels, aria-labelledby refs —
// any element, each associated text matched independently via
// associated.some()).
// ---------------------------------------------------------------------------

export interface LabelQuery {
  label: TextMatch;
  /** Case-sensitive whole-string match (default: ci substring). */
  exact?: boolean;
}

export interface LabelCase {
  id: string;
  query: LabelQuery;
  expect: Partial<Record<ConformancePath, AccnExpectation>>;
}

function allLabelOk(mark: string): Partial<Record<ConformancePath, AccnExpectation>> {
  const expectation: AccnExpectation = { outcome: 'ok', mark };
  return {
    cyHarness: expectation,
    pwHarness: expectation,
    pwNative: expectation,
  };
}

function allLabelFail(): Partial<Record<ConformancePath, AccnExpectation>> {
  return {
    cyHarness: { outcome: 'fail', fragment: /but never found it/i },
    pwHarness: { outcome: 'fail', fragment: /timeout/i },
    pwNative: { outcome: 'fail', fragment: /timeout/i },
  };
}

export const LABEL_CASES: readonly LabelCase[] = [
  {
    // Baseline: label[for=id] association. CONFORMS on all three paths.
    id: 'label-for',
    query: { label: 'Project name', exact: true },
    expect: allLabelOk('label-for'),
  },
  {
    // Default string matching on labels is ci substring, like every other
    // TextMatch surface (conforms).
    id: 'label-ci',
    query: { label: 'project NAME' },
    expect: allLabelOk('label-for'),
  },
  {
    // Wrapping label: <label>City <input></label> (conforms).
    id: 'label-wrap',
    query: { label: 'City', exact: true },
    expect: allLabelOk('label-wrap'),
  },
  {
    // aria-labelledby IS a label source for getByLabel — PW consults it
    // even though accname's own order puts labelledby above aria-label
    // (conforms; discovery).
    id: 'label-labelledby',
    query: { label: 'Country', exact: true },
    expect: allLabelOk('label-labelledby'),
  },
  {
    // Placeholder is NOT a label (conforms — dimension 4's placeholder
    // last resort belongs to getByRole names only, never getByLabel).
    id: 'label-placeholder',
    query: { label: 'Not a label' },
    expect: allLabelFail(),
  },
  {
    // Two label[for] on one input: both engines match when ANY associated
    // text matches (conforms; PW does NOT concatenate).
    id: 'label-multi-first',
    query: { label: 'First', exact: true },
    expect: allLabelOk('label-multi'),
  },
  {
    // ...and neither engine concatenates multi-label text (conforms).
    id: 'label-multi-concat',
    query: { label: 'First Second', exact: true },
    expect: allLabelFail(),
  },
  {
    // label[for] pointing at a nonexistent id: no candidate anywhere
    // (conforms).
    id: 'label-ghost',
    query: { label: 'Ghost Label' },
    expect: allLabelFail(),
  },
  {
    // aria-labelledby on a NON-form-control (div): both engines match —
    // getByLabel is not restricted to form controls (conforms).
    id: 'label-div-labelledby',
    query: { label: 'Region', exact: true },
    expect: allLabelOk('label-div'),
  },
  {
    // Label text containing a display:none span: hidden text IS part of
    // the association on both engines — label extraction is
    // textContent-like (only script/style skipped), NOT accname-like
    // (which excludes hidden content; contrast dimension 4's
    // hidden-excluded verdict). Conforms.
    id: 'label-hidden-span',
    query: { label: 'Visible Secret', exact: true },
    expect: allLabelOk('label-hidden-span'),
  },
];

// ---------------------------------------------------------------------------
// Dimension 6: role + state. Same three-path shape (cyNative absent by
// design; Cypress 16.6's native getByRole is diffed against the harness
// engine in oracle.cy.ts instead) and the same observation (getByRole
// resolves to the first
// match's data-mark, or fails) — AccnExpectation is reused. The harness
// engine: aria.ts roleCandidates (dom-accessibility-api getRole for
// implicit/explicit roles, isInaccessible tree-exclusion filtering unless
// includeHidden, roleStateMatches for checked/selected/pressed/expanded/
// level). `includeHidden` is a cy-only harness extension (PW exposes no
// equivalent) and is deliberately not probed. Cases are name-scoped where
// the fixture would otherwise collide (two single selects, a default-selected
// option) — the raw multi-match READ divergence is pinned once, explicitly,
// by role-combobox-multi.
// ---------------------------------------------------------------------------

export interface RoleQuery {
  role: AriaRole;
  name?: TextMatch;
  exact?: boolean;
  checked?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  selected?: boolean;
  level?: number;
}

export interface RoleCase {
  id: string;
  query: RoleQuery;
  expect: Partial<Record<ConformancePath, AccnExpectation>>;
}

/** Build the engine options object from the defined query fields only. */
export function roleOptions(query: RoleQuery): RoleOptions {
  const options: RoleOptions = {};
  if (query.name != null) options.name = query.name;
  if (query.exact != null) options.exact = query.exact;
  if (query.checked != null) options.checked = query.checked;
  if (query.expanded != null) options.expanded = query.expanded;
  if (query.pressed != null) options.pressed = query.pressed;
  if (query.selected != null) options.selected = query.selected;
  if (query.level != null) options.level = query.level;
  return options;
}

export const ROLE_CASES: readonly RoleCase[] = [
  {
    // Baseline: <a href> is a link (conforms on all paths).
    id: 'role-link-anchor',
    query: { role: 'link', name: 'Go there', exact: true },
    expect: allAccnOk('role-link-anchor'),
  },
  {
    // <a> without href is NOT a link (HTML-AAM; the aria.ts header pin) —
    // no candidate, fails on all paths (conforms).
    id: 'role-anchor-nohref',
    query: { role: 'link', name: 'Not a link', exact: true },
    expect: allAccnFail(),
  },
  {
    // Explicit role attribute on a div (conforms).
    id: 'role-div-button',
    query: { role: 'button', name: 'Div Action', exact: true },
    expect: allAccnOk('role-div-button'),
  },
  {
    // input[type=radio] maps to role radio (conforms).
    id: 'role-radio',
    query: { role: 'radio', name: 'Notify me', exact: true },
    expect: allAccnOk('role-radio'),
  },
  {
    // Single select maps to combobox.
    // Single select maps to combobox. The fixture has TWO single selects
    // (role-select + state-select), so an UNSCOPED getByRole('combobox')
    // is a multi-match — disambiguated here with the role-select aria-label
    // (name filter, state-unchecked-named precedent); the raw multi-match
    // read divergence is pinned separately by role-combobox-multi below.
    id: 'role-select-combobox',
    query: { role: 'combobox', name: 'Primary select', exact: true },
    expect: allAccnOk('role-select'),
  },
  {
    // select multiple maps to listbox (HTML-AAM; the aria.ts header pin).
    id: 'role-select-listbox',
    query: { role: 'listbox' },
    expect: allAccnOk('role-listbox'),
  },
  {
    // h3 → heading level 3 (implicit level from the tag).
    id: 'role-heading-level',
    query: { role: 'heading', level: 3 },
    expect: allAccnOk('role-h3'),
  },
  {
    // A level filter with no matching heading fails (a levelless heading
    // never satisfies it — aria.ts header pin).
    id: 'role-heading-mismatch',
    query: { role: 'heading', level: 2 },
    expect: allAccnFail(),
  },
  {
    // Native checkbox state feeds checked:true (the only checked box).
    id: 'state-checked-true',
    query: { role: 'checkbox', checked: true },
    expect: allAccnOk('state-checked'),
  },
  {
    // checked:false with a name filter — unscoped it would also match the
    // dimension-1 multi-check traps (unchecked), so the name disambiguates.
    id: 'state-unchecked-named',
    query: { role: 'checkbox', name: 'Unchecked box', exact: true, checked: false },
    expect: allAccnOk('state-unchecked'),
  },
  {
    // aria-pressed feeds pressed:true.
    id: 'state-pressed',
    query: { role: 'button', name: 'Toggle', exact: true, pressed: true },
    expect: allAccnOk('state-pressed'),
  },
  {
    // aria-expanded feeds expanded:false.
    id: 'state-expanded-false',
    query: { role: 'button', name: 'More options', exact: true, expanded: false },
    expect: allAccnOk('state-collapsed'),
  },
  {
    // Native selectedness feeds selected:true. role-select's FIRST option is
    // natively selected by default, so an unscoped { selected:true } is a
    // multi-match — disambiguated with the option name (state-unchecked-named
    // precedent); state-opt-a is the explicitly-selected Alpha option.
    id: 'state-selected-option',
    query: { role: 'option', name: 'Alpha', exact: true, selected: true },
    expect: allAccnOk('state-opt-a'),
  },
  {
    // ARIA tree exclusion: a display:none role=button is not a candidate
    // (includeHidden is the cy-only escape hatch, not probed here).
    id: 'role-hidden-excluded',
    query: { role: 'button', name: 'Ghost Action', exact: true },
    expect: allAccnFail(),
  },
  {
    // READ-strictness divergence (structural, NOT a bug): an unscoped
    // getByRole('combobox') matches BOTH single selects. The cy harness READ
    // resolves FIRST match (role-select, document order) with no error; the
    // PW paths delegate to native locators, which are STRICT and throw. The
    // harness's own strict check (dimension 1) guards ACTIONS on every
    // backend, but READS stay first-match on the cy scan while the PW backend
    // inherits native locator strictness. Ported multi-match READS must scope
    // with .first()/.nth() to behave identically on both backends.
    id: 'role-combobox-multi',
    query: { role: 'combobox' },
    expect: {
      cyHarness: { outcome: 'ok', mark: 'role-select' },
      pwHarness: { outcome: 'fail', fragment: /strict mode violation/ },
      pwNative: { outcome: 'fail', fragment: /strict mode violation/ },
    },
  },
];

// ---------------------------------------------------------------------------
// Dimension 7: set algebra (and/or/first/last/nth). Three paths (raw cy has
// no set engine of its own — the cyNative baseline in prior dimensions was a
// single-selector cy.get(), not and/or/first/last/nth). The cy harness runs
// its own JS algebra; the PW paths run native Locator algebra. ARBITRATED
// 2026-12-17: native PW or()/and() resolve in DOCUMENT order and or()
// DEDUPES; negative nth() is supported (counts from the end, like the cy
// slice). The cy union was LEFT-then-right concatenation → divergence on
// set-or-order → BACKEND BUG, fixed: environment.ts union sorts the deduped
// merge by document position. intersect keeps LEFT order, which is document
// order for every reachable input (base scans are document order; union now
// sorts).
//
// Expressions are a small runner-agnostic DSL (each spec interprets it into
// its backend locator). Observation is UNIFORM across all three paths: a
// bounded nth(i) loop collects the resolved data-mark list in order, treating
// an out-of-range nth failure as end-of-set — so the comparison pins ORDER,
// MULTIPLICITY (dedup), and SIZE at once.
// ---------------------------------------------------------------------------

export type SetExpr =
  | { base: 'selector'; selector: string }
  | { base: 'role'; role: AriaRole; options?: RoleOptions }
  | { base: 'text'; text: TextMatch; exact?: boolean }
  | { base: 'testId'; testId: string }
  | { and: [SetExpr, SetExpr] }
  | { or: [SetExpr, SetExpr] }
  | { first: SetExpr }
  | { last: SetExpr }
  | { nth: { inner: SetExpr; index: number } };

export type SetExpectation =
  | { outcome: 'ok'; marks: string[] }
  | { outcome: 'fail'; fragment: RegExp }
  | { outcome: 'discovery' };

export interface SetCase {
  id: string;
  expr: SetExpr;
  expect: Partial<Record<ConformancePath, SetExpectation>>;
}

const setPaths = (expectation: SetExpectation): Partial<
Record<ConformancePath, SetExpectation>
> => ({
  cyHarness: expectation,
  pwHarness: expectation,
  pwNative: expectation,
});

const okSet = (...marks: string[]): SetExpectation => ({ outcome: 'ok', marks });

// Matches both failure wordings (cy "Timed out retrying after 600ms", PW
// "Timeout 600ms exceeded"); tied to SET_TIMEOUT in both specs.
const END_OF_SET = /600ms/;

export const SET_CASES: readonly SetCase[] = [
  {
    // first() of the two-button alg-w1 set → the document-first button.
    id: 'set-first',
    expr: { first: { base: 'selector', selector: '#alg-w1 button' } },
    expect: setPaths(okSet('alg-a1')),
  },
  {
    // last() → the document-last button.
    id: 'set-last',
    expr: { last: { base: 'selector', selector: '#alg-w1 button' } },
    expect: setPaths(okSet('alg-a2')),
  },
  {
    // nth(1) → the SECOND button (0-based).
    id: 'set-nth-mid',
    expr: { nth: { inner: { base: 'selector', selector: '#alg-w1 button' }, index: 1 } },
    expect: setPaths(okSet('alg-a2')),
  },
  {
    // nth(-1): both backends count from the END (cy slices, PW native
    // accepts negative indices — discovery-agreed).
    id: 'set-nth-negative',
    expr: { nth: { inner: { base: 'selector', selector: '#alg-w1 button' }, index: -1 } },
    expect: setPaths(okSet('alg-a2')),
  },
  {
    // or() ORDER + the union shape. All paths resolve DOCUMENT order
    // ([a1,a2,b1,b2] — #alg-w1 precedes #alg-w2) regardless of operand
    // order; the cy union previously concatenated LEFT-then-right and was
    // fixed to sort by document position.
    id: 'set-or-order',
    expr: {
      or: [
        { base: 'selector', selector: '#alg-w2 button' },
        { base: 'selector', selector: '#alg-w1 button' },
      ],
    },
    expect: setPaths(okSet('alg-a1', 'alg-a2', 'alg-b1', 'alg-b2')),
  },
  {
    // or() DEDUP: the right operand {a1} is a SUBSET of the left {a1,a2}.
    // Both engines dedup → [a1,a2] (cy via `includes`, PW natively).
    id: 'set-or-dedup',
    expr: {
      or: [
        { base: 'selector', selector: '#alg-w1 button' },
        { base: 'text', text: 'Alpha One', exact: true },
      ],
    },
    expect: setPaths(okSet('alg-a1', 'alg-a2')),
  },
  {
    // and() INTERSECTION: left {a1,a2} ∩ right {a1} → {a1}. cy intersect
    // keeps LEFT order; PW and() should agree on a single survivor.
    id: 'set-and-intersect',
    expr: {
      and: [
        { base: 'selector', selector: '#alg-w1 button' },
        { base: 'text', text: 'Alpha One', exact: true },
      ],
    },
    expect: setPaths(okSet('alg-a1')),
  },
  {
    // and() DISJOINT: {a1,a2} ∩ {b1,b2} → empty → the read must fail on
    // every path (no element resolves).
    id: 'set-and-disjoint',
    expr: {
      and: [
        { base: 'selector', selector: '#alg-w1 button' },
        { base: 'selector', selector: '#alg-w2 button' },
      ],
    },
    expect: setPaths({ outcome: 'fail', fragment: END_OF_SET }),
  },
];

// ---------------------------------------------------------------------------
// Dimension 8: testId + CSS attribute selectors. Two query surfaces share
// the observation (first-match data-mark read, or failure):
//   - getByTestId(id): PURE STRING EQUALITY on the test-id attribute — the
//     value is never parsed as a selector, so spaces/quotes/brackets/back-
//     slashes are inert. cy: aria.ts testIdCandidates (hardcoded
//     'data-testid'); PW: native getByTestId (default testIdAttribute).
//     cyNative is ABSENT by design (raw cy has no getByTestId — dimensions
//     4–6 precedent).
//   - locator(selector): the CSS attribute-selector surface — quoting,
//     escape sequences and multi-attribute selectors are the engine-level
//     risk (cy runs the BROWSER's querySelectorAll via aria.ts
//     cssCandidates; PW runs its own selector engine). Here cyNative IS
//     present (cy.get(selector) — the browser-native baseline).
// The `#w8-scope [data-w8-self]` pair pins root inclusion: the scoped root
// carries the attribute itself; a descendants-only engine resolves EMPTY
// (fail), a self-inclusive engine resolves the root (ok).
//
// ARBITRATED 2026-12-17: FULLY CONFORMANT — no fixes, no documented
// divergences. All 9 cases agree on every path: getByTestId is pure
// equality (quotes/brackets/backslashes are inert data on cy AND PW), the
// browser engine and the PW selector engine both honour \" escapes inside
// quoted attribute values and unquoted \] escapes, multi-attribute
// selectors AND, and all four paths are DESCENDANTS-ONLY for scoped
// selectors (the root itself is never a candidate).
// ---------------------------------------------------------------------------

export interface AttrQuery {
  /** getByTestId(id) — exact attribute equality, never selector-parsed. */
  testId?: string;
  /** locator(selector) — CSS attribute-selector surface. */
  selector?: string;
}

export type AttrExpectation =
  | { outcome: 'ok'; mark: string }
  | { outcome: 'fail'; fragment: RegExp }
  | { outcome: 'discovery' };

export interface AttrCase {
  id: string;
  query: AttrQuery;
  expect: Partial<Record<ConformancePath, AttrExpectation>>;
}

const attrOk = (
  mark: string,
  withNative: boolean,
): Partial<Record<ConformancePath, AttrExpectation>> => ({
  cyHarness: { outcome: 'ok', mark },
  ...(withNative ? { cyNative: { outcome: 'ok', mark } } : {}),
  pwHarness: { outcome: 'ok', mark },
  pwNative: { outcome: 'ok', mark },
});

const attrFail = (
  cyNativeFragment: RegExp | null,
): Partial<Record<ConformancePath, AttrExpectation>> => ({
  cyHarness: { outcome: 'fail', fragment: /but never found it/i },
  ...(cyNativeFragment
    ? { cyNative: { outcome: 'fail', fragment: cyNativeFragment } }
    : {}),
  pwHarness: { outcome: 'fail', fragment: /timeout/i },
  pwNative: { outcome: 'fail', fragment: /timeout/i },
});

export const ATTR_CASES: readonly AttrCase[] = [
  {
    // Baseline equality: a plain test-id resolves on every path.
    id: 'attr-testid-plain',
    query: { testId: 'w8-plain' },
    expect: attrOk('w8-plain', false),
  },
  {
    // A test-id with a SPACE is inert data — equality never parses the
    // value, so no quoting questions arise on any path.
    id: 'attr-testid-spaces',
    query: { testId: 'w8 has space' },
    expect: attrOk('w8-space', false),
  },
  {
    // The stress test-id: quotes, brackets AND a literal backslash. Pure
    // equality on every path must treat them as data; any selector-style
    // escaping in an engine shows up here as a divergence.
    id: 'attr-testid-special',
    query: { testId: 'q"uote ] [ \\ end' },
    expect: attrOk('w8-special', false),
  },
  {
    // Absent test-id: the read fails on every path (no element resolves).
    id: 'attr-testid-absent',
    query: { testId: 'w8-nope' },
    expect: attrFail(null),
  },
  {
    // MULTI-ATTRIBUTE selector: presence + presence, ANDed by the engine.
    // cyHarness/cyNative run the browser engine, PW runs its own.
    id: 'attr-multi-presence',
    query: { selector: '[data-w8-a][data-w8-b]' },
    expect: attrOk('w8-multi', true),
  },
  {
    // QUOTED value with an embedded ESCAPED QUOTE (\"): the selector string
    // carries CSS escapes the engine must honour inside the attribute value.
    id: 'attr-quoted-escape',
    query: { selector: '[data-w8-esc="say \\"hi\\" ok"]' },
    expect: attrOk('w8-esc', true),
  },
  {
    // UNQUOTED value with an ESCAPED BRACKET (a\\]b): unquoted attribute
    // values may not contain a raw ']' — the escape is the only way to
    // spell this selector. Browser engine vs PW engine must both resolve it.
    id: 'attr-unquoted-escape',
    query: { selector: '[data-w8-esc3=a\\]b]' },
    expect: attrOk('w8-esc3', true),
  },
  {
    // ROOT INCLUSION, scoped: #w8-scope carries data-w8-self itself; the
    // selector asks for a DESCENDANT with it. A descendants-only engine
    // (querySelectorAll / PW chaining / cy.get) resolves EMPTY → fail.
    id: 'attr-root-self',
    query: { selector: '#w8-scope [data-w8-self]' },
    expect: attrFail(/Expected to find element/i),
  },
  {
    // ROOT INCLUSION control, unscoped: from the document root the same
    // selector resolves the scope section itself — proves the case above
    // fails on exclusion semantics, not on a missing trap.
    id: 'attr-self-unscoped',
    query: { selector: '[data-w8-self]' },
    expect: attrOk('w8-scope-root', true),
  },
];

// ---------------------------------------------------------------------------
// Dimension 9: absence tolerance on a forwarded assertion. CYPRESS-ONLY — the
// set lives in src/cypress/environment.ts (ABSENCE_TOLERANT) and the mechanism
// is chai-jQuery's subject handling, which has no Playwright counterpart, so
// only the two cy paths are declared (dimension 8's `attrFail(null)`
// precedent for an absent path).
//
// Since session 31 the harness needs NO absence machinery of its own: the
// scan is a registered query that returns the EMPTY match set (a jQuery
// collection, the subject chai-jQuery accepts), and the forwarded assertion
// IS the retry gate — so on an absent host these names pass on the FIRST
// invocation, with no special chain and no budget burn. The adapter's
// former `hostChainOrEmpty` / `ABSENCE_TOLERANT` set was removed with the
// experiment that proved it: the strict query passes every case in this
// dimension unchanged (LEDGER session 31). A FAILING assertion here burns
// the full timeout on both paths — expected behaviour, native parity.
//
// What this dimension pins is PARITY: on an absent host the harness's
// forwarded assertion lands on the same side of the line as the native
// `cy.get(absent)` baseline. The last case is the CONTROL — a `not` Cypress
// does NOT suppress against `cy.get(absent)` still times out on both paths
// (historically the enumerated-set boundary; the set is gone, the parity
// pin remains).
//
// Host: ABSENCE_SELECTOR, which the conformance fixture never renders. The
// host is absent in every case; only the assertion name varies.
// ---------------------------------------------------------------------------

/** The conformance fixture never renders this, so every host is absent. */
export const ABSENCE_SELECTOR = '[data-absent]';

export type AbsenceExpectation =
  | { outcome: 'ok' }
  | { outcome: 'fail'; fragment: RegExp };

export interface AbsenceCase {
  id: string;
  /**
   * The arguments forwarded verbatim to the host chain's `should`, string form
   * first. `not.have.length` and `not.length` need an expected length; the
   * existence names take none.
   */
  args: [chain: string, ...rest: unknown[]];
  expect: Partial<Record<ConformancePath, AbsenceExpectation>>;
}

/**
 * Both cy paths land on the same outcome. Since the session-28 conversion the
 * harness scan IS a native-style query, so both emit the runner's own
 * `Timed out retrying after Nms: Expected to find element ... but never found
 * it` — `/Timed out/i` remains the honest common denominator (and would keep
 * passing if the message wording shifts again).
 */
const absence = (
  outcome: 'ok' | 'fail',
): Partial<Record<ConformancePath, AbsenceExpectation>> =>
  outcome === 'ok'
    ? {
        cyHarness: { outcome: 'ok' },
        cyNative: { outcome: 'ok' },
      }
    : {
        cyHarness: { outcome: 'fail', fragment: /Timed out/i },
        cyNative: { outcome: 'fail', fragment: /Timed out/i },
      };

export const ABSENCE_CASES: readonly AbsenceCase[] = [
  {
    // The six enumerated names. Cypress suppresses the query timeout for
    // exactly these against `cy.get(absent)` and resolves an EMPTY subject;
    // the harness has to resolve the same empty jQuery collection.
    id: 'absence-not-exist',
    args: ['not.exist'],
    expect: absence('ok'),
  },
  {
    id: 'absence-not-exists',
    args: ['not.exists'],
    expect: absence('ok'),
  },
  {
    id: 'absence-not-be-empty',
    args: ['not.be.empty'],
    expect: absence('ok'),
  },
  {
    id: 'absence-not-empty',
    args: ['not.empty'],
    expect: absence('ok'),
  },
  {
    id: 'absence-not-have-length',
    args: ['not.have.length', 1],
    expect: absence('ok'),
  },
  {
    id: 'absence-not-length',
    args: ['not.length', 1],
    expect: absence('ok'),
  },
  {
    // THE CONTROL. `not.be.visible` is a real chainer whose gate never
    // passes on an absent host, so both paths burn the full timeout. If this
    // case ever passes as 'ok', absence handling has leaked past the
    // existence names — the regression the control exists to prevent.
    id: 'absence-not-be-visible-control',
    args: ['not.be.visible'],
    expect: absence('fail'),
  },
];