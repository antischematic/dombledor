# Conformance ledger — drift arbitration

Phase 3. Each semantic dimension is arbitrated ONE AT A TIME, blockers first.
Progress log at the bottom — update the row + append an entry when a dimension
lands, so a resumed session knows exactly where to pick up.

## Method

One fixture + one runner-agnostic matrix, executed three ways:

1. Harness on Cypress (aria.ts pure-JS scan + `should(cb)` retry)
2. Harness on Playwright (same locator API, native locator semantics)
3. Native Cypress baseline: hand-rolled `cy.*` queries (no
   `@testing-library/cypress` — its a11y core, `dom-accessibility-api`, is
   already a repo-root dep used by `aria.ts`)

Disagreement 1↔2 = backend bug. Harness↔3 = arbitration: harness wins (fix
aria.ts), native wins (documented divergence), or scope split.

## Dimensions (in arbitration order)

| # | Dimension | Why this order | Status |
|---|-----------|----------------|--------|
| 1 | Action actionability | BLOCKER for Phase 4 libs/ui port: native `.click()` waits visible/enabled/stable; harness scan-then-acts on first match with no actionability | **arbitrated 2026-12-17**, strictness follow-up same day — see verdicts below |
| 2 | Visibility | `be.visible` opacity question — premise INVERTED by discovery: 16.6 `be.visible` counts opacity:0 NOT visible; harness + PW count it visible | **arbitrated 2026-12-17** — see verdicts below |
| 3 | Text match | `cy.contains` substring/ci/own normalization vs `matchesText` exact flag | **arbitrated 2026-12-17** — backend bug found + fixed; see verdicts below |
| 4 | Accessible name | label/title fallback order, input `value`, labelledby | **arbitrated 2026-12-17** — placeholder backend bug found + fixed; see verdicts below |
| 5 | Label association | for/id, wrapping, aria-labelledby | **arbitrated 2026-12-17** — fully conformant, no fixes; see verdicts below |
| 6 | Role + state | implicit roles, state naming | **arbitrated 2026-12-17** — no fixes; read-strictness divergence pinned; see verdicts below |
| 7 | Set algebra | and/or/first/last/nth dedup + document order | **arbitrated 2026-12-17** — union-order backend bug found + fixed; see verdicts below |
| 8 | testId / attribute selectors | escaping, multi-attr | **arbitrated 2026-12-17** — fully conformant, no fixes; see verdicts below |

## Arbitration rules (settled up front)

- Multi-match: harness ACTIONS are strict (fail on multi-match, matching
  Playwright); harness READS resolve FIRST match. (Superseded the original
  "harness resolves FIRST match for both" rule — see the strictness
  follow-up below.)
- `null` is reserved for an absent ATTRIBUTE on a resolved element.
- `isVisible` is the one immediate read (no retry) — Playwright baseline.
- Retry/timeout ownership is the framework's; adapters own no timers.

## Dimension 1 verdicts (click actionability, settled 2026-12-17)

Fixture: `fixture.ts` (shared by both runners); cases: `matrix.ts`;
specs: `conformance.cy.ts` + `conformance.test.ts`. All green:
Playwright 44/44, Cypress 29/29.

| Case | cyHarness | cyNative | pwHarness | pwNative | Verdict |
|------|-----------|----------|-----------|----------|---------|
| click-ok | ok | ok | ok | ok | conforms |
| click-hidden | fail `not visible` | fail `not visible` | fail (timeout, visible) | fail (timeout, visible) | conforms — harness inherits native actionability (it delegates to real cy actions / PW locators) |
| click-disabled | fail `disabled` | fail `` `disabled` `` | fail (not enabled) | fail (not enabled) | conforms, same reasoning |
| click-covered | fail (covered) | fail `covered by` | fail `intercepts pointer events` | fail `intercepts pointer events` | conforms, same reasoning |
| click-late (600ms) | ok | ok | ok | ok | conforms — retries through appearance on all paths |
| click-moving (frozen @1000ms) | ok | ok | ok | ok | conforms — stability waits converge; cy paths clicked without even blocking on motion |
| click-multi | fail `strict mode violation` (was: ok, first match — see follow-up) | **fail** `can only be called on a single element` | fail `strict mode violation` | fail `strict mode violation` | conforms — harness enforces its own strict check |
| check-multi | fail `strict mode violation` | ok — acts on **ALL** (probe: both checked) | fail `strict mode violation` | fail `strict mode violation` | DIVERGENCE — native lenient; harness strict (follow-up) |
| clear-multi | fail `strict mode violation` | ok — but **FIRST only** (probe: `["", "b"]`, no error!) | fail `strict mode violation` | fail `strict mode violation` | DIVERGENCE — native silently first-only; harness strict (follow-up) |

### Strictness follow-up (settled 2026-12-17, same day)

The click-multi verdict rested on "native cy fails on multi-match" — true for
STRICT natives (`click`, `rightclick`, `type`, `select`, `trigger`,
`selectFile`, `submit`) but NOT for LENIENT ones. Empirical probe
(`probe-lenient.cy.ts`, Cypress 16.6): native `.check()` acts on **ALL**
matched elements (no error); native `.clear()` raises **no error** but acts
on the **FIRST only** — silently weaker than its own documented lenient
contract. Native lenient actions are internally inconsistent, so emulating
them per-action was rejected.

**Decision: the harness enforces strictness itself.** `actionChain` throws
`strict mode violation: <ops> matched N elements` on `found.length > 1` —
thrown in the post-retry `then` so it fails immediately without burning the
retry budget (`src/cypress/environment.ts`). Actions are now strict on all
backends (harness ≡ Playwright contract; ≡ native cy for strict actions).
READS remain first-match (deliberate, documented).

Escape hatches for RAW cy outside the harness: `.type('{selectall}{del}')`
is a strict clear (`.type()` is strict; `{selectall}{del}` empties the
field); lenient actions take an explicit `{ multiple: false }` to restore
single-element strictness (e.g. `.dblclick({ multiple: false })` — dblclick
defaults to `{ multiple: true }`, probe: multi dblclick acted on all); and
check/uncheck have no such option, so the canonical strict shape is
chaining `.should('have.length', 1)` first. None are needed inside the
harness — the strict check guarantees a single match before the lenient
native command runs.

Matrix pins updated: `click-multi` cyHarness flips ok → fail; new
`check-multi`/`clear-multi` cases (cyNative pinned ok from the probe).

### Harness bug fixed during discovery

`actionChain` originally wrapped the WHOLE match array; `cy.click()` threw
"can only be called on a single element" on multi-match, contradicting its
documented first-match semantics — then the strictness follow-up replaced
first-match with a hard strict check entirely.

### Runner-observation rule (pinned by `probe-native-fail.cy.ts`)

A failing RAW cy command must NEVER be awaited in the test body — the runner
stops the test with an opaque "Cypress test was stopped" error (the known
mocha-timer mask). Canonical negative-baseline shape: enqueue the command
unawaited and reject a native Promise from a `cy.on('fail')` listener; the
real actionability message arrives that way. Harness bridges already do
exactly this, which is why harness failure paths are catchable.

SECOND hazard (pinned by `probe-lenient.cy.ts`): after AWAITING a
lenient-action chainable (`cy.get(multi).check()`), enqueuing a follow-up
command (`cy.window()`) can stop the test the same way. Fix for native
baseline specs: capture results INSIDE the chain
(`.then(() => cy.window()).then((w) => resolve(...))`) so every command is
enqueued synchronously before the body awaits the bridge. (Awaiting the
action chainable alone is fine; it is the post-await enqueue that kills it.)

### Phase 4 implications

- Ported flows inherit actionability for free on both runners — no adapter
  work needed. Multi-match ACTIONS now fail loudly and identically on every
  backend (fail-fast beats acting on the wrong element); the port risk is
  flows that relied on native lenient act-on-ALL semantics (check/clear) —
  they must scope with `.first()`/`.nth()`.
- Per-runner error wording still varies (harness `strict mode violation` vs
  native `can only be called on a single element`) — assert on failure CLASS,
  not message, in ported tests.

## Dimension 2 verdicts (visibility, settled 2026-12-17)

Read-shape cases (boolean, not action outcomes): `VISIBILITY_CASES` in
`matrix.ts`, same fixture + both specs. The observed result is the
visibility boolean: harness/PW paths read `isVisible()` (immediate), the
cyNative baseline is the retrying `should('be.visible')`. All green:
Playwright 60/60, Cypress 45/45 (adapter 15 + conformance 30).

| Case | cyHarness | cyNative `be.visible` | pwHarness | pwNative | Verdict |
|------|-----------|----------------------|-----------|----------|---------|
| vis-ok | visible | visible | visible | visible | conforms |
| vis-opacity | **visible** | **INVISIBLE** (timeout) | **visible** | **visible** | DIVERGENCE — native cy stricter; harness wins |
| vis-hidden (visibility:hidden) | invisible | invisible | invisible | invisible | conforms |
| vis-inherited (hidden ancestor) | invisible | invisible | invisible | invisible | conforms — computed visibility is inherited, one check covers the chain |
| vis-zero (0×0 box) | invisible | invisible | invisible | invisible | conforms |
| vis-late (hidden until revealed mid-retry) | invisible (immediate, 31ms) | visible (retry sees the reveal, 446ms) | invisible | invisible | conforms — the pinned immediacy rule ("isVisible is the one immediate read — Playwright baseline") holds on all immediate paths; only the retrying native assertion can observe late appearance |

### The opacity premise was INVERTED (probe-opacity.cy.ts, Cypress 16.6 / Electron 150)

The dimension row's premise ("`be.visible` counts opacity:0 visible;
harness does not") is **backwards for 16.6**. Empirical: a 984×18 div with
`opacity: 0` — native `should('be.visible')` TIMES OUT
("expected '<div>' to be 'visible'"), and even Cypress's jQuery
`:visible` returns `false` for it (`w=984 h=18 opacity=0` — 16.6 patches
jQuery's visibility pseudo). The harness scan (`isVisibleElement`:
computed visibility + non-zero bounding box, no opacity check) and BOTH
Playwright paths count it **visible**.

**Decision: harness wins (documented divergence).** The harness's
visibility semantics are the Playwright contract — bounding box +
visibility, opacity ignored — on every backend. Native cy is STRICTER on
opacity:0, not more lenient.

Phase 4 implications:

- A ported assert `should('not.be.visible')` against an opacity-hidden
  element will NOT hold under the harness — the harness reports visible.
  Traps that work identically everywhere: display:none, visibility:hidden,
  zero-size boxes.
- Conversely, `isVisible`-style immediate reads are the ONLY way to observe
  late appearance deterministically; `until(loc => loc.isVisible())` is the
  retrying shape when the test must wait for appearance (native cy's
  retrying `be.visible` is the only path that can pass on a trap revealed
  after the read starts — the immediacy rule is deliberate, not a gap).

Spec-shape note (dimension 2): runner console.log is suppressed in this
setup, so discovery via `console.log` is invisible in `cypress run` output —
arbitration data for native-side behavior was captured via deliberate
failure messages (probe-opacity.cy.ts) instead. The Playwright runner does
print console.log, so its DISCOVERY lines landed normally.

## Dimension 3 verdicts (text match, settled 2026-12-17)

Read-shape cases: `TEXT_CASES` in `matrix.ts`, same fixture + both specs.
The observed result is the textContent of the FIRST matched element (the
harness read rule); a failing query is observed as its error message. The
cy side cannot log discovery data (`cypress run` suppresses spec
console.log — the dimension-2 pin), so cy discovery ran through
`probe-text.cy.ts`: every test deliberately failed with its payload as the
message. All green after the fix: Playwright 78/78, Cypress 63/63
(adapter 15 + conformance 48), tsc clean.

| Case (query) | cyHarness | cyNative | pwHarness | pwNative | Verdict |
|------|-----------|----------|-----------|----------|---------|
| text-ok ('Hello World') | 'Hello World'¹ | 'Hello World' (count=1) | 'Hello World' | 'Hello World' | conforms ¹ — pre-fix cyHarness resolved the WHOLE PAGE text (first match = html): see the backend bug below |
| text-ci ('goodbye MOON') | ok | **FAIL — case-SENSITIVE** | ok | ok | DIVERGENCE — cy.contains strings are case-sensitive; harness wins (PW ci-substring contract) |
| text-ws ('Alpha Beta' vs 'Alpha\\n  Beta') | ok | ok | ok | ok | conforms — whitespace normalization on every path; resolved textContent keeps raw whitespace |
| text-exact ('Delta Gamma', exact) | ok | ok | ok | ok | conforms — exact = case-sensitive whole-string everywhere; the cy baseline lowers the flag to `^...$` (cy has no exact option) |
| text-exact-ci ('delta gamma', exact) | fail | fail | fail | fail | conforms — the case difference defeats the match on all four paths |
| text-regex (/^Epsilon Zeta$/) | ok | ok | ok | ok | conforms — RegExp as-is against normalized text |
| text-script ('HiddenSecret' in a `<script>` subtree) | fail | fail | fail | fail | conforms — ALL FOUR paths exclude script/style content from text matching |
| text-input ('Press Me', input[type=button] value) | ok (text '') | **FAIL** | ok (text '') | ok (text '') | DIVERGENCE — cy matches text content only, never input values; harness wins (value = text on the PW contract) |
| text-nested ('Inner', scoped to wrapper div) | 'Inner'¹ | 'Inner' (count=1) | 'Inner' | 'Inner' | conforms ¹ — pre-fix cyHarness resolved the wrapper ('Outer Inner'): same backend bug |

¹ The aria.ts scan was ANCESTOR-INCLUSIVE: `walkText` pushed every element
whose aggregated text matched, including the query root and every ancestor
of a match — document-root queries resolved html (whole-page textContent)
as the first match, and the scoped nested query resolved the wrapper div.
Both PW paths resolved the deepest span only. 1↔2 disagreement = backend
bug (arbitration rule) → **fixed in aria.ts**, harness now ≡ PW.

### The PW text rule, pinned (probe round 4, 2026-12-17)

`probe/semantics4.spec.ts` discriminated "aggregated text + deepest-only"
from "direct-text-node matching":

- `Save<span>Me</span>` + 'SaveMe' → the div matches (aggregated text is
  tested, not individual text nodes — the aria.ts header claim stands).
- `Outer <span>Inner</span>` + 'Inner' → the span ONLY; the wrapper is
  dropped despite its aggregated text matching.
- `<section>Hello</section> tail` + 'Hello' → section + unrelated button,
  NOT the wrapper. Multiple deepest matches are all returned.

**Rule: case-insensitive substring on whitespace-normalized aggregated
text, returning the DEEPEST matching elements** (an element is dropped
when a descendant matches). The aria.ts header's earlier claim "Playwright
has no smallest-element rule — EVERY matching element is returned" was
half-right and is corrected in the header; the semantics probes that
predate this round never had a matching ancestor+descendant pair, so the
ancestor exclusion went unnoticed.

### The walkText fix (and the propagation trap it exposed)

`walkText` now returns `{text, pushed}` and pushes an element only when
its aggregated text matches AND no descendant was pushed. First fix attempt
returned the element's OWN push status, which failed the suite: a match two
levels down (button under body under html) left body unpushed-and-
unpropagating, so html was still pushed (whole-page first match again).
**Pinned: descendant pushes must propagate through non-matching
intermediate levels** (`pushed = descendantPushed || ownMatch`). The
display:none candidate branch and the input-value branch push against
their own text and return '' to the parent aggregation (unchanged).

### cy.contains notes (native baseline behavior, documented)

- Deepest-only too, and DESCENDANTS ONLY: `cy.get(scope).contains(...)`
  does not treat the subject itself as a candidate (the scoped nested case
  resolved the span, count=1) — unlike the harness/PW scoped-root
  inclusion, which survives as "root is a candidate subject to the
  deepest rule" (a root that merely wraps a match is dropped anyway).
- Strings are case-SENSITIVE; regexes as-given.
- Input values are NOT text; `<script>`/`<style>` content is excluded
  (same as the harness).

### Phase 4 implications

- Ported text queries behave identically on both backends and match the PW
  contract: ci substring by default, `exact` case-sensitive whole-string,
  deepest-match resolution (reads take the first deepest match in document
  order).
- A flow that used to lean on cy.contains's case-SENSITIVITY as a feature
  (rare, but possible) now matches more loosely — scope or use a regex.
- Exact whole-string queries on cy must be written as harness `exact`
  flags, not cy regexes; the two agree.
- Ancestor-inclusive matching is GONE from the harness: a query that used
  to resolve a wrapper (e.g. asserting on a row div via a cell's text)
  now resolves the deepest match — re-scope with `.locator(row)` or
  `filter({hasText})` (hasText still predicates on AGGREGATED subject text,
  ancestor-friendly by design).

## Dimension 4 verdicts (accessible name, settled 2026-12-17)

**No cyNative baseline**: raw cy has no accessible-name engine, and the
ledger method note keeps @testing-library/cypress out of scope. The
dimension compares cyHarness (aria.ts `computeAccessibleName` wiring)
against pwHarness/pwNative (native PW locators). Observation:
`getByRole(role, {name, exact})` + a `data-mark` read resolves to the
first match's identity or fails. Discovery channel: PW via console.log,
cy via `probe-accn.cy.ts` (deliberate-failure payloads — the dimension-2
console.log-suppression pin). `ACCN_CASES` in `matrix.ts`. All green:
Playwright 104/104, Cypress 76/76 (adapter 15 + conformance 61), tsc
clean.

| Case (role + exact name probe) | cyHarness | pwHarness | pwNative | Verdict |
|------|-----------|-----------|----------|---------|
| accn-button-text (button 'Press Send') | accn-button | accn-button | accn-button | conforms |
| accn-input-value (button 'Compute Totals') | accn-value | accn-value | accn-value | conforms — input[type=button/submit] value IS the name |
| accn-label (textbox 'Email address') | accn-label | accn-label | accn-label | conforms — label[for] association feeds the name |
| accn-arialabel (textbox 'Search site') | accn-arialabel | accn-arialabel | accn-arialabel | conforms |
| accn-labelledby (textbox 'Full Name') | accn-labelledby | accn-labelledby | accn-labelledby | conforms — multi-id labelledby concatenates with a space |
| accn-title (textbox 'Hover hint') | accn-title | accn-title | accn-title | conforms — title is the accname last resort on both engines |
| accn-order-aria (textbox 'Aria Label') | accn-order | accn-order | accn-order | conforms — aria-label beats label[for] AND title |
| accn-order-title (textbox 'Title Hint') | fail | fail | fail | conforms — title loses when aria-label exists |
| accn-order-native (textbox 'Native Label') | fail | fail | fail | conforms — native label loses to aria-label |
| accn-hidden-excluded (button 'Save and Delete') | fail | fail | fail | conforms — display:none child excluded from the name |
| accn-hidden-visible (button 'Save') | accn-hidden | accn-hidden | accn-hidden | conforms — the visible part alone is the name |
| accn-prefill-value (textbox 'Prefilled') | fail | fail | fail | conforms — value is NEVER a textbox name |
| accn-prefill-placeholder (textbox 'Type here') | ok¹ | ok | ok | DIVERGENCE FOUND + FIXED¹ — PW counts placeholder as the name last resort; dom-accessibility-api returned '' |

¹ Backend bug (1↔2 disagreement → arbitration rule) → **fixed in aria.ts**:
`accessibleName` falls back to the `placeholder` attribute when
`computeAccessibleName` returns ''. Ordering pinned by probe round 5
(`probe/semantics5.spec.ts`): **label and title BOTH beat placeholder**,
so the fallback only fires with no labelledby/aria-label/label/content/
title — and value never fires it.

### The accessible-name order, pinned (accname spec + PW probes)

aria-labelledby > aria-label > native label (for/wrapping) > content
(hidden subtrees excluded) > title > **placeholder (PW's addition, not in
the accname spec)**; input value never names a textbox. Also pinned:
input[type=submit] maps to role **button** — there is no 'submit' role
(probe R5f/g matched nothing under role 'submit').

### Phase 4 implications

- Role+name queries behave identically on both backends, including the
  placeholder fallback; `exact` is case-sensitive whole-string everywhere.
- getByLabel is a DIFFERENT surface (dimension 5) and does not consult
  placeholder — don't conflate the two when porting.
- Name probes in ported tests should assert on failure CLASS, not message
  (the per-runner wording differs, dimension-1 pin).

## Dimension 5 verdicts (label association, settled 2026-12-17)

**No cyNative baseline** (dimension-4 precedent — raw cy has no
label-association engine). Three paths compared: cyHarness (aria.ts
`labelCandidates`: label[for] map, wrapping labels via `el.labels`,
aria-labelledby refs; ANY associated text matches; any element is a
candidate) vs pwHarness/pwNative (native PW `getByLabel`). Observation:
first-match `data-mark` or failure. Discovery: PW via console.log, cy via
`probe-label.cy.ts`. **Fully conformant — cyHarness ≡ pwHarness ≡
pwNative on all 10 cases; no bug, no fix.** All green: Playwright 124/124,
Cypress 86/86 (adapter 15 + conformance 71), tsc clean.

| Case (getByLabel probe) | cyHarness | pwHarness | pwNative | Verdict |
|------|-----------|-----------|----------|---------|
| label-for ('Project name' exact) | label-for | label-for | label-for | conforms — label[for=id] |
| label-ci ('project NAME') | label-for | label-for | label-for | conforms — ci substring default |
| label-wrap ('City' exact) | label-wrap | label-wrap | label-wrap | conforms — wrapping label |
| label-labelledby ('Country' exact) | label-labelledby | label-labelledby | label-labelledby | conforms — PW's getByLabel DOES consult aria-labelledby |
| label-placeholder ('Not a label') | fail | fail | fail | conforms — placeholder is never a label (dimension 4's fallback belongs to getByRole names only) |
| label-multi-first ('First' exact) | label-multi | label-multi | label-multi | conforms — ANY associated label matches |
| label-multi-concat ('First Second' exact) | fail | fail | fail | conforms — neither engine CONCATENATES multi-label text |
| label-ghost ('Ghost Label') | fail | fail | fail | conforms — label[for] to a nonexistent id matches nothing |
| label-div-labelledby ('Region' exact) | label-div | label-div | label-div | conforms — getByLabel is NOT restricted to form controls (aria-labelledby on a div matches) |
| label-hidden-span ('Visible Secret' exact) | label-hidden-span | label-hidden-span | label-hidden-span | conforms — hidden label text IS part of the association |

### The label-text extraction rule (contrast with dimension 4)

Label association uses **textContent-like** extraction: only script/style
subtrees are skipped; display:none text INSIDE a label still counts
('Visible Secret' resolves). That is deliberately different from
accessible-NAME computation (dimension 4), which excludes hidden content
(accname tree exclusion). Two engines, two rules — both harness and PW
implement both consistently, but ported tests must not assume the accname
rule applies to getByLabel.

### Phase 4 implications

- getByLabel behaves identically on both backends: for/id, wrapping,
  aria-labelledby, any-element candidacy, ANY-label matching (no
  concatenation), ci substring default with `exact` whole-string.
- A ported test that relied on cy-side quirks cannot exist here (no raw-cy
  baseline) — the risk surface is only "did the old code assume accname
  hidden-exclusion for labels?" (answer: no, labels include hidden text).

## Dimension 6 verdicts (role + state, settled 2026-12-17)

**No cyNative baseline** (dimension-4/5 precedent — raw cy has no role
engine). Three paths compared: cyHarness (aria.ts `roleCandidates`:
dom-accessibility-api getRole for implicit/explicit roles, isInaccessible
tree-exclusion filtering, `roleStateMatches` for checked/selected/pressed/
expanded/level) vs pwHarness/pwNative (native PW `getByRole`). Observation:
first-match `data-mark` or failure; `AccnExpectation` shape reused.
Discovery: PW via console.log loop, cy via `probe-role.cy.ts`. **No backend
bug, no fix.** All green: Playwright 154/154, Cypress 101/101 (adapter 15 +
conformance 86), tsc clean. `includeHidden` (cy-only extension) deliberately
not probed.

| Case (getByRole probe) | cyHarness | pwHarness | pwNative | Verdict |
|------|-----------|-----------|----------|---------|
| role-link-anchor (`<a href>`) | role-link-anchor | role-link-anchor | role-link-anchor | conforms |
| role-anchor-nohref (`<a>` w/o href) | fail | fail | fail | conforms — not a link (HTML-AAM) |
| role-div-button (`role="button"` on div) | role-div-button | role-div-button | role-div-button | conforms — explicit role attribute |
| role-radio | role-radio | role-radio | role-radio | conforms — input[type=radio] implicit role |
| role-select-combobox¹ | role-select | role-select | role-select | conforms — single select → combobox |
| role-select-listbox | role-listbox | role-listbox | role-listbox | conforms — select[multiple] → listbox |
| role-heading-level (level:3) | role-h3 | role-h3 | role-h3 | conforms — implicit level from tag |
| role-heading-mismatch (level:2) | fail | fail | fail | conforms — a levelless h3 never satisfies level:2 |
| state-checked-true | state-checked | state-checked | state-checked | conforms — native checkbox checkedness |
| state-unchecked-named | state-unchecked | state-unchecked | state-unchecked | conforms — checked:false + name (unscoped would collide with dim-1 check traps) |
| state-pressed | state-pressed | state-pressed | state-pressed | conforms — aria-pressed |
| state-expanded-false | state-collapsed | state-collapsed | state-collapsed | conforms — aria-expanded |
| state-selected-option¹ | state-opt-a | state-opt-a | state-opt-a | conforms — native option selectedness |
| role-hidden-excluded (display:none) | fail | fail | fail | conforms — ARIA tree exclusion (isInaccessible) |
| role-combobox-multi² | **ok (role-select)** | **fail strict** | **fail strict** | DIVERGENCE — structural read-strictness asymmetry, documented |

¹ DISCOVERY found two fixture collisions, resolved by name-scoping (the
`state-unchecked-named` precedent) rather than pinning noise: (a) the fixture
holds TWO single selects (role-select + state-select), so unscoped
`getByRole('combobox')` is a multi-match — role-select got
`aria-label="Primary select"` and the case queries by that name; (b)
role-select's FIRST option is natively selected by default, so unscoped
`{ selected: true }` also matches it — the case now filters by the option's
name ('Alpha'). Unfiltered, the cy harness resolved the data-mark-less "One"
option (`mark: null` — meaningless arbitration data) while both PW paths
threw strict violations.

² The collisions were real data about READ strictness, so they are pinned
once, explicitly, as `role-combobox-multi`: cyHarness READS resolve FIRST
match (aria.ts scan — the documented read rule), while the PW backend
delegates to native locators, which are STRICT and throw `strict mode
violation`. This is structural, not a backend bug: dimension 1's harness
strict-check guards ACTIONS on every backend, but READS keep the asymmetry
(cy first-match scan vs PW native strictness).

### Phase 4 implications

- Role mapping and state filters (checked/pressed/expanded/selected/level)
  behave identically on both backends; hidden subtrees are excluded from
  candidacy (same tree-exclusion rule as dimension 4's name computation).
- **Multi-match READS must be scoped when porting**: `.first()`/`.nth()`/
  `filter()` — on the cy backend an unscoped read silently takes the first
  match; on the PW backend it throws. Actions are already strict everywhere
  (dimension 1), so the port hazard is reads only.
- Failure-class assertions as usual (dimension-1 pin): the cy harness fails
  with retry-timeout wording, PW with locator-timeout wording.

## Dimension 7 verdicts (set algebra, settled 2026-12-17)

Fixture: `fixture.ts` `#alg-w1`/`#alg-w2` traps (w1 precedes w2 in the DOM);
cases: `matrix.ts` `SET_CASES` (SetExpr DSL, runner-agnostic — each spec
lowers it into its backend locator); observation = bounded nth(i) loop
collecting data-mark in order, first failure = end-of-set. cyNative ABSENT
by design (raw cy has no set engine — dimensions 4–6 precedent).

Discovery (PW loop + `probe-set.cy.ts`): pwHarness ≡ pwNative on all 8
cases. Native PW or()/and() resolve in DOCUMENT order regardless of operand
order; or() DEDUPES; negative nth() is supported (counts from the end,
matching the cy slice). The cy union was LEFT-then-right concatenation →
DIVERGENCE on `set-or-order` (cy `[b1,b2,a1,a2]` vs PW `[a1,a2,b1,b2]`) →
BACKEND BUG. Fix: `environment.ts` `union` sorts the deduped merge by
document position (`compareDocumentPosition`). `intersect` keeps LEFT
order, which is document order for every reachable input once union sorts.

Runner hazard GENERALIZED (`probe-set-hazard.cy.ts`): TWO CONSECUTIVE
awaited harness bridges within a single test stop the runner
("test was stopped") — success-then-success included, independent of
defaultCommandTimeout (T3 @2500 still stopped). The dimension-1 pin
(enqueue everything before the first await) is therefore NOT a happy-path
convention but a hard constraint on multi-bridge tests. Safe shape for the
set probe/conformance loop: `Promise.all` over FlowBuilders — each
`createFlow` executes synchronously during setup, before the first await;
resolves push marks FIFO, the first failing chain rejects the all, partial
marks survive (Promise.all attaches handlers to every chain, so late
rejections are handled).

Fixture follow-on: the adapter race test (`close() re-roots mid-pipeline
and races overlay-first`, expects clicks `['t1-overlay']`) only makes sense
under document-order union — it was reshaped for that semantics but never
re-verified. With the fix the overlay wins the race but the CENTERED
content panel covered the overlay's center (actionability interception).
`cypress/fixture.html` content is now top-anchored so the overlay's center
stays exposed.

### Phase 4 implications

- Harness set semantics now match the PW contract on both backends:
  document order + dedup for unions, negative nth from the end.
- NEVER await two harness bridges in one Cypress test — enqueue all chains
  up front (Promise.all over FlowBuilders) or chain dependent steps inside
  one flow. This applies to Phase 4 ported tests, not just conformance.
- Multi-part `getHarness(a, b)` resolves via or().first() → document order;
  ported races depend on fixture geometry only through click points.

## Dimension 8 verdicts (testId + attribute selectors, settled 2026-12-17)

Fixture: `fixture.ts` `#w8-scope` traps (special test-ids, multi-attribute
button, escaped-quote and escaped-bracket values, self-labelled scope
section); cases: `matrix.ts` `ATTR_CASES` (getByTestId OR CSS-selector
queries, first-match data-mark read). cyNative present for selector queries
only (`cy.get` = browser-native baseline); absent for testId queries (raw cy
has no getByTestId — dimensions 4–6 precedent). cy discovery via
`probe-attr.cy.ts` (one bridge per test — dim-7 pin).

**FULLY CONFORMANT — no fixes, no documented divergences.** All 9 cases
agree on every path:

- getByTestId is PURE STRING EQUALITY on both backends — spaces, quotes,
  brackets and a literal backslash are inert data (PW's native engine does
  not selector-parse the value).
- Quoted attribute values honour `\"` escapes; UNQUOTED values honour `\]`
  — the browser engine (cy harness + cy baseline via querySelectorAll) and
  the PW selector engine agree on both.
- Multi-attribute selectors AND (`[data-w8-a][data-w8-b]`).
- Scoped selectors are DESCENDANTS-ONLY on all four paths: the scoped root
  carrying the attribute itself resolves EMPTY (fail); the unscoped control
  resolves the scope section (ok) — the trap pair proves exclusion
  semantics, not a missing trap.

### Phase 4 implications

- testId values are data, never selectors: a ported query with quotes or
  backslashes in a test-id is safe on every backend.
- CSS selector strings in ported code get browser-engine semantics on cy
  and PW-engine semantics on PW — they agreed on everything this dimension
  probed, but an exotic selector remains a port hazard worth a grep.
- Descendants-only scoping is universal: `scope + [attr]` never resolves
  the scope element itself.

## Progress log

- 2026-12-17: ledger created; matrix sketched, order agreed (actionability
  first). No fixture/matrix/spec files written yet.
- 2026-12-17: dimension 1 BUILT + ARBITRATED. Fixture/matrix/both specs
  landed; discovery run exposed the actionChain multi-match bug (fixed) and
  the raw-failure observation rule (probed, canonical shape adopted). All
  suites green: Playwright 44/44, Cypress 29/29, tsc clean. Scratch added to
  Phase 4 deletion list: `src/conformance/probe-native-fail.cy.ts`
  (excluded from specPattern), `cypress/screenshots/` (now includes
  conformance discovery failures). Next: dimension 2 (visibility) or user
  call.
- 2026-12-17: dimension 1 STRICTNESS FOLLOW-UP settled. User research on
  per-action native strictness exposed the lenient-action gap; probe
  (`probe-lenient.cy.ts`) confirmed 16.6: check=act on ALL, clear=silent
  FIRST-only, dblclick=ok. Harness now enforces its own strict check in
  `actionChain` (fail immediately, post-retry then); click-multi pin flipped,
  check-multi/clear-multi added; conformance cyNative specs reshaped to
  all-synchronous enqueue (post-await enqueue hazard pinned). Suites green:
  Playwright 48/48, Cypress 33/33 (adapter 15 + conformance 18), tsc clean.
  Scratch added to Phase 4 deletion list:
  `src/conformance/probe-lenient.cy.ts` (not in specPattern). Next:
  dimension 2 (visibility).
- 2026-12-17: dimension 2 BUILT + ARBITRATED. Fixture gained 6 visibility
  traps + `window.reveal()`; matrix gained `VISIBILITY_CASES` (boolean
  outcomes, `revealDuringRetry` for the immediacy pin); both specs gained a
  visibility loop (native bridge stays all-synchronous-enqueue; reveal rides
  a plain timer inside a then-callback, never a post-await enqueue).
  Discovery INVERTED the dimension's premise: 16.6 `be.visible`/jQuery
  `:visible` count opacity:0 NOT visible (probe-opacity.cy.ts, reported via
  deliberate failures because runner console.log is suppressed); harness +
  both PW paths count it visible. Verdict: harness wins — PW contract
  (bounding box + visibility, opacity ignored) on all backends; native cy
  stricter. vis-late confirms the immediate-read rule (cyNative alone
  observes the mid-retry reveal). All green: Playwright 60/60, Cypress 45/45
  (adapter 15 + conformance 30), tsc clean. Scratch added to Phase 4
  deletion list: `src/conformance/probe-opacity.cy.ts` (not in specPattern).
  Next: dimension 3 (text match) or user call.
- 2026-12-17: dimension 3 BUILT + ARBITRATED. Fixture gained 8 text traps
  (unique-text buttons, script-subtree, input-value, nested div/span);
  matrix gained `TEXT_CASES` (observation = first-match textContent); both
  specs gained a text loop; cy discovery ran via `probe-text.cy.ts`
  (deliberate-failure payloads — console.log suppression pin reused) and
  the PW rule was pinned by `probe/semantics4.spec.ts` (aggregated text +
  DEEPEST-ONLY). Discovery exposed a real BACKEND BUG: the pre-fix aria.ts
  scan was ancestor-inclusive (document-root queries resolved html/whole-
  page text; the scoped nested query resolved the wrapper). walkText fixed
  to deepest-only — including the propagation trap (descendant pushes must
  pass through non-matching intermediate levels; the first attempt still
  resolved html and the suite caught it). Documented cy divergences
  (harness wins): cy.contains strings are case-SENSITIVE and never match
  input values; cy excludes script/style and normalizes whitespace like
  the harness. All green: Playwright 78/78, Cypress 63/63 (adapter 15 +
  conformance 48), tsc clean. Scratch added to Phase 4 deletion list:
  `src/conformance/probe-text.cy.ts` (not in specPattern),
  `probe/semantics4.spec.ts`, `cypress/screenshots/` (probe + discovery
  failure artifacts). Next: dimension 4 (accessible name) or user call.
- 2026-12-17: dimension 4 BUILT + ARBITRATED. Fixture gained 13 accn
  traps; matrix gained `ACCN_CASES` (3 paths — cyNative ABSENT by design,
  raw cy has no accname engine; observation = getByRole(role,{name}) +
  data-mark read); PW loop in conformance.test.ts, cy loop in
  conformance.cy.ts, cy discovery via `probe-accn.cy.ts`. cyHarness ≡
  pwHarness ≡ pwNative on 12/13 cases; the one divergence is a real
  BACKEND BUG: PW counts the placeholder as a textbox name last resort,
  dom-accessibility-api does not. `probe/semantics5.spec.ts` pinned the
  ordering (label and title both beat placeholder; no 'submit' role —
  input[type=submit] is a button). Fix: aria.ts `accessibleName` falls back
  to the placeholder attribute on an empty computed name. All green:
  Playwright 104/104, Cypress 76/76 (adapter 15 + conformance 61), tsc
  clean. Scratch added to Phase 4 deletion list:
  `src/conformance/probe-accn.cy.ts` (not in specPattern),
  `probe/semantics5.spec.ts`. Next: dimension 5 (label association) or
  user call.
- 2026-12-17: dimension 5 BUILT + ARBITRATED. Fixture gained 10 label
  traps; matrix gained `LABEL_CASES` (3 paths — cyNative absent per
  dimension-4 precedent; AccnExpectation shape reused); PW loop in
  conformance.test.ts, cy loop in conformance.cy.ts, cy discovery via
  `probe-label.cy.ts`. FULLY CONFORMANT: cyHarness ≡ pwHarness ≡ pwNative
  on all 10 cases — no bug, no fix. Pinned facts: PW getByLabel consults
  aria-labelledby (even on non-controls), matches ANY associated label
  (no multi-label concatenation), never consults placeholder, and label
  text extraction is textContent-like (hidden text COUNTS — contrast
  dimension 4's accname hidden-exclusion). All green: Playwright 124/124,
  Cypress 86/86 (adapter 15 + conformance 71), tsc clean. Scratch added
  to Phase 4 deletion list: `src/conformance/probe-label.cy.ts` (not in
  specPattern). Next: dimension 6 (role + state) or user call.
- 2026-12-17: dimension 6 BUILT + ARBITRATED (session crashed mid-dimension
  after fixture traps, ROLE_CASES with 'discovery' placeholders, the PW
  loop and `probe-role.cy.ts` were already in place; the resuming session
  ran discovery on both sides, resolved two fixture collisions by
  name-scoping — role-select got `aria-label="Primary select"`,
  state-selected-option filters by option name — pinned all expectations,
  added `role-combobox-multi` to pin the read-strictness divergence (cy
  first-match vs PW native strict), and wired the cy role loop into
  conformance.cy.ts). NO backend bug, no aria.ts fix: all 14 semantic cases
  cyHarness ≡ pwHarness ≡ pwNative. All green: Playwright 154/154, Cypress
  101/101 (adapter 15 + conformance 86), tsc clean. Scratch added to Phase
  4 deletion list: `src/conformance/probe-role.cy.ts` (not in specPattern).
  Next: dimension 7 (set algebra) or user call.
- 2026-12-17/18: dimension 7 BUILT + ARBITRATED (session crashed mid-discovery
  after fixture traps, SET_CASES and the PW loop landed; the resuming session
  re-ran the rebuilt cy probe and completed the dimension). PW discovery:
  pwHarness ≡ pwNative on all 8 cases; native or()/and() = DOCUMENT order +
  dedup; negative nth supported. cy union LEFT-then-right → BACKEND BUG on
  set-or-order → fixed (union sorts by document position). Hazard
  GENERALIZED via `probe-set-hazard.cy.ts`: two consecutive awaited harness
  bridges in one test stop the runner regardless of outcome/timeout — the
  set loop therefore enqueues all 12 nth chains up front (Promise.all over
  FlowBuilders). Adapter race test (reshaped for document-order semantics
  at 21:31, never re-verified) now passes after re-anchoring the dialog
  content off the overlay's center in `cypress/fixture.html`. All green:
  Playwright 170/170, Cypress 109/109 (adapter 15 + conformance 94), tsc
  clean. Scratch added to Phase 4 deletion list:
  `src/conformance/probe-set.cy.ts`,
  `src/conformance/probe-set-hazard.cy.ts` (not in specPattern),
  `cypress/screenshots/` (stale probe-set failure artifacts). Next:
  dimension 8 (testId / attribute selectors) or user call.
- 2026-12-17: dimension 8 BUILT + ARBITRATED — **PHASE 3 COMPLETE**. Fixture
  gained `#w8-scope` traps; matrix gained `ATTR_CASES` (getByTestId OR
  selector queries; cyNative for selector cases only); PW loop in
  conformance.test.ts, cy loop in conformance.cy.ts (one harness bridge per
  test — dim-7 pin), cy discovery via `probe-attr.cy.ts`. FULLY CONFORMANT
  on all 9 cases × every path: testId = pure equality (quotes/brackets/
  backslash inert), `\"` inside quoted values and unquoted `\]` honoured by
  both CSS engines, multi-attribute AND, scoped selectors descendants-only
  on all four paths. No fixes, no divergences. All green: Playwright
  188/188, Cypress 123/123 (adapter 15 + conformance 108), tsc clean.
  Scratch added to Phase 4 deletion list:
  `src/conformance/probe-attr.cy.ts` (not in specPattern). Next: PHASE 4
  integration (port libs/ui dialog pilot, fill public.ts, delete scratch).
- 2026-12-18: PHASE 4 INTEGRATION STARTED — dialog pilot PORTED.
  libs/ui/src/harness/{radix,link,dialog}.ts now import from
  `@libs/test-experimental` (devDep swapped in libs/ui/package.json). Type
  renames across the port: BaseFilters→HarnessFilters, StringMatcher→
  TextMatch, `hostSelector: HostSelector` → `satisfies HarnessFilters`;
  Dialog.with destructures `predicate.data as DialogOptions` (HarnessFilters
  types only the standard keys; custom options ride through
  normalizeQuery's spread). libs/ui/tsconfig.json aligned to the
  test-experimental pattern (module: preserve + moduleResolution: bundler +
  allowImportingTsExtensions, noEmit) — the inherited base combination
  (nodenext + bundler) is a CONFIG ERROR that broke `-p` builds of both
  libs/ui and e2e before this change. e2e fixtures still ride @libs/test
  (old lib) and were NOT migrated (out of Phase 4 scope); e2e's tsconfig
  conflict left untouched. SCRATCH DELETION DEFERRED BY USER (2026-12-18):
  all probes, probe/semantics4-5, cypress/screenshots/ and tsbuildinfos
  remain on disk — do not re-propose deletion without a new user decision.
  All green: Playwright 188/188, Cypress 123/123 (adapter 15 + conformance
  108), tsc clean (test-experimental + libs/ui).
## 2026-12-18 (session 8) — e2e migration + generator-driver probe

**e2e migrated to @libs/test-experimental** (Phase 4 integration complete):
dep swapped, e2e/tsconfig.json rewritten to the test-experimental pattern
(fixes the base nodenext+bundler conflict), new e2e/src/support/expect.ts
ports `toHave` on public API only (fromLocator → getHarness → host.waitFor;
the old expect.ts subject-unwrapping proxy is obsolete — rootElement is a
raw Locator now). PITFALL: PlaywrightEnvironment.fromPage is NOT polymorphic
(returns a base env, silently dropping subclass methods) — Page.withFixtures
now constructs `new this(page.locator('body'))` directly; `this.visit is not
a function` was the symptom. Verified: tsc clean, live e2e 2/2.
(RESCINDED in session 10: `fromPage` is polymorphic now, so `Page.withFixtures`
just calls `this.fromPage(page)` again.)

**Generator-driver feasibility probe** (scratch: src/cypress/probe-generator
.cy.ts + src/playwright/probe-generator.test.ts; flowView exported from
cypress/environment.ts as scratch; specPattern extended):

Question: can a generator replace the Flow API as the authoring surface?
The generator yields BACKEND async units — FlowBuilders (thenables) on
Playwright, CHAINABLES on Cypress (native-Promise resumption mid-drain
still deadlocks). Driver: `chainable.then(v => resume(gen, v))` recursion —
the P7 shape, but enqueuing commands DURING the drain (the flat executor
never does). Same generator SOURCES run on both runners behind a
backend-neutral GenView interface.

Results (Cypress 16.6 / fixture.html, defaultCommandTimeout 2500):

- a. read-value delivery into gen.next(v): PASS — click → getAttribute
  ('aria-controls') → id-keyed content query → textContent, one bridge.
- b. value-dependent branching mid-drain: PASS — `if (id === 't1')` selects
  a command sequence that did not exist at build time; FIFO order held.
- c. yield* delegation: PASS — sub-generator returning a view composes with
  the parent's subsequent yields (deep then-callback nesting flattens).
- d. failure routing: PASS — never-matching query rejects through the
  onFail listener with the real "Timed out waiting" message (no opaque
  stopped-error).
- e. two SEQUENTIAL runGen bridges in one test: FAIL — dim-7 hazard
  ("test was stopped", runner line 144057) REPRODUCES on the driver shape.
  Known intentional failure, kept as a living pin.
- f. Promise.all over two runGen bridges: PASS — the dim-7 mitigation
  shape carries over to the generator driver.

Typing friction observed: strict mode (TS7057) forces explicit
`Generator<any, R, any>` annotations on every generator — and the any
plumbing is exactly the per-step type-safety loss vs typed read keys
(user is researching yield-type state machines separately).

Usage contract if generators become the public surface: ONE generator
pipeline per test, awaited once at the boundary; compose multi-step flows
via yield* INSIDE the generator; parallel independent flows via Promise.all.

All green after probe: Playwright 192/192 (188 + 4), Cypress 113/114
(108 + 5 passing + 1 known intentional failure), tsc clean.

**Yield-type probe** (scratch: src/core/probe-yield-types.ts, tsc-only):
Q1 `yield* unwrap(unit)` without return annotations infers the per-yield
type (Equals-asserted string | null) ✓. Q2 bare unassigned `yield action();`
does NOT trip TS7057 — the error only fires on CONSUMED (assigned) yields in
unannotated generators, refining the runtime probe's TS7057 observations ✓.
Q3 the REAL FlowBuilder actions resolve to `unknown` today — per-action
threading of FlowBuilder's V parameter is required before `getAttribute`
yields `string | null` (type-only change; read() already threads R the same
way) — GAP. Q4 UnwrapHarness maps generator methods to
`(...args) => Promise<R>`, preserves plain methods ✓. Second GAP: unwrap
must take a structural `Unit<T>` (then(onFulfilled?: (v: T) => unknown)),
not `PromiseLike<T>` — CypressChainable is not structurally a PromiseLike;
FlowBuilder and chainable both satisfy Unit<T>.

**Generator typing implemented** (2026-12-18, session 8): `src/core/unit.ts`
adds the structural `Unit<T>` seam + `unwrap()` (exported from core public).
FlowBuilder action methods now thread V (phantom resolved-value types:
click/fill/… → void, getAttribute/textContent → string | null, isVisible →
boolean, boundingBox → BoundingBox | null, selectOption → string[], until →
boolean; read() threads V = the read value); Harness signatures narrowed to
match. Both probes rewritten: EVERY call site is `yield* unwrap(unit)`,
zero return-type annotations, and real harness instances flow into the
probe GenView with no casts — FlowBuilder and CypressChainable both satisfy
Unit<T> structurally. tsc clean (test-experimental + libs/ui + e2e);
Playwright 192/192; Cypress adapter 15 + conformance 108 + probe 5 passing,
1 known intentional failure (sequential-bridge pin).

## 2026-12-18 (session 9) — Flow goes internal; generator authoring is the public surface

**Redesign (user decisions):** the Flow API comes off the public surface
("opaque to the user"); harness authoring is generators; the public unit
type is `Action<T>`; `yield*` with NO unwrap wrapper; the consumer boundary
awaits drainables. Cypress stays on the old structural-Unit path this pass
(probe first, migrate after).

Implementation:

- `src/core/action.ts` (new): `Action<T>` = `PromiseLike<T>` + one-shot
  `Symbol.iterator` — yields the unit itself once, done-value is the value
  the runner resumed with (the awaited unit's result). `yield* action`
  infers T with zero annotations; `await action` executes.
- `src/core/drain.ts` (new): `Drainable<R>` (thenable AND iterable),
  `UnwrapHarness<H>` mapped type (generator methods mapped to
  `(...) => Drainable<R>`; action methods/fields/`host` pass through),
  `drainable(gen)` (lazy, run-once drain loop; its iterator yields itself so
  `yield*` nesting composes — the outer runner awaits the drainable, which
  drains the inner generator), `wrapHarness` (proxy: generator-method
  results get drained at the call boundary; everything else passes through).
- `flow.ts`: `FlowBuilder implements Action<V>` (+ the one-shot iterator).
  `flow.ts` and `unit.ts` are no longer re-exported from `public.ts` — Flow
  is internal; `unwrap`/`Unit` stay internal-only (Cypress probe).
- `harness.ts`: action methods typed `Action<T>`; `getHarness`/`locatorFor`
  return `UnwrapHarness<T>`.
- `environment.ts`: `getHarness` wraps the constructed harness in
  `wrapHarness`. `createFlow` stays public on the environment (backend +
  internal-test seam) — making it fully protected is a follow-up.
- Probe REWRITE: `playwright/probe-generator.test.ts` now exercises the
  design-example shape — `Dialog` with an eager `trigger` field and
  `*open() { yield* this.trigger.click(); const id = yield*
  this.trigger.getAttribute('aria-controls'); ... }`, a POM awaiting
  `dialog.open()`, value-dependent branching, `yield*` nesting through a
  drainable, real-error surfacing — 4/4 green, no annotations anywhere.
  `core/probe-yield-types.ts` deleted (superseded).
- Internal specs adapted: Flow chaining (`root`/`read`/`return`/
  `returnWith`/`until`/`execute`) is unreachable through `Action<T>` by
  design; playwright adapter/flow tests and cypress adapter.test/.cy now
  build those flows via `env.createFlow(harness.host)` / `this.createFlow()`.
- e2e `toHave` (e2e/src/support/expect.ts): subject widened to
  `Locator | { host: Locator }` — harness proxies accepted; matcher logic
  unchanged.

Finding: **harness queries scope UNDER the host** — a sibling element (the
trigger outside the dialog) needs `documentRoot().getHarness(...)`; the
first probe draft timed out on `dialog-host >> trigger`. Authoring-shape
consequence, not a bug.

e2e tooling note (pre-existing, not from this pass): `pnpm test` with the
default reporters dies silently without a local Kinora on :4000 — the
step-definitions-reporter fetch failure kills the run before any test
reports; `--reporter=list` runs fine.

All green: tsc clean (test-experimental + libs/ui + e2e); Playwright
192/192 (188 + 4 rewritten generator probes); Cypress 128 passing + 1 known
intentional failure (sequential-bridge pin, unchanged); live e2e 2/2
against a temporarily started `pnpm dev` (stopped after).

## 2026-12-18 (session 10) — prefix-free locator recording

**Problem (user):** the runner's traces were polluted with `locator('body')`.
Playwright composes a locator's selector from its ENTIRE chain, so a
`page.locator('body')` root stamps `body >> ` onto every recorded selector,
waiting log and error message. Measured (probe, real run):

| lowered from | recorded selector | recorded log |
| --- | --- | --- |
| body | `body >> [data-slot=button] >> internal:has-text="Save"i` | `waiting for locator('body').locator('[data-slot=button]').filter({ hasText: 'Save' })` |
| page | `[data-slot=button] >> internal:has-text="Save"i` | `waiting for locator('[data-slot=button]').filter({ hasText: 'Save' })` |

Also: `page.locator('body')` ALONE emits no trace event — the pollution is a
property of the lowering ROOT, not of the document env existing.

**Design:** the lowering root becomes an overridable seam.
`HarnessEnvironment.queryRoot(): QueryRoot<E>` defaults to `rootElement`;
`contentQuery`/`resolveQuery`/`hostLocator` now default to `this.queryRoot()`.
`resolveQuery` is the single choke point (`getHarness` → `resolveQuery`;
`hostLocator` is only reached from `resolveQuery`/`contentQuery`), so the whole
document-scoped path follows the seam. Cypress and the core `FakeEnvironment`
inherit the default — byte-identical behaviour.

`PlaywrightEnvironment` splits the two roles: `rootElement` stays the host (so
component scoping is untouched), and a new `scope` (defaulting to `rootElement`)
is what queries lower against. `fromPage` passes the `Page` as scope — Page
already satisfies `QueryRoot<E>`, as core's own comment said. `fromLocator` /
`createEnvironment` keep the narrow default, so `Dialog.title =
this.getHarness(DialogTitle)` still scopes under the host.
`documentRootEnvironment()` is overridden to a page-scoped env, so the
`documentRoot().getHarness(...)` escape hatch is prefix-free too. The existing
`contentQuery` override stays: `filter({has})` re-roots the inner locator, so
component envs must still lower content against the page.

FOOTGUN: a subclass constructor declaring only `(locator)` is still structurally
assignable to the 2-param form, so `new this(body, page)` would silently drop
the scope. e2e's `Page` declares both params; the constraint is documented at
the constructor.

**fromPage made polymorphic** (session 8's pitfall, resolved):
`static fromPage<T extends typeof PlaywrightEnvironment>(this: T, page):
InstanceType<T>`. A `this` RETURN type is not legal in a static member
(TS2526), hence the generic-`this`-parameter form. `Page.withFixtures` is back
to `Object.assign(this.fromPage(fixtures.page), fixtures)`.

**Out of scope by decision:** e2e's `toHave` still re-roots via
`fromLocator(rootElement)`, so `expect(this.rootElement).toHave(...)` assertions
keep the `body >> ` prefix. Visible in the trace as the one remaining
`body` selector; deliberate.

Pinned by `playwright/adapter.test.ts` "document queries lower without a root
prefix" — asserts `String(host)` (the runner's own human-readable form) for a
string host, a text filter, a role host, a nested content filter, a
component-scoped child, and a document-root escape.

All green: tsc clean (libs/test + e2e + libs/ui); Playwright 189/189
(188 + the new pin); Cypress 123/123; live e2e 2/2 — trace action selectors now
record as `internal:role=textbox[name="Email"i]`,
`internal:role=button >> internal:has-text="Sign In"i`.

## 2026-12-18 (session 11) — the environment roots on the Page

**Problem (user):** "I want the playwright harness to root on the page, not a
locator." Session 10 made the lowering root prefix-free but left the
environment *rooted on* `page.locator('body')`: `rootElement` was still a
synthetic body locator, `documentRoot()`/`contentQuery()` had to recover the
page via `this.rootElement.page()`, and the e2e constructor had to be handed
both `(locator, scope)`.

That shape was already broken in the working tree. `login.page.ts` had moved to
`expect(this.page)` — a raw Playwright `Page` — and both e2e scenarios failed:

1. `toHave` did `PlaywrightEnvironment.fromLocator(subject)`, i.e.
   `subject.page()` — a `Page` has no `.page()`:
   `TypeError: this.rootElement.page is not a function`.
2. `expect(this.page).toBeAttached()` — Playwright's own matcher rejects a
   `Page`: `toBeAttached can be only used with Locator object`. (User: "that
   shouldn't be there" — removed.)

**Design: split the root from the host.** `HarnessEnvironment` now takes

```ts
constructor(
  public readonly rootElement?: E,          // the host; absent when document-rooted
  protected readonly root: QueryRoot<E> = rootElement as QueryRoot<E>,
)
```

`queryRoot()` is gone — the seam became a field. Cypress (`super(rootElement)`)
and the core `FakeEnvironment` (no constructor) are unchanged in behaviour:
`root` defaults to the host exactly as `queryRoot()` did.

`PlaywrightEnvironment` becomes `(page: Page, rootElement?: Locator)` →
`super(rootElement, rootElement ?? page)`. So `fromPage(page)` is
document-rooted (`rootElement === undefined`, `root === page`), while
`fromLocator`/`createEnvironment` still narrow `root` to the host — component
scoping (`Dialog.title = this.getHarness(DialogTitle)`) is preserved. The
`scope` constructor param and its subclass-assignability footgun (session 10)
are gone: there is one root, derived, not supplied.

`hostLocator` lost its dead `this.rootElement` placeholder. `replaceNext` was
exactly `locator == null`, so the flag is dropped and the "must have a
hostSelector or …" throw moved ahead of the `text`/`content` branches — which
is where it belongs, since those branches need a narrowed `E`. (The placeholder
was unobservable before too: an object host with only `text`/`content` hit the
throw regardless.)

`documentRoot()` still returns `page.locator('body')`: the conformance suite
drives the full `Queryable` algebra (`and`/`or`/`first`/`last`/`nth`) off it,
and a `Page` carries none of those. It is now an explicit request for a root
*element* rather than an implicit scope.

**expect.** `toHave` no longer assumes a locator subject:

```ts
function environmentFor(subject: unknown): PlaywrightEnvironment {
  if (subject instanceof PlaywrightEnvironment) { …rootElement ? fromLocator : fromPage… }
  return typeof (subject as Locator).page === 'function'
    ? PlaywrightEnvironment.fromLocator(subject as Locator)
    : PlaywrightEnvironment.fromPage(subject as Page);
}
```

A locator (or component env) narrows the root to itself; a `Page` (or
page-rooted env) *is* the document. `unwrapSubject` maps an environment to
`rootElement ?? page`, so `expect(env).toHave(...)` works from either kind.
`PlaywrightEnvironment.page` is public — e2e's `Page.visit()` is now
`this.page.goto(...)`, with no `rootElement` detour.

`public` (not `readonly`) on `page` is load-bearing: e2e's `interface Page
extends BddFixtures` merges with the class, and `BddFixtures['page']` from
`PlaywrightTestArgs` is mutable — a `readonly` member makes the two "not
identical" (TS2320).

All green: tsc clean (libs/test + e2e + libs/ui); Playwright 189/189;
Cypress 123/123; live e2e 2/2. Traces are now completely `body`-free — every
recorded selector and waiting log is prefix-free
(`internal:role=textbox[name="Email"i]`,
`locator('[data-slot=sidebar-content]').filter({ has: getByRole('link')… })`);
the only `body` left in a trace is the `table-body` element in a DOM snapshot.

## 2026-12-18 (session 12) — one root, no proxy

**Problem (user):** session 11 split the root into `rootElement` (the host) and
`root` (the lowering scope), and the Playwright adapter papered over "a Page is
not a Locator" with `getRootLocatorProxy` — a `Proxy` over the page that fell
back to `locator('html')` for members the page lacks. That proxy is unsound:
**47 member names exist on both `Page` and `Locator`** (`click`, `fill`,
`isVisible`, `getAttribute`, …), and `Reflect.has` gives the page priority for
all of them. Correct for the 9 selector members, wrong for the ~41 action/read
members. A policy-based routing fix also fails, because Playwright internals
(`Page.locator` reads `this.mainFrame`) get mis-routed to the html locator.

The flaw was unreachable in production only by accident: `createComponentHarness`
always narrows through `createEnvironment(loweredLocator)`, so **every harness
host is a real Locator** and the page was merely the *lowering* root.

**Design: the first selector is the special case.** Playwright builds a
locator's selector from its whole chain, so the root's first call determines
whether anything is stamped onto the trace. `QueryRoot<E>` is therefore exactly
the nine members `Page` and `Locator` share with identical semantics — extended
here with `getByLabel` and `getByTestId`, which the conformance suite already
drove off `documentRoot()`:

```ts
locator · getByRole · getByText · getByAltText · getByLabel
       · getByPlaceholder · getByTestId · getByTitle
```

`hostLocator` only ever calls those on the root; `and`/`or`/`filter`/`first`/
`last`/`nth` and every action run on *results*. So "the first selector must be a
core selector" is enforced by the type, not by a runtime guard — and a query
that cannot name one throws (message reworded to state the rule; algebra-only
hosts such as `{ nth: 1 }`, or a bare `content` predicate, fail there).

**One field, two type parameters.** The host type and the root type are
genuinely different, so `HarnessEnvironment` carries both — but still exposes a
single `root`:

```ts
abstract class HarnessEnvironment<
  E extends TestLocator<E>,      // the host: always a real element
  R extends QueryRoot<E> = E,    // the scope queries lower from
> {
  constructor(readonly root: R) {}
  abstract createEnvironment(element: E | R): HarnessEnvironment<E, R>;
  abstract documentRoot(): R;
  abstract createFlow(root: E): FlowBuilder<E>;
  abstract action<T>(name: string, host: E, args: unknown[]): Action<T>;
}
```

`R = E` by default, so Cypress and the core `FakeEnvironment` are untouched.
`createEnvironment` accepts either an element or a root scope because both are
valid places to root an environment; `documentRootEnvironment()` is the base
implementation again (session 11's override existed only to unwrap the proxy).
Playwright becomes `HarnessEnvironment<Locator, Locator | Page>`.

`PlaywrightEnvironment` loses the proxy, the `documentRootEnvironment` override
and the public `page` member. `documentRoot()` is now `'page' in this.root ?
this.root.page() : this.root` — a locator root narrows to its page, a page root
already is the document. e2e's `Page.visit()` reads `this.page` from
`BddFixtures`, not from the environment, so dropping `page` costs nothing.

**Supersedes session 10's "out of scope by decision":** `toHave` no longer
re-roots via `fromLocator`, so no `body >> ` prefix survives anywhere.
`ExpectSubject` gains `Page`, because a page-rooted environment now unwraps to
the page itself.

Pinned by `playwright/adapter.test.ts` "the root is the page itself, and a query
with no core selector throws" — `env.root === page`, `env.documentRoot() ===
page` from both a page root and a narrowed root, and two throwing shapes.

All green: tsc clean (libs/test + e2e + libs/ui); Playwright 191/191
(190 + the new pin); Cypress 123/123; live e2e 2/2.

## 2026-12-18 (session 12, follow-up) — cy.press viability probe

probe-press.cy.ts (disposable, deleted after this entry) settled whether a
keyboard-press action can be lowered onto the Cypress backend. Findings
(Cypress 16.6 / Electron 150, headless, `cypress run`; data captured via the
deliberate-failure message — console.log stays suppressed):

- `cy.press(key)` works headless and dispatches **trusted** events
  (`event.isTrusted === true`). A bare `cy.press('Escape')` with nothing
  focused delivers to `document.body` (target.id `''`), and a document-level
  capture listener fires.
- `cy.get(sel).focus().press(key)` delivers the key **to the focused
  element** (target id = the focused element).
- `'a'` maps to key `'a'`; `'Space'` maps to key `' '` (Cypress's own key
  table — a lowering should pass harness key names through verbatim and let
  Cypress translate).
- **Then-callback shape is queue-safe**: building `focus().press(...)` inside
  a `then` callback that RETURNS a chainable (the actionChain P7 shape) runs
  in order and delivers correctly (probes 4/5).
- Non-focusable subject: `cy.focus()` on a plain div would throw
  `focus.invalid_element`, so the lowering must **skip focus for non-form
  elements** and press with nothing focused (falls back to body delivery).
- Unsupported keys fail at **enqueue time** with a clean runner error:
  "`F1` is not supported by `cy.press()`." (CypressError, not opaque) — no
  custom error handling needed for that case.

Verdict: a `press` action lowers cleanly onto the Cypress backend.

All green after cleanup: Cypress 123/123; probe file + screenshots removed.

## 2026-12-18 (session 12, follow-up) — press shipped as a PAGE-LEVEL action

The probe above scoped `press` to the harness subject (focus-then-press). The
shipped design rejects that: **`press` is not a locator action.** It lives on
`Harness.press(key)` and routes through a new `HarnessEnvironment.keyboardPress`
seam — the caller owns focus, the harness only offers the convenience.

- Playwright: `page.keyboard.press(key)`, no flow recorded.
- Cypress: top-level `cy.press(key)` through `CypressRuntime.press`. The
  focus-then-press lowering is gone (`isFocusableElement` and the bare-press
  fallback deleted), so the probe's "skip focus for non-form elements" guidance
  no longer applies.
- **Type pin:** declaring `press` on `CypressChainable` — required OR optional —
  breaks structural assignability of a real `Cypress.Chainable` to it
  (TS2322 "Type 'Chainable<JQuery<Node>>' is not assignable to type
  'CypressChainable<any>'", detail collapsed through `then(...).should` into
  `Type '(subject: unknown) => unknown' is not assignable to type '"be.a"'`).
  Reproduced in a 16-line standalone file; the same file compiles clean with the
  member removed. Keep `press` on `CypressRuntime` only.
- `promiseAction` (core/action.ts) wraps an already-running native Promise into
  an `Action<T>` for seam operations with nothing to record.

All green: Playwright 194/194, Cypress 123/123, `tsc -p libs/test --noEmit` clean.

## 2026-12-18 (session 13) — normalized key vocabulary

`press(key: string)` passed the key verbatim to each runner, so the two
backends applied different key tables and could diverge silently (`F1` is the
known one). Vocabulary now lives in `core/keys.ts`, baselined on Playwright:
`Key = NamedKey | (string & {})` (autocomplete + editor checking, with a
runtime-validated escape hatch), `parseKey` → `ParsedKey { modifiers, key }`,
and `UnsupportedKeyError` for bad input. The seam takes `ParsedKey`, so no
unvalidated string reaches a runner.

Probed both backends' real tables (throwaway specs, deleted; results captured
through deliberate failures because Cypress suppresses `console.log` under
`cypress run`):

- **Playwright** accepts every candidate, including `Space` (not `' '`),
  `F1`–`F12`, `Home`/`End`/`PageUp`/`PageDown`/`Insert`, single characters,
  and the combinations `Control+a`, `Shift+Tab`, `Control+Shift+a`,
  `Control++`. Mapping is therefore re-serialization
  (`[...modifiers, key].join('+')`), not a table.
- **Cypress 16.6** accepts exactly 15 names — `Escape`, `Enter`, `Tab`,
  `Backspace`, `Delete`, `Insert`, `Home`, `End`, `PageUp`, `PageDown`, the
  four arrows and `Space` — plus any single character. It **rejects** `F1`–
  `F12`, bare modifiers (`ShiftLeft`, `ControlOrMeta`) and every combination
  (`Control+a`, `Shift+Tab`, `Control+Shift+a`, `Control++`) with
  "`X` is not supported by `cy.press()`." There is no `cy.keyboard.down/up`,
  so a combination is unreachable, not merely untransposed: `CYPRESS_KEYS` is
  a capability allowlist, and the mapper throws `UnsupportedKeyError` naming
  the gap and the press-in-sequence workaround. Mapping is identity.
- `ControlOrMeta` and `ShiftLeft` are excluded from `NamedKey` entirely: they
  are platform/physical-key specific and Cypress could never map them.
- Validation is **synchronous, before any enqueue** on both backends — on
  Cypress a command that fails mid-chain kills the queue and the runner masks
  the real error behind "test was stopped".

### Runner guard: awaiting a page-level press

`await harness.press('Escape')` in a Cypress test body tripped
`miscellaneous.command_returned_promise_and_commands` ("the command that
returned the promise was `cy.visit()`, the command invoked inside the promise
was `cy.press()`") in the bridged shapes tried: bare `cy.press` and
`wrap(null).then(...)`.

**Generator-authored harnesses are broken on this backend.** *(Superseded by
session 14 below — the guard was `cy.wrap()`-ing a thenable, and the
`CypressUnit.terminal` fix direction was wrong: it broke both rejection
paths.)* Four probe shapes
— a single generator method, a generator returning a harness, two awaited
harness actions, and `yield*` delegation between two harnesses — all failed
with the same guard, naming `cy.wrap()` as the command invoked inside
`cy.visit()`'s promise. The cause is `bridgeDrain` handing the test body a
native `Promise` whose executor enqueued commands. No committed spec exercises
the pump, so it has never been green; it is independent of `press` (the diff
does not touch the drain path). Fix direction: make the pump await the
chainable itself, the `CypressUnit.terminal` shape. Until then, author
Cypress harness actions as flow chains.

Bisected shapes:

| Shape | Result |
| --- | --- |
| `await cy.press('Escape')` (chainable awaited directly) | pass |
| `await cy.root().then(() => cy.press('Escape'))` | pass |
| the same chain bridged through a native `Promise` | **fail** — "test was stopped" |
| `CypressUnit.terminal` (chain anchored on `root()`, `then` returns the chainable's own thenable) | pass |

So the unit that represents a single terminal command must hand back the
**chainable's** thenable, not a bridged native Promise, and the chain must be
anchored on `root()` first. `CypressUnit.terminal(runtime, build)` is that
shape; `keyboardPress` uses it. Flow/action units keep the native bridge.

All green: Playwright 203/203, Cypress 124/124, `tsc -p libs/test --noEmit`
clean.

## 2026-12-18 (session 14) — generator drains work on Cypress

Supersedes session 13's "Generator-authored harnesses are broken on this
backend" and its `CypressUnit.terminal` fix direction.

**Cause of the guard.** The pump was `cy.wrap()`-ing yielded thenables. A
`FlowBuilder` and a `CypressUnit` are promise-native, not chainables, so a
yielded one became a command whose subject was a Promise; once the pump
enqueued the next command from its resolution the runner reported
`command_returned_promise_and_commands` naming `cy.wrap()`. The same shape
hit a generator's RETURN value (`return this.getAttribute(...)`).

**Fix** (`src/cypress/environment.ts`):

- `CYPRESS_CHAINABLE` symbol + `CypressUnit[Symbol.for]` accessor: a unit
  hands the pump its OWN chainable instead of being wrapped.
- `nativeChainable(runtime, value)`: the yielded value as queue-land, or
  `null` when it is a plain value that has to be wrapped. Chainables pass
  through; a `CypressUnit` exposes its chainable; a core `FlowBuilder` is
  compiled by `compileFlowChain`. Both the yielded value and the generator's
  done value go through it.
- `createCypressFlowExecutor` split: the Promise wrapper (for `execute()`)
  is now thin, and `compileFlowChain(runtime, steps, rootLocator, reads)`
  is exported so a drain links a flow into its own queue. Needed `steps` /
  `rootLocator` on `FlowBuilder` as public readonly (core change).
- `bridgeDrain` keeps the `runtime.onFail` bridge — load-bearing: after a
  command failure Cypress skips later commands, so a chain-only rejection
  path hangs.

**Rejected direction:** the `CypressUnit.terminal` shape (test as "EXPERIMENT
C") was tried and is worse — 3 passing / 4 failing, because dropping the
`onFail` bridge breaks both rejection paths (a thrown error resolved as
`undefined`, a failing command timed out). A macrotask-settle variant
("EXPERIMENT D") did not change the outcome: the failure is not timing.

**Remaining limit — one bridge per test**, pinned against 16.6 with
harness-free probes (`cy.get(...).then(resolve)` inside `new Promise`, no
lib code):

| Shape | Result |
| --- | --- |
| TA — pure awaits only, no bridge | pass |
| T0 / TB — one bridge, optionally followed by a pure await and a plain command | pass |
| T1/T2/TC — a second bridge, whether enqueued directly or from inside `cy.then` | **fail** — "Cypress test was stopped while running this command." |

So a Cypress test body may await at most ONE drainable. Everything else
composes into that one generator: nested `yield*` is INLINED into the same
chain (this is what makes the dim-7 dodge — pushing a nested drainable's
generator onto a stack instead of bridging it — load-bearing). Plain
`cy.*` commands and pure awaits between drains are unaffected.

**Async generators are rejected at the type level** (no runtime check). Both
pumps drive a SYNC generator with `next()`, so an `async function*` is
undrainable on either backend: `await` in a sync generator body is a syntax
error, and `async function*` compiles but reproduces this session's guard
(`next()` returns a Promise, the pump `cy.wrap()`s it). `UnwrapHarness` maps
such a method to a non-callable `AsyncHarnessGeneratorMethod`, so the call
site fails with "This expression is not callable"; asserted in
`src/core/drain.types.ts`.

**Committed coverage** (`src/cypress/adapter.cy.ts`, "generator drains"):
single generator drain resumed to its value, nested `yield*` delegation
inlined, and a thrown error rejecting the drain.

All green: Playwright 203/203, Cypress 127/127, `tsc -p libs/test --noEmit`
clean.
