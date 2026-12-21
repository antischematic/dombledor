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
| 9 | Absence tolerance | the harness host is not a query command, so Cypress's absence-tolerant chainer suppression has to be reproduced deliberately; the set is ENUMERATED, so parity has to be pinned or it silently widens | **arbitrated 2026-12-21** — conformant, CYPRESS-ONLY (no PW counterpart); see verdicts below |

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
| click-multi | fail `can only be called on a single element` | **fail** `can only be called on a single element` | fail `strict mode violation` | fail `strict mode violation` | cyHarness ≡ cyNative — the native command decides (2026-12-21 reversal); DIVERGENCE from Playwright |
| check-multi | ok — acts on **ALL** | ok — acts on **ALL** (probe: both checked) | fail `strict mode violation` | fail `strict mode violation` | cyHarness ≡ cyNative — native lenient, inherited; DIVERGENCE from Playwright |
| clear-multi | ok — **FIRST only** | ok — but **FIRST only** (probe: `["", "b"]`, no error!) | fail `strict mode violation` | fail `strict mode violation` | cyHarness ≡ cyNative — native first-only quirk, inherited; DIVERGENCE from Playwright |

### Strictness follow-up (settled 2026-12-17 — SUPERSEDED 2026-12-21, see below)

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
chaining `.should('have.length', 1)` first. ~~None are needed inside the
harness — the strict check guarantees a single match before the lenient
native command runs.~~ **No longer true: the harness no longer checks
strictness (2026-12-21), so these escape hatches apply to harness-authored
actions too.**

Matrix pins updated: `click-multi` cyHarness flips ok → fail; new
`check-multi`/`clear-multi` cases (cyNative pinned ok from the probe).

### Strictness reversal (2026-12-21)

**The harness enforces NO strictness. The query yields the whole match set
and the native Cypress command decides.** `actionChain` no longer throws; it
hands the full `box.found` to the command. cyHarness now equals cyNative on
all three multi cases — `click-multi` fails with the runner's own
`can only be called on a single element`, `check-multi` acts on ALL,
`clear-multi` acts on FIRST only. That last one is a real quirk of native
Cypress (documented lenient, implemented first-only) and is inherited rather
than papered over.

Why the reversal: the 2026-12-17 decision optimised for agreement with
Playwright; the agreed contract is agreement with **Cypress**. A harness that
imposes its own strictness is a third behaviour neither native path has, and
it hides the lenient natives' actual semantics behind a uniform error.

The blocker was the subject shape. `cy.wrap([...elements])` reaches chai as a
**plain Array**, not a jQuery collection — probed 2026-12-21:
`cy.wrap([el, el]).should('have.attr', …)` fails with *"You attempted to make
a chai-jQuery assertion on an object that is neither a DOM object or a
jQuery object"*, and `cy.wrap([el, el]).should('not.exist')` reports
`expected [ Array(2) ]`. So the whole match set cannot be handed over with
`cy.wrap`.

Fix: a new `CypressRuntime.jquery(elements)` seam member, implemented in
`fromGlobalCy` as `cy.wrap(Cypress.$(elements))`. `Cypress.$` is the runner's
own jQuery (3.7.1 on Cypress 16.6) — a global, not a `cy` member — and
`Cypress.$([el, el])` is a real collection: `should('have.attr', …)` and
`should('exist')` pass, `Cypress.$([el]).click()` passes, and
`Cypress.$([el, el]).click()` reproduces the native single-element error
byte-for-byte. `Cypress.$([]).should('not.exist')` also passes, so the shape
is safe on the empty path — though `produce` throws on empty before
`actionChain` ever reaches it.

**Divergence from Playwright, recorded deliberately:** the Playwright adapter
keeps harness-enforced strict mode (a multi-match action raises
`strict mode violation` whatever the command — `src/playwright/adapter.test.ts`
pins it). The two adapters therefore disagree on multi-match actions:
Playwright always fails, Cypress defers to the command. Core is untouched;
`hostSelector`, `HarnessFilters` and the `TestLocator` contract are unchanged.

READS stay first-match on both adapters: the Promise-returning forms return a
single value, so widening them would change the core API shape. Native cy is
silent there too — it yields the whole set and lets the assertion pick.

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
  work needed.
- Multi-match ACTIONS now behave as native Cypress does, which differs by
  backend AND by command: on Cypress the command decides (click/type/select/
  trigger fail `can only be called on a single element`; check acts on ALL;
  clear acts on FIRST only), while on Playwright the harness raises a
  strict-mode violation whatever the command. Ported tests must assert on
  failure CLASS, not message, and must not assume one multi-match error
  shape across the two adapters.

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

## Dimension 9 verdicts (absence tolerance, settled 2026-12-21)

Fixture: **unchanged** — the host is `ABSENCE_SELECTOR` (`[data-absent]`),
which `conformance.html` never renders, so absence is a property of the case,
not of a trap. Cases: `matrix.ts` `ABSENCE_CASES` (seven chainer names
forwarded verbatim to a harness host and to `cy.get(ABSENCE_SELECTOR)`).
Spec: `conformance.cy.ts` only — **CYPRESS-ONLY, the one dimension with no
Playwright mirror.** The mechanism is chai-jQuery's subject handling, which
has no PW counterpart; only `cyHarness`/`cyNative` are declared (dimension
8's `attrFail(null)` precedent for an absent path).

**CONFORMANT — no fixes, no documented divergences.** All 14 observations
agree. `defaultCommandTimeout: 2500`.

| Case | assertion | cyHarness | cyNative | Verdict |
|------|-----------|-----------|----------|---------|
| absence-not-exist | `not.exist` | pass @23ms | pass @34ms | conforms |
| absence-not-exists | `not.exists` | pass | pass | conforms |
| absence-not-be-empty | `not.be.empty` | pass | pass | conforms |
| absence-not-empty | `not.empty` | pass | pass | conforms |
| absence-not-have-length | `not.have.length`, 1 | pass @25ms | pass @21ms | conforms |
| absence-not-length | `not.length`, 1 | pass @25ms | pass @21ms | conforms |
| **absence-not-be-visible-control** | `not.be.visible` | **fail @2522ms** `Timed out` | **fail @2520ms** `Timed out` | **control — the set is enumerated** |

### Why the harness needs this dimension at all

A harness host is **not a query command**. Cypress suppresses the "element
could not be found" timeout for a short list of absence assertions and
resolves an EMPTY subject; the harness's scan instead *throws* when nothing
matches, so the assertion never reaches a subject and would time out on every
one of the six. `ABSENCE_TOLERANT` (environment.ts:220-227) reproduces the
list deliberately: `hostChainOrEmpty()` resolves ONE immediate scan to
`runtime.jquery(box.found ?? [])` — an empty **jQuery collection**, the only
subject chai-jQuery accepts (decision 14: `cy.wrap([el, el])` reaches chai as
a plain array and is rejected for every assertion but existence).

Session 25's four-state sweep already established the six names are
outcome-equivalent across DOM states; this dimension pins the **parity** in
the conformance matrix so a future edit to the set cannot silently widen it.

### The control is the load-bearing case

`not.be.visible` is a real Cypress chainer that is **not** in
`ABSENCE_TOLERANT`, so both paths keep the strict, retrying query and time out
at the full 2500ms — 100× the tolerated names. If it ever passes as `ok`, the
set has widened to "any `not`", which is exactly the regression the
enumeration exists to prevent. The same guard is pinned at the adapter level
by `adapter.cy.ts`'s `keeps a non-listed \`not\` on the strict chain`.

### Phase 4 implications

- Ported code that asserts absence through a harness gets the SAME semantics
  as `cy.get(sel).should('not.exist')` on Cypress — but **only for the six
  names**. A `not.have.attr` / `not.be.visible` / `not.contain` absence
  assertion times out on a harness host where the native query would too, so
  the behaviour matches; what does NOT match is the *reason* (harness: the
  scan threw; native: the query timed out).
- **There is no Playwright equivalent.** `expect(harness).not.toExist()` is a
  PW assertion on a locator, and PW locators re-query on every action, so
  absence is already the default. A ported absence assertion therefore needs
  no adapter-specific handling on PW — but the *strictness* divergence from
  dimension 1 (harness acts on FIRST match, PW is strict) still applies.
- The string form only. `harness.should($el => …)` and `harness.not().should('exist')`
  keep the strict chain and time out on an absent host (pinned by
  `adapter.cy.ts`; environment.ts:217-218 documents the limitation).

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
`documentRootLoader()` is overridden to a page-scoped env, so the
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
valid places to root an environment; `documentRootLoader()` is the base
implementation again (session 11's override existed only to unwrap the proxy).
Playwright becomes `HarnessEnvironment<Locator, Locator | Page>`.

`PlaywrightEnvironment` loses the proxy, the `documentRootLoader` override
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

## 2026-12-21 (session 15) — HarnessLoader interface (core only)

**Goal:** give the harness system a consumer-facing loader type mirroring
@angular/cdk's `HarnessLoader`, with `HarnessEnvironment` as its first
implementation. Adapter integrations explicitly deferred.

**New:** `src/core/loader.ts` — `HarnessLoader<E extends TestLocator<E>,
R extends QueryRoot<E> = E>` with exactly four members: `root: R`,
`documentRootLoader()`, `getHarness(...query)`, `locatorFor(...query)`.
`HarnessEnvironment` gains `implements HarnessLoader<E, R>` (no subclass
changes — Playwright, Cypress and the test fakes inherit it); exported via
`src/core/public.ts`.

**CDK audit** (angular.dev API, confirmed this session): the real surface is
`getChildLoader`, `getAllChildLoaders`, `getHarness`, `getHarnessOrNull`,
`getHarnessAtIndex`, `getAllHarnesses`, `countHarnesses`, `hasHarness`.
The strict single-element contract (Playwright strict-locator semantics:
zero matches fail, many matches fail) drives the omissions:

- **Omitted, set-shaped:** `getAllHarnesses`, `countHarnesses` — "all matching
  elements" has no waitable endpoint; a resolved locator can gain matches
  later, and nothing in the model defines "settled". (Waiting for a KNOWN
  count would be feasible, but the count is unknowable before settling.)
  `hasHarness`, `getHarnessOrNull` — absence is the default state of an
  unrendered page, so they answer too early or need an arbitrary settle
  time, and they launder the multi-match state into a lenient answer.
  `getAllChildLoaders` — the list-shaped twin of `getAllHarnesses`.
- **Omitted, though single-element-safe:** `getChildLoader`,
  `getHarnessAtIndex` — core needs neither yet (a scoped child loader is what
  `getHarness` hands a composed harness; nth-element access is the locator
  algebra's `.nth(i)`). Flagged as adapter-phase candidates; adding
  `getChildLoader` later would not touch the contract.

**Decisions pinned:**

- The interface is **synchronous** (CDK's is Promise-based): queries build
  locators lazily; resolution/waiting happens at the await/yield boundary.
- The document escape hatch is named `documentRootLoader()`, matching
  the environment — the bare `documentRoot()` name is taken by the abstract
  backend seam that returns a raw root (`Page` on Playwright).
- `loader.ts` ↔ `environment.ts` is a **type-only cycle** (the loader needs
  `QueryRoot`, the environment needs `HarnessLoader`); both imports are
  `import type`, erased at runtime, safe under esbuild/Playwright transpile.
- Stale-reference note: this LEDGER's session-14 text mentions
  `src/core/drain.types.ts` / `UnwrapHarness` and "Playwright 203/203" —
  neither exists in this extracted repo (drain.ts has no type-level async
  rejection; the suite is 32 tests). References from the source repo; treat
  as outdated.

**Verification:** `pnpm dlx --package=typescript@5.9 tsc --noEmit --strict`
(explicit flags — the repo's tsconfig extends a missing
`../../tsconfig.base.json`, an extraction artifact) over
`src/core/*.ts src/playwright/*.ts src/cypress/*.ts`: clean.
`pnpm exec playwright test`: **32 passed**. Cypress not run — the change is
type-level plus a new leaf module; no runtime behavior changed.

## 2026-12-21 (session 16) — Cypress loader + `getChildLoader`

Scope (user chose "Both" when asked): (a) a Cypress loader factory so specs
stop hand-wiring the global `cy` into `CypressRuntime`, and (b) add
`getChildLoader` to the core `HarnessLoader` interface — the adapter-phase
candidate flagged in session 15 — wired for Cypress.

**Core (`src/core/loader.ts`, `src/core/environment.ts`):**

- `getChildLoader<T extends HarnessLike>(query: HarnessQuery<T>):
  HarnessLoader<E, R>` added to the interface and implemented as
  `resolveQuery(query)` + `createEnvironment(locator)`. This REVERSES the
  session-15 omission of `getChildLoader` (it was omitted as "safe but
  unneeded", not as unwaitable — the strict contract is untouched).
  `getHarnessAtIndex` remains omitted: `.nth(i)` covers it.
- **Single query, not a race:** scoping names one element; racing candidates
  belongs to `getHarness`'s `or().first()`.
- **Synchronous and lazy:** `resolveQuery` only records ops/locators; the
  child's first query pays the wait, on whatever backend runs it.
- `getChildLoader` children keep `documentRootLoader()` — the escape
  hatch composes with scoping.

**Cypress (`src/cypress/environment.ts`, `src/cypress/adapter.cy.ts`):**

- New `CypressGlobal` interface: the subset of the global `cy` a spec must
  supply (`root`, `wrap`, `on('fail', …)`, `press`). Note the event name —
  `on(event, listener)` rather than `onFail`.
- New `static fromGlobalCy(cy: CypressGlobal): CypressEnvironment` — wires
  the global `cy` into the existing `fromCy`/`CypressRuntime` seam, fail
  listener included (the read bridges reject through it).
- **Returns the concrete class, not `HarnessLoader`.** The adapter spec's
  test bodies legitimately call `env.createFlow(...)` — a backend seam the
  loader interface hides — so a `HarnessLoader` return type broke the spec
  (TS2339 ×7). Consistent with `fromCy`/`fromPage` returning concrete
  classes; the loader surface is structural, so consumers annotate
  `const loader: HarnessLoader<CypressLocator> = …` to consume only that.
- `useEnv()` in the adapter spec collapsed from ~15 lines of hand-wiring to
  `return CypressEnvironment.fromGlobalCy(cy);`; the spec no longer imports
  `CypressRuntime`.

**Tests:** `src/cypress/adapter.test.ts` +1 (fromGlobalCy wiring: fail
listener registered through `on('fail', …)`, `press` passthrough, consumer
shape typed as `HarnessLoader<CypressLocator>`); `src/core/lowering.test.ts`
+3 (child rooted at the resolved host; child queries scope under it; child
keeps the document escape hatch).

**Environment fixes required to run Cypress at all (pre-existing, unrelated
to the loader work):**

1. `typescript` was not a dependency — Cypress failed BOTH specs at 0ms in
   preprocessing ("You are attempting to run a TypeScript file, but do not
   have TypeScript installed"), including the untouched
   `conformance.cy.ts`. Added `typescript@5.9.3` as a devDependency.
2. `tsconfig.json` extended a missing `../../tsconfig.base.json` (the
   session-15 extraction artifact). Cypress parses the project tsconfig at
   startup and crashed on it; the `extends` line was removed (all needed
   compilerOptions were already inline). This supersedes session-15's
   "keep the broken extends" posture — it blocked the suite.
3. tsconfig had no `target` (defaults below es2015 → TS2802 iterator errors
   under project-config tsc, though explicit-flag checks passed). Added
   `"target": "es2022"` to match `lib`.

**Verification:** `pnpm exec tsc --noEmit` (project config, now
self-contained): clean. `pnpm exec cypress run`: **128 passed** (adapter
20, conformance 108). `pnpm exec playwright test`: **210 passed**.

**Postscript (same session, user request):** devDependency `typescript`
upgraded 5.9.3 → **7.1.2** (npm `latest`; installed as 7.1). All three
suites re-verified green on 7.1.2: tsc clean, Cypress 128/128 (Cypress
16.6's webpack preprocessor consumes the `typescript` package API and
works with the 7.x line), Playwright 210/210.
Playwright-count note: session 15 recorded 32 passed; every run since
reported 210 (config trivial, `testDir: ./src`, no test files added since)
— discrepancy unresolved, current verified state is 210/210.

## 2026-12-21 (session 17) — `getHarnessAtIndex`

User request: implement `getHarnessAtIndex`. This REVERSES the session-15/16
omission — which was "safe but unneeded (`.nth(i)` covers it)", NOT
unwaitable: the index pins exactly one element among the query's matches
(strict contract holds) and the wait is well-defined — nth waits for a known
count. `loader.ts`'s header now groups getChildLoader + getHarnessAtIndex as
the two included single-element-safe members.

**Design:**

- Signature follows CDK's argument order, in our synchronous style:
  `getHarnessAtIndex<T>(index: number, query: HarnessQuery<T>): HarnessFor<T>`.
- **Single query**, like `getChildLoader` — racing candidates stays in
  `getHarness`'s `or().first()`. No variadic/race form.
- Implementation is thin: `resolveQuery(query)` then `locator.nth(index)`
  through the existing Queryable algebra (`nth` is already in the
  `TestLocator` contract and implemented by Fake/Cypress/Playwright
  locators), then the usual `createComponentHarness` + `wrap`.

**Tests:** `src/core/lowering.test.ts` +2 — string host with filter pins
`[…, {op:'nth', index:1}]`; object host (role) pins
`[{getByRole dialog}, {nth 0}]`. Conformance suite has no loader coverage
(no getHarness/HarnessLoader references), so no conformance changes.

**Verification:** `pnpm exec tsc --noEmit`: clean (TS 7.1.2).
`pnpm exec playwright test`: **212 passed** (210 + 2 new).
`pnpm exec cypress run`: **128 passed** (unchanged — no loader-member
behavior changed for existing specs).

## 2026-12-21 (session 18) — document escape hatch removed from the loader surface

User: "The escape hatch isn't needed. Clean it up." Scope confirmed via
question: **interface member only**. `HarnessLoader.documentRootLoader()`
is gone; the loader surface no longer offers a document hop.

**Kept deliberately:** `HarnessEnvironment.documentRootLoader()` and
`Harness.documentRoot()` (protected) — harness bodies legitimately need the
document scope (a harness fetched inside a harness is re-rooted, so nested
fetches of document-level parts go through `this.documentRoot()`; see
`src/playwright/adapter.test.ts` fixtures). Concrete-typed `env` in specs
still calls the environment method. Removing the whole mechanism would have
required rewriting those fixtures/specs.

**Tests:** `src/core/lowering.test.ts` lost 'getChildLoader children keep the
document escape hatch' (it typed the child as `HarnessLoader`). No other
test changed.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **211 passed** (the session-17 count of 212
minus the removed hatch test). `pnpm exec cypress run`: **128 passed**
(adapter 20, conformance 108).

## Session 19 — 2026-12-21 — real-DOM tests for getChildLoader + getHarnessAtIndex

User: "Please add real tests for the new loader methods." Existing coverage
was op-recording only (`lowering.test.ts`, FakeLocator). Added browser-DOM
tests against the real adapters:

- `src/playwright/adapter.test.ts` (+3): getHarnessAtIndex pins
  dup1/dup2 among real duplicates and index 0 survives a text filter;
  a build-before-append harness resolves lazily once the dialog's Submit
  button exists at index 6; getChildLoader built pre-dialog scopes
  DialogTitle/ButtonPart queries under the dialog host (document scope
  would be a strict violation).
- `src/cypress/adapter.cy.ts` (+3): getHarnessAtIndex reads index 1 =
  dup1 in one pipeline; index 4 waits out the fixture's 500ms late-appended
  button; getChildLoader(DialogPart) + getHarness(ButtonPart) resolves
  Submit through a single click→root→read pipeline (one-pipeline-per-test
  constraint respected).

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed** (211 + 3).
`pnpm exec cypress run`: **131 passed** (adapter 23, conformance 108).

## Session 20 — 2026-12-21 — `createFlow` out of the Cypress test bodies

User: "Can we get rid of `createFlow` from the cypress adapter tests? The
tests should exercise the real test authoring surface, which is just native
cypress commands and harnesses." `createFlow` now appears in
`adapter.cy.ts` only inside harness methods (`this.createFlow()` in
TriggerPart/DialogPart); test bodies await harness flows/drains, native
`cy.*` commands, or `cy.window()` assertions only.

### Queue-reordering race (root cause, pinned 2026-12-21)

Three tests failed after the rewrite because they did
`cy.get('#t1').click()` (native) then awaited a harness read of the
dialog. Command-trace probes (`command:start`/`cy:command:enqueued`)
showed the bridge's cy commands executing BEFORE the natively-enqueued
ones — order is non-deterministic between runs. The bridge's scan
captures its subject pre-click, so retry scans re-run against the frozen
pre-click view: the dialog and the 500ms-late button stay invisible to
the scan even across a 1.5s wait and full retry budgets, while the same
DOM is visible to native commands. Even an INERT native click (no DOM
mutation) poisons subsequent native `then` callbacks when a bridge
follows. Unresolved (recorded, not chased): the exact mechanism of the
reordering; and a secondary anomaly where the bridge element's
`ownerDocument.defaultView` never carries markers set via native
`cy.window().then(w => w.__mark = …)` (hasCypressGlobal=true, so it
does not discriminate runner vs AUT).

**Workaround rule (pinned):** anything the bridge must see after a click
goes INSIDE the single awaited drain — the click as a flow/drain step.
Inert native commands before the await and native ASSERTIONS after the
bridge are unaffected. The spec's header usage-contract comment now
states this (the old "raw cy.* before AND after are unaffected" claim
was disproven and removed).

### Test rewrites

- `TriggerPart` gained three generator drains, so the trigger click is a
  drain step: `*openAndReadSubmitId()` (content filter built before the
  dialog exists now scans post-click DOM), `*openAndClose()` (close()
  re-roots mid-pipeline; overlay-first race preserved — clicks =
  ['t1-overlay']), `*openAndReadScopedSubmit()` (getChildLoader scoping:
  document scope would match four buttons, under the dialog host
  exactly one — Submit).
- **Gotcha found:** a harness's `environment` is rooted on the HOST
  (`createComponentHarness` → `createEnvironment(element)`), so
  `this.environment.getChildLoader(DialogPart)` inside a drain scopes
  under the trigger button and times out. Fix: re-root with the
  KEPT `HarnessEnvironment.documentRootLoader()` first
  (`this.environment.documentRootLoader().getChildLoader(DialogPart)`).
- Stale `fromGlobalCy` comment in `src/cypress/environment.ts` updated
  ("test bodies legitimately drive createFlow" → harness methods author
  compositions; test bodies await them).
- `src/cypress/probe.cy.ts` archived to
  `~/IdeaProjects/govmetric-probe-archive-20261218.zip` and deleted.
- `src/cypress/adapter.test.ts` (fake-driven, runs under Playwright)
  deliberately untouched. `conformance.cy.ts` still drives `createFlow`
  directly — it tests the flow/locator API itself, out of scope.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed**.
`pnpm exec cypress run`: **129 passed** (adapter 21, conformance 108).
Adapter count 23→21: two tests consolidated into rewritten ones during
the rewrite (open() instance check folded into the open() test;
"re-scans per step" replaced by the drain-based content-filter test).

## Session 21 — 2026-12-21 — no async/await in the Cypress specs

User: "Cypress tests should not have async/await." Both specs are now
bridge-free: every harness shape is normalized into ONE Cypress chainable by
the new public seam, linked into the queue, and asserted inside the same
`.then` that receives the op's value. No `async`, no `await`, no
`new Promise`, no `Promise.all` in either spec (the only remaining hits are
comments recording the history).

### The seam (`src/cypress/environment.ts`)

`chain<T>(value: T): CypressChainable` on `CypressEnvironment`, immediately
after `createFlow`:

```ts
chain<T>(value: T): CypressChainable {
  return nativeChainable(this.runtime, value) ?? this.runtime.wrap(value ?? null);
}
```

`nativeChainable` gained the drainable case — `isCypressDrainable(value)` →
`driveChainable(runtime, value.generator)` — between `isChainable` and the
`CYPRESS_CHAINABLE` symbol lookup. The other shapes were already covered:
`CypressUnit` via its symbol, `FlowBuilder` via `compileFlowChain`. Nothing is
bridged, which is the point: a bridged Promise is what let a native DOM
mutation race the bridge's scan (session 20), and what made a second
sequential bridge stop the runner.

### Cypress 16.6 runner facts, pinned by probe (throwaway spec, deleted)

These are the facts the whole rewrite is built on:

- Commands enqueued from inside a `.then(cb)` callback DO run, and their
  assertion failures DO fail the test. (This is what makes a post-drain
  native assertion safe when it lives INSIDE the callback.)
- `.then(onFulfilled, onRejected)`'s **second argument never runs**.
- After a command failure, **every later command in the chain is skipped**.
- A registered `cy.on('fail')` listener makes a failing command **not** fail
  the test; with no listener the test fails.
- `cy.on('fail')` listeners are test-scoped — they do not leak into or mask
  later tests.
- A `cy.on('fail')` handler **can** perform spec-realm assertions and those
  decide the outcome: a matching fragment → the test passes; a non-matching
  or throwing handler → the test fails with the AssertionError thrown at
  `listener (cypress_runner.js:136434:19)`.

### Deviation from the session-21 plan

HANDOFF item 3 specified `captureFailure` → `.then(onValue, onFailure)`.
**That is invalid** — the published `CypressChainable.then` type takes
`(onFulfilled?, onRejected?)` but the second branch never runs (pinned
above). Negative outcomes are instead expressed as:

```ts
function expectFailure(chainable, fragment?): CypressChainable {
  let failure: unknown = null;
  cy.on('fail', (error) => {
    failure = error;
    if (fragment) expect(errorMessage(error)).to.match(fragment);
  });
  return chainable.then(() => {
    expect(failure, 'expected the op to fail').to.not.equal(null);
  });
}
```

The listener carries the assertion (so a non-matching fragment fails the
test loudly) and the trailing `.then` catches the **opposite** regression —
the op succeeding when a failure was expected. An 'ok' expectation registers
NO fail listener, so an op that fails fails the test with its own message.

### Spec rewrites

- **`src/cypress/adapter.cy.ts`** — 21 tests, all sync bodies. Values are
  asserted inside `.then(cb)`; post-drain native assertions
  (`cy.window().its('clicks').should(...)`) moved INSIDE that same callback.
  `markOf` had to stop going through `env.createFlow(env.getHarness(q).host)`:
  `createFlow` takes a `CypressLocator` and `TestLocator<any>` is not one —
  the read is now the harness's own action unit,
  `env.chain(env.getHarness(query).getAttribute('data-mark'))`, which is
  queue-land by construction. Header usage-contract rewritten: no
  bridges/awaits; the session-20 reordering-race history is kept as a comment
  explaining why the seam is queue-native.
- **`src/conformance/conformance.cy.ts`** — 108 tests, all sync bodies.
  - `live()` replaces the dead discovery branches: zero cases carry a
    `'discovery'` expectation (all five grep hits in `matrix.ts` are type
    unions), so `live()` narrows the union and THROWS on an un-arbitrated
    case rather than skipping its assertion. `matrix.ts` is unchanged.
  - Dimension 1: the action lives INSIDE the FlowBuilder on the harness path
    (`flow.check()/clear()/click()`), because `env.chain()` already
    performs it — dispatching again would click twice. Both paths share one
    success assertion.
  - Dimension 2: the harness read (`visibleChain`, `box.immediate`) never
    fails on absence — it resolves `false`. Only the native
    `should('be.visible')` baseline can fail, mapping to
    `expectFailure(chainable)` with **no** fragment. The `revealDuringRetry`
    trap is a plain-timer `cy.window().then(w => setTimeout(...))` enqueued
    before the retrying `should`.
  - Dimension 3: `nativeTextQuery` unchanged; one shared `assertText`
    closure narrows inside itself and is called from both paths' `.then`.
  - Dimensions 4/5/6/8: `expectation.outcome === 'fail'` early-returns into
    `expectFailure`, otherwise the mark/text is asserted inside `.then`.
    Dimensions 4/5/6 have no `cyNative` path by design (raw cy has no
    accessible-name/label/role engine); dimension 8's native path baselines
    the selector queries only.
  - **Dimension 7 is SEQUENTIAL, not parallel.** The old `observeSetRead`
    fanned the 12-probe limit into concurrent chains gathered with
    `Promise.all`, precisely because a second sequential bridge stopped the
    runner. Queue-native there is no bridge to stop: a flat `for` loop
    enqueues `env.chain(env.createFlow(base.nth(index)).getAttribute(...))`
    in index order, and a failure at index k simply ends the queue — which is
    exactly the "loop until the first failure" the dimension describes. Marks
    come out in index order and the matrix expectations pin unchanged. A
    recursive `yield*` fold was ruled out by the `compileFlowChain` pin that
    a linked pre-built chainable is adopted promise-style and the subject
    does not propagate (empirical, Cypress 16.6, 2026-12-17); the dimension-7
    verdict runs from the fail listener with a `terminal` flag so a failure
    the verdict does not account for is re-raised and stays loud.
  - `observe()` (the shared ok/fail dispatcher) was dropped mid-rewrite: four
    of six dimensions needed narrowing inside their own success callback, so
    the uniform `if (outcome === 'fail') return expectFailure(...); return
    chainable.then(...)` shape reads better than a helper plus a guard.
  - `messageOf` stays duplicated locally in `adapter.cy.ts` rather than
    importing `errorMessage` from `../conformance/matrix.ts`, to avoid
    inverting the dependency direction; `conformance.cy.ts` imports it.
- `src/cypress/probe-session21.cy.ts` (throwaway probe) deleted;
  `cypress/screenshots/` removed.

### Typing note

`chainable` built by a `path === 'cyNative' ? cy.get(...) : env.chain(...)`
ternary is a UNION of `Chainable<...>` and `CypressChainable`, whose `.then`
overloads have no common signature (TS2349) — dimension 3 hit this because its
native branch yields `Chainable<string>`. Annotating the binding
`const chainable: CypressChainable` widens both and resolves it.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed** (untouched — no Playwright spec
changed).
`pnpm exec cypress run`: **129 passing, 0 failing** (adapter 21, conformance
108) — counts identical to session 20, so every case still pins.

## Session 22 — 2026-12-21 — the authoring surface the user asked for

**Rejected surface (user, verbatim):** *"The authoring surface is not what I
wanted."* The target was a fixture where the dialog and its `aria-controls`
attribute only exist after a click, and a test body shaped like:

```ts
const dialog = CypressEnvironment.getHarness(Dialog); // uses global cy
const sideNavLoader = CypressEnvironment.getLoader(SideNav);
const buttonInSideNav = sideNavLoader.getHarness(Button);

buttonInSideNav.should('have.text', 'Open Dialog');
buttonInSideNav.click();
buttonInSideNav.invoke('attr', 'aria-controls').then((id) => {
  dialog.should('have.attr', 'id', id);
});
```

*"There shouldn't be any extra plumbing required from the test author's
perspective… Chaining should just happen with `.then`, and only when needed."*

**Resolution (user: "Resolve with 1A, drop await, use then pure Cypress. Must
not affect core or playwright. Make note for chain followup.")** `await` is
gone from the Cypress harness surface; `.then` is Cypress's own. Core and
Playwright are untouched — verified, not asserted.

### What shipped

- **`getHarness(...query)` / `getLoader(query?)` standalone functions**
  (`environment.ts:1635,1649`) build `CypressEnvironment.fromGlobalCy(cy)`
  internally, so a spec body never constructs an environment and never
  touches `chain()`. `getLoader()` with no query stays at the document;
  `getLoader(SideNav)` scopes every harness resolved from it under SideNav's
  host.
- **`chain()` is off the public surface.** It is now the symbol-keyed
  `[CYPRESS_QUEUE]` member (`environment.ts:1586`), documented as an
  implementation detail. Test authors link a harness value with `.then` and
  assert inside the callback.
- **Raw Cypress commands hang off a harness** via a forwarding proxy in
  `wrap()`, typed by `CypressCommands` (`should`, `invoke`, `get`, `find`,
  `closest`, `its`, `eq`, `not`, `end`, `as`, `type`, `uncheck`, `select`,
  `trigger`, `scrollIntoView`, `scrollTo`). The list deliberately omits
  every name `Harness` owns (`click`, `fill`, `getAttribute`, …) so an
  intersection never has to arbitrate two meanings, and omits `then` so a
  harness is never mistaken for a queue subject.
- **Multi-step compositions stay harness-authored** (`FlowBuilder` methods and
  generator drains), because dependent steps must join ONE flat queue. A
  harness method returning a `FlowBuilder` is converted to a chainable by
  `flowQueue`, which stays LAZY — `expectFailure(getHarness(TriggerPart).waitForever(), …)`
  evaluates its argument before `cy.on('fail')` is registered.

### Two bugs the target surface exposed, and their fixes

Both were found by a five-iteration probe ladder
(`src/cypress/probe.cy.ts`, since deleted), because the Cypress terminal
reporter shows no `console.log` — a subject is only observable by forcing a
deliberate `expect(v).to.equal('SHOW_ME')` and reading the failure message.

1. **A bare `trigger.click()` enqueued nothing.** `CypressUnit` built its
   chainable on first use (session 18's anti-leak pin), so an action invoked
   as a statement was a value nobody linked: no click, no dialog, and the
   later `dialog.should('have.attr', 'id', id)` timed out on `getByRole`.
   **Fix: `CypressUnit` is now built at construction** (`environment.ts:1037`).
   On this surface an action IS the test's command, so there is no
   "abandoned unit" case for the old pin to guard. `yield* this.click()`
   inside a generator body is unaffected — there `this` is the raw harness
   and the build happens inside the drain.
2. **The forwarding proxy corrupted harness subjects.** The old branch
   forwarded *any* unknown string property, and each read called
   `target.host.hostChain()` — which **enqueues a scan**. A harness is a
   queue subject, and both Cypress and chai inspect subjects, so merely
   inspecting a harness handed back by a flow ran a scan mid-queue and
   replaced the subject with the resolved element:
   `AssertionError: expected '<div#t1-dialog>' to be an instance of
   DialogPart`. **Fix: forward only `FORWARDED_COMMANDS` names, and build
   the chainable when the command is INVOKED, never when it is read**
   (`environment.ts:151`).

**Probe proof for (2), all three runs on the same fixture:** a plain object
(`return({tag:'plain'})`) propagates as `{ tag: 'plain' }`; a string
propagates as `'a-string'`; `return(this.content)` gave
`'<div#t1-dialog>'` with the unguarded forward and
`{ Object (environment) }` — the Proxy itself — with it neutered. Diagnostics
thrown from `returnWith` separately proved `this.content` was a genuine
`DialogPart` Proxy. The same mechanism explains a side observation:
`cy.wrap(null).then(() => getHarness(DialogPart))` timed out on `getByRole`,
because chai inspecting the Proxy enqueued the scan.

**Generalised pin:** *a Proxy used as a Cypress subject must never enqueue a
command on property read.*

### Follow-up: `chain()` / `[CYPRESS_QUEUE]`

Recorded at the user's request. The seam is still consumed nine times in
`conformance.cy.ts` (`:136, :209, :271, :334, :374, :410, :518, :556`), always
in the shape `env[CYPRESS_QUEUE](env.createFlow(loc).someAction())`. The
clean removal is to make **`FlowBuilder` itself queue-linkable** — give it a
`then` that compiles through `compileFlowChain` — so a spec writes
`env.createFlow(loc).getAttribute('data-mark').then(...)` and the seam has no
callers. That touches core's `FlowBuilder`, so it is blocked by this session's
"must not affect core or playwright" constraint and is deliberately not done.
Until then `[CYPRESS_QUEUE]` stays symbol-keyed and documented as internal.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed** (no Playwright or core spec
changed). `pnpm exec cypress run`: **130 passing, 0 failing** — adapter 22,
conformance 108. `src/cypress/adapter.test.ts` (fake-driven, run by
Playwright): **16 passed**.

## Session 23 — 2026-12-21 — the then-chain gaps against a real dialog flow

The authoring surface from session 22 was exercised against the dialog flow the
user actually writes:

```js
dialog.open('First Dialog').then(dialogContent => {
  dialogContent.should('have.text', 'Title text')
  dialogContent.close()
  dialogContent.should('not.exist')
})
```

Two statements in that shape did not work. Both are fixed; the constraint
"must not affect core or playwright" held — every change is in
`src/cypress/environment.ts` and `src/cypress/adapter.cy.ts`.

### Gap A — a bare harness statement was a silent no-op

`DialogPart.close()` returned a `FlowBuilder`. `wrap()` turns one into a
`flowQueue`, which is lazy: it links the compiled chain only on `.then`. As a
bare statement nothing is linked, so nothing enqueues — the dialog stayed open
and the following `should('not.exist')` timed out with
`Expected <div#t1-dialog> not to exist in the DOM, but it was continuously
found.`

The fix is the convention the user already stated ("harness methods must be
generator `yield*` methods"): `close()` became a generator, and
`cypressDrainable` is now **built at construction** like `CypressUnit`, with
the chain cached on `[CYPRESS_CHAINABLE]`.

That exposed a second bug. `driveChainable` *steps the generator synchronously
at build time*, so a `yield*` re-entry that pushed `value.generator` onto the
pump's stack advanced an already-consumed generator and skipped its first
command: `expected 'called:undefined' to equal 'called:save'` in *drains a
harness passed in as an argument inside the callee*. The generator stack is
gone — a nested drainable is now **linked** through its cached chain, which
keeps ONE queue and still feeds the parent the child's done value.

`flowQueue` stays lazy on purpose: `expectFailure(getHarness(TriggerPart).waitForever(), …)`
evaluates its argument before `cy.on('fail')` is registered, so a FlowBuilder
must not build. The residual cost is an inconsistency — `TriggerPart.open()`,
`clickAndWaitLate()` and `waitForever()` still return FlowBuilders and are
still no-ops as bare statements. They are only ever linked with `.then` today.

### Gap B — `should('not.exist')` timed out

A harness host is not a query command: its scan **throws** when nothing
matches, so the assertion never reaches a subject. Probed against the Cypress
16.6 runner on 2026-12-21:

| Probe | Outcome |
| --- | --- |
| `cy.get(absent).should('not.exist')` | passes in **50ms** |
| `cy.get(absent)` alone | fails after **4s** |
| `cy.wrap(null).should('not.exist')` | passes in **77ms** |
| `cy.wrap([]).should('not.exist')` | fails — `expected [] to not exist` |
| `cy.wrap($body.filter(late)).should('have.attr', …)` | retries the full 4s, fails — a `.then`-fixed subject is **never re-queried** |
| `cy.wrap(...)` inside `should(cb)` | CypressError — commands are **forbidden** in the callback, and its return value is discarded |
| scan inside a retrying `should(cb)` | re-queries (late element at 500ms → passed 533ms) |
| `cy.root().find(sel)` | re-queries, absence-tolerant, scoped, **non-strict** |

So `not.exist` is special-cased on *query commands*. **[SUPERSEDED by session
25: the absent subject must be an empty jQuery collection, not `null`, and the
set is six names, not these three — see "Session 25".]**
`NEGATIVE_EXISTENCE = {not.exist, not.exists, not.detached}` was the only
forwarding set that selected the absence-tolerant chain. Everything else keeps
the strict, retrying `hostChain()` — absence-tolerance cannot be unconditional,
because a late-rendering element still has to be waited for.

`cy.root().find(sel)` would have solved this natively but needs `hostSelector`
to lower to CSS. `HarnessFilters` (`{ text }`, `{ has }`) and
`getByRole(role, { name })` cannot, and `.find()` is not strict whereas
`hostChain()` is. Rejected.

Documented limitation: the **string form only**. `harness.should($el => …)`
and `harness.not().should('exist')` keep the strict chain and will time out on
an absent host.

### New tests (`adapter.cy.ts` 22 → 25)

- *enqueues a bare generator statement inside then* — `dialog.close()` as a
  bare statement, asserted from inside the same `.then`.
- *asserts not.exist on an absent host without timing out* — 26ms.
- *fails not.exist once the host has rendered* — still fails, with
  `not to exist in the DOM`; the retry budget is native `not.exist` behaviour.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed** (no Playwright or core spec
changed). `src/cypress/adapter.test.ts` (fake-driven, run by Playwright):
**16 passed**. `pnpm exec cypress run`: **133 passing, 0 failing** — adapter
25, conformance 108.

## Session 24 — 2026-12-21 — no harness strictness: Cypress decides

### The directive

Match Cypress rather than Playwright on multi-match actions: let the query
yield every match and let the native command apply its own strictness, then
document the divergence from Playwright. This reverses the 2026-12-17
"strictness follow-up" (see the reversal section under dimension 1).

### The blocker: `cy.wrap` does not produce a jQuery subject

The whole match set cannot be handed to a native command with `cy.wrap`.
Probed against the running runner (throwaway spec, deleted):

| probe | result |
|---|---|
| `cy.wrap([el, el])` | subject reports `jquery=true ctor=jQuery` — **misleading** |
| `cy.wrap([el, el]).should('have.attr', …)` | *"You attempted to make a chai-jQuery assertion on an object that is neither a DOM object or a jQuery object"* |
| `cy.wrap([el, el]).should('not.exist')` | `expected [ Array(2) ] to not exist` — the subject reaches chai as a **PLAIN ARRAY** |
| `cy.wrap([el, el]).should('exist')` | ok (existence is the one assertion that tolerates it) |
| `Cypress.$([el, el]).should('have.attr', …)` | **ok** |
| `Cypress.$([el, el]).should('not.exist')` | ok |
| `Cypress.$([el]).click()` | ok |
| `Cypress.$([el, el]).click()` | `can only be called on a single element. Your subject contained 2 elements.` — byte-identical to native `cy.get(sel).click()` |
| `Cypress.$([]).should('not.exist')` | ok |

Two realm traps also cost a probe cycle each: the AUT is an **iframe**, so
spec-realm `document.querySelector` returns null and every element must come
from a `cy` command; and registering `cy.on('fail')` next to a deliberately
throwing reveal swallows the reveal, so a failing command's own message is the
answer and no listener is needed.

### The change

- `CypressRuntime` gained `jquery(elements: Element[]): CypressChainable`.
- `fromGlobalCy` implements it as `cy.wrap(Cypress.$(elements))`. `Cypress.$`
  is the runner's own jQuery (3.7.1 on Cypress 16.6) — a **global**, not a `cy`
  member, which is why it bypasses the seam. It resolves because `tsconfig.json`
  sets `"types": ["node", "cypress"]`.
- `actionChain` dropped the `strict mode violation` throw and now wraps the
  whole `box.found` instead of `found[0] ?? null`.
- `hostChain()` therefore yields a jQuery collection rather than a bare
  Element; `hostChainOrNull()` and the read chains are unchanged.
- The fake runtime in `src/cypress/adapter.test.ts` gained a `jquery` member
  returning the array itself — the fake has no jQuery.

### Resulting matrix pins (cyHarness ≡ cyNative on all three)

- `click-multi` cyHarness: fail `strict mode violation` → fail
  `can only be called on a single element`.
- `check-multi` cyHarness: fail → **ok**, acting on ALL matches.
- `clear-multi` cyHarness: fail → **ok**, acting on FIRST only — native
  Cypress's own documented-lenient/implemented-first-only quirk, now
  inherited instead of masked.

### Divergence from Playwright, deliberately kept

The Playwright adapter still raises a harness strict-mode violation on any
multi-match action whatever the command (`src/playwright/adapter.test.ts`
pins it). The two adapters now disagree on multi-match actions. Core is
untouched: `hostSelector`, `HarnessFilters` and the `TestLocator` contract are
unchanged, and reads stay first-match on both because the Promise-returning
forms return a single value.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed**.
`src/cypress/adapter.test.ts`: **16 passed**.
`pnpm exec cypress run`: **133 passing, 0 failing** — adapter 25,
conformance 108. `expectFailure`'s trailing `then` asserts a failure actually
occurred, so the flipped pins are load-bearing rather than vacuous.

## Session 25 — 2026-12-21 — the absence-tolerant set is enumerated, not `not`

### The directive

"so the only discrepency left to resolve are 'not.detached' and 'not.be.empty'
then? If so, go ahead and fix that". The premise was **incomplete**, and the
fix is wider than the two names.

### The probe: 41 chainers against an absent `#probe-target`

`defaultCommandTimeout: 1200`, throwaway `src/cypress/probe.cy.ts`, run via
`pnpm exec cypress run --config "specPattern=src/cypress/probe.cy.ts"`, then
deleted along with `cypress/screenshots/`. Classification discriminator:
"The chainer X was not found. Could not build assertion." → not a real
assertion; "Expected to find element … but never found it" → real but the query
times out; anything else / PASS → real and absence-tolerant.

| Verdict | Count | Chainers |
|---|---|---|
| SHORT-CIRCUIT | 6 | `not.exist`, `not.exists`, `not.be.empty`, `not.empty`, `not.have.length`, `not.length` |
| QUERY-TIMEOUT | 35 | `not.be.visible`, `not.visible`, `not.be.checked`, `not.be.disabled`, `not.be.enabled`, `not.be.focused`, `not.be.selected`, `not.have.attr`, `not.have.class`, `not.have.id`, `not.have.value`, `not.have.text`, `not.include.text`, `not.contain`, `not.match`, `not.css`, `not.have.prop`, `not.have.html`, `not.state`, `not.present`, … |

Plus two names probed separately (a PRESENT element was needed — see caveat):
`not.detached` and `not.be.detached` are **not Cypress chainers at all**.

**Probe caveat, learned the hard way:** with an ABSENT element an invalid
chainer is masked — the query times out before chainer validation runs. It takes
a PRESENT element (`body`) to surface the chainer error. The first probe pass
reported `not.detached` as a query timeout for this reason.

### The change (`src/cypress/environment.ts`)

1. `NEGATIVE_EXISTENCE` → `ABSENCE_TOLERANT` (environment.ts:220-227), the six
   names above. The dead `'not.detached'` entry is gone — it could never match,
   since Cypress has no such chainer. The routing call site
   (environment.ts:1659) reads `ABSENCE_TOLERANT.has(args[0])`.
2. `hostChainOrNull()` now yields `this.runtime.jquery(box.found ?? [])`
   instead of `this.runtime.wrap((box.found ?? [])[0] ?? null)`. This is what
   makes `not.be.empty` and `not.have.length` fixable at all: chai-jQuery
   cannot evaluate them on `null`, and decision 14 already established that it
   cannot evaluate them on a plain array either. `Cypress.$([])` satisfies
   both. The method name is now slightly misleading (it never yields `null`);
   left alone deliberately — it is referenced across HANDOFF.md and this file as
   a pin, and renaming is churn with zero behavioural gain. The doc comment
   states the subject shape explicitly.

### New tests (`adapter.cy.ts` 25 → 28)

- *resolves not.be.empty on an absent host*
- *resolves not.have.length on an absent host*
- *keeps a non-listed `not` on the strict chain* — `not.be.visible` still
  times out. This is the guard against someone widening the set to "any `not`",
  which is the exact regression the 41-chainer probe was about. It costs
  `defaultCommandTimeout` (4s against a 20s `testTimeout`).

### Divergence closed, divergence kept

The subject-on-absence divergence from session 23 is **closed**: native
`cy.get(absent).should('not.exist')` and `dialog.should('not.exist')` now both
reach chai-jQuery with an empty jQuery collection.

Still open, deliberately: native `cy.get` RE-QUERIES from the top of the chain
on assertion retry, while the harness scans once. Pinned in HANDOFF decision 15
as "do not turn `hostChainOrNull()` into a retrying query" — the `not.exist`
outcomes already match across all four DOM states.

**Verification:** `pnpm exec tsc --noEmit`: clean.
`pnpm exec playwright test`: **214 passed (1.2m)** — the evidence for
"must not affect core or playwright"; the change is Cypress-only.
`src/cypress/adapter.test.ts`: **16 passed**.
`pnpm exec cypress run`: **136 passing, 0 failing** — adapter 28,
conformance 108, exit 0. The pre-existing `not.exist` pins pass with the new
jQuery-collection subject, which empirically confirms
`Cypress.$([]).should('not.exist')` works through the adapter.

### Fourth probe (session 25): is the immediate scan a divergence?

`hostChainOrNull()` is `immediate: true`, so routing three more names through it
moved them OFF the retrying `hostChain()`. A late-arriving host could in
principle have started resolving empty where native waits. Swept it.

4 names (`not.exist`, `not.be.empty`, `not.have.length`, `not.length`) × 3 DOM
states (`never`, `forever`, `added@1s`) × 2 forms (native `cy.get`, harness
`getHarness`), `defaultCommandTimeout` left at 4000, query timeout 1500.

**Control first:** `added@1s` must really append the element late, or a fast
pass is indistinguishable from "never arrived". `cy.get(SEL, {timeout: 3000})
.should('exist')` resolved at **1071ms**. Control passes.

| State | native | harness | agree |
|---|---|---|---|
| `never` | all 4 pass @16-31ms | all 4 pass @16-31ms | yes |
| `forever` | `not.exist` FAIL, `not.be.empty` pass, `not.have.length` / `not.length` FAIL @1500ms | same outcomes @4000ms | yes |
| `added@1s` | all 4 pass @20-30ms | all 4 pass @20-30ms | yes |

Failure messages are byte-identical between the forms apart from the timeout
figure: `Expected <div#probe-target> not to exist in the DOM, but it was
continuously found.` and `Not enough elements found. Found '1', expected '1'.`

**Conclusion: native does NOT wait for a late arrival before an
absence-tolerant assertion, and neither does the harness.** The single
immediate scan is outcome-equivalent for these names. The scan-once divergence
only bites non-absence-tolerant assertions (`should('exist')`,
`should('be.visible')`), where native `cy.get` waits out the timeout and the
harness fails on the instant of the scan.

**Residual, pre-existing, NOT fixed:** the harness takes no per-assertion
timeout. Native reported "Timed out retrying after 1500ms" from
`cy.get(sel, { timeout: 1500 })`; the harness reported the identical message at
**4000ms**. `produce()` already has an `options` parameter for forwarding an
explicit assertion timeout, but neither `hostChainOrNull()` nor `hostChain()`
passes one, so there is no way for a test author to bound a harness assertion.
This pre-dates session 25.

Probe deleted (`src/cypress/probe.cy.ts`, `cypress/screenshots/`), as usual.

## Session 26 — 2026-12-21 — per-assertion timeouts live, and absence tolerance becomes a dimension

### The directive

Six-item work order from session 25's residuals, each authorised separately.
Scope constraint carried forward and honoured: **must not affect core or
playwright**. Evidence: `pnpm exec playwright test` **214 passed (1.2m)**,
unchanged.

| # | Item | Authorisation | Outcome |
|---|---|---|---|
| 1 | Per-assertion timeout on a harness chain | "Fix issue 1, that seems straightforward" | done — `produce()` folds the timeout; HANDOFF decision 16 |
| 2 | Scan-once vs native re-query | "Issue 2 I will work on later" | **not touched**; probed, probe deleted |
| 3 | String-form-only absence tolerance | "document but leave for now" | documented in session 25, **pinned** here |
| 4 | Conformance pins for the six names | "add them" | done — Dimension 9, conformant on the first run |
| 5 | Finish the generator conversion | "finish the generator conversion" | done — `TriggerPart`'s three methods |
| 6 | `hostChainOrNull` name | "clean up or remove if not needed" | done — renamed `hostChainOrEmpty`; HANDOFF decision 13 |

### Item 1 — the timeout was dead code

`produce()` already accepted an `options` parameter for forwarding an explicit
assertion timeout, but no caller ever passed one. The Cypress timeout facts that
made this worth probing, all on **Cypress 16.6** with `defaultCommandTimeout`
unset (4000ms):

- `should(cb, { timeout })` **IGNORES** the timeout. Always 4000ms.
- A trailing options object on the **string** form of `should` is also ignored.
- A timeout on a **COMMAND** propagates to the command **immediately after it**:
  `cy.get(sel, { timeout: 1500 }).should(…)` → 1500ms; `cy.root({ timeout: 1500 })
  .should(throw)` → 1500ms against a 4000ms bare baseline.
- **A `.then` in between COSTS THE PROPAGATION.** This killed the first
  implementation, which threaded the timeout through a `then`.

Consequence: `untilChain`'s `timeout` argument **never worked before session
26**, and `TriggerPart.waitForever()`'s `{ timeout: 300 }` always ran to 4000ms.
Both are live now.

### Item 2 — the probe question is NOT preserved anywhere

The session-26 probe asked: **is a Cypress CUSTOM COMMAND retryable — does
Cypress re-run it on every `.should()` assertion attempt?** If yes, the harness
host scan could become a real query command and the scan-once divergence would
close without an adapter-owned retry loop.

The probe was deleted per the standing throwaway rule, and **its answer was not
recorded in this file**. Anyone reopening item 2 has to re-run the probe. The
fixture shape that made it possible: a `<div id="probe-target">one</div>`
replaced at 800ms by a NEW node reading `two`, with tests for the native
control, a `.then`-frozen jQuery subject, prevSubject and no-prevSubject custom
commands, per-command `{ timeout }`, and an empty-subject retry.

### Item 3 — the string-form-only limitation, pinned

`adapter.cy.ts` gains two tests, both failing at **~4050ms**, which is the
evidence that the strict chain runs the full `defaultCommandTimeout`:

- *keeps a callback assertion on the strict chain* — `harness.should($el => …)`
- *keeps not().should on the strict chain* — `harness.not().should('exist')`

### Items 5 and 6

`TriggerPart`'s `open()`, `clickAndWaitLate()` and `waitForever()` are now
generators yielding `this.createFlow()`, with the new *runs a harness generator
as a bare statement* test. The predicted `expectFailure` collision at
`waitForever()` never materialised: **Cypress enqueues commands synchronously
but executes them asynchronously**, so a `cy.on('fail')` registered immediately
after evaluating a drainable argument still wins.

**Verification:** `pnpm exec tsc --noEmit`: clean (exit 0).
`pnpm exec playwright test`: **214 passed (1.2m)** — unchanged, the evidence
for "must not affect core or playwright".
`pnpm exec cypress run`: **153 passing, 0 failing** — adapter 31, conformance
122, exit 0.

## Session 27 (2026-12-21) — the item-2 probe, answered twice; the limitation is
## fixable and the fix is `Cypress.Commands.addQuery`

**No source file changed this session.** Two throwaway probes were written to
`src/cypress/probe.cy.ts` (outside `specPattern`, run with
`pnpm exec cypress run --config "specPattern=src/cypress/probe.cy.ts"`), run
to completion, and deleted per the standing throwaway rule. Their answers are
recorded here so the file no longer carries an unanswered question.

### The question, restated precisely

Decision 15 / deviation 1 recorded that the scan-once design "only bites
non-absence-tolerant assertions, where native waits out the timeout and the
harness fails on the instant of the scan". Session 26 narrowed it to the same
six `ABSENCE_TOLERANT` names. But the *mechanism* was never probed, and two
different mechanisms were conflated in the write-up:

1. Is a **custom COMMAND** (`addCommand`) retryable at all? If it is, the
   harness's scan could be moved into one and keep the rest of the design.
2. Is there a Cypress extension point that **is** retryable — i.e. that
   re-queries the page on each retry the way `cy.get` does?

Session 26's probe tested (1) implicitly and was deleted before recording the
answer. Session 27 tests both.

### Probe A — `addCommand` is NOT retryable. REFUTED.

Fixture: a `<div id="probe-target">one</div>` replaced at ~800ms by a **new**
node reading `two`. The spec realm cannot see it (`document.querySelector`
returns null — the AUT is in an iframe), so the element is captured from
`cy.document()` and re-read on each retry inside the command.

7 passing, 1 failing (the failing test is the REPORT that prints the JSON):

| case | shape | elapsed | inner runs | outcome |
| --- | --- | --- | --- | --- |
| P0 | native `cy.get(sel).should('have.text','two')` | 826ms | — | **PASS**, replaced @809ms |
| P1 | `cy.wrap(<frozen jQuery>).should(...)` | 4063ms | 1 | FAIL, burned the full 4000ms |
| P2 | `addCommand(name, { prevSubject: true })` | **59ms** | **1** | FAIL, no retry |
| P3 | `addCommand(name)` | **50ms** | **1** | FAIL, no retry |
| P4 | custom command + `{ timeout: 1500 }` | **55ms** | **1** | timeout ignored |
| P5 | custom command returning `Cypress.$([])` | **46ms** | **1** | empty subject not retried |
| P6 | **the real harness**, `getHarness(ProbePart).should('have.text','two')` | 4047ms | — | FAIL, same as P1 |

Three independent refutations:

- **The command body runs exactly once.** P2–P5 all report `runs: 1`. There is
  no retry loop to hang a predicate on. This is the single fact that kills the
  option.
- **A custom command's `{ timeout }` is ignored.** P4's `{ timeout: 1500 }`
  behaves exactly like P2/P3/P5 (~50ms), not like 1500ms and not like 4000ms —
  because there is nothing to time out *of*.
- **An empty subject is not retried.** P5 returns `Cypress.$([])` and fails
  immediately, so the "return empty and let Cypress retry" trick that works for
  native queries does not transfer.

**The real symptom is worse than the documentation implies, and this is the
finding nobody had recorded.** P1 and P6 do not fail with the clean chai
mismatch the session-25 notes describe (`expected '<div>' to have text 'two',
but the text was 'one'`). They fail after 4 seconds with:

> `CypressError: Timed out retrying after 4000ms: \`cy.should()\` failed because
> the page updated as a result of this command, but you tried to continue the
> command chain. The subject is no longer attached to the DOM, and Cypress
> cannot requery the page after commands such as \`cy.should()\`.`

Cypress then advises the user to "break up the chain". So the limitation's
user-visible face is **a 4-second burn ending in a detachment error that
actively misdirects the user toward fixing their own test**. HANDOFF's
"the harness never retries / fails on the instant of the scan" understates it:
the harness fails on the instant of the scan *only when the node is still
attached*; when the scan has replaced the node (the common real case) the user
gets the detachment error instead. P6 confirms the shipped harness reproduces
exactly this — the limitation is real, it is not an artefact of the probe.

**P1's control had to be repaired mid-probe and this is worth keeping:** the
first draft evaluated `Cypress.$([frozen!])` in the test body, i.e. at spec
*evaluation* time, before any queued command ran, so `frozen` was still `null`
and the subject was `[null]` — producing a meaningless
`{ Object (0, length) } / text was ''`. Moving the read into
`cy.then(() => { … cy.wrap(Cypress.$([el!])) })` fixed it, and the re-run
reported `P1_subjectText: "one"`. **Any probe that compares "frozen subject"
against "live subject" must capture the frozen value inside a queued command,
never in the spec body.**

### Probe B — `Cypress.Commands.addQuery` IS retryable. CONFIRMED.

`addQuery(name, fn)` registers a query whose outer function runs once and
returns an inner `(subject) => newSubject`; Cypress then **re-invokes the
inner function** until the following assertion passes or the timeout elapses.
Added in Cypress 12.0.0 (`overwriteQuery` in 12.6.0). Typings:
`node_modules/cypress/types/cypress.d.ts:1036` `addQuery<T extends keyof
Chainable>(name: T, fn: QueryFn<T>): void`, `:1042` `overwriteQuery`, and
`:52-54` `interface QueryFn<T extends keyof ChainableMethods> { (this:
Command, ...args: Parameters<ChainableMethods[T]>): (subject: any) => any }`
— note the `this: Command`, which is what makes `this.set('timeout', n)`
available, and therefore requires a `function () {}`, **not** an arrow.

10 passing, 1 failing (REPORT), 12s, `pnpm exec tsc --noEmit` clean:

| probe | question | result |
| --- | --- | --- |
| B0 | native control | PASS @823ms, node replaced @805ms |
| **B1** | query + `.should()` on a **replaced** node | **PASS @817ms, 49 inner runs**, `lastText: "two"` |
| **B2** | query on a host that is **absent until 800ms** | **PASS @816ms, 51 runs**, `appearedAtMs: 800` |
| **B3** | is an *empty return* (no throw) retried? | **YES — PASS @811ms, 48 runs** |
| **B4** | per-query `{ timeout }` honoured? | **YES — failed at exactly 1524ms**, 93 runs |
| **B5** | is the subject **live for a following command**? | **YES — `clickedText: "two"`**, `runsAtAssert: 49` |
| B6 | one registration reused across two tests | yes — `B6a_runsAfter: 49` → `B6b_runsAfter: 98` |
| B7 | query as the **first** command, no `prevSubject` | yes — 49 runs, fell back to the captured AUT document |
| **B8** | **the current harness, same fixture** | **FAIL @4033ms**, the detachment error |

B4's message is the scan's **own** error under Cypress's retry banner:
`Timed out retrying after 1500ms: probe scan never holds (#B4)`. That is the
shape the harness would produce once the scan is a query — the scan's
`Timed out waiting for element matching: <sel>` predicate message survives, and
Cypress prefixes the real elapsed time.

### The four design consequences

1. **Option B's cost disappears.** The session-25 write-up assumed converting
   the scan into a retryable unit would require an enumerated chainer→predicate
   translation table (the thing decision 15's `ABSENCE_TOLERANT` set exists to
   avoid). **It does not.** The assertion drives the retries: the query re-runs
   until `.should()` passes, so the scan's gate can stay `found.length === 0`
   and native per-chainer semantics fall out for free, with no second source of
   truth. The predicate's job is still "did the scan find something", never
   "does this chainer hold".
2. **Session-26 item 1 converges with this.** `this.set('timeout', n)` is
   honoured (B4: 1524ms against a 4000ms baseline), and the harness already
   threads `scanOptions` into `produce()`. So the per-assertion timeout fix
   and the re-query fix are **the same edit**, not two.
3. **B3 is the trap.** An empty return is retried *too*. That means
   `hostChainOrEmpty()` — decision 15's `immediate: true`, one scan, empty
   jQuery as the subject — **must NOT be converted into a query**, or
   `not.exist` on a rendered host would time out (waiting for the node to
   disappear, which it never does) instead of resolving in ~25ms. Convert only
   the strict `hostChain`; leave the absence-tolerant path exactly as it is.
   This is a *new* constraint on decision 15, and it is asymmetric in a way
   that is easy to get wrong: the tolerant path is the one that must stay
   non-retrying.
4. **B5 removes the freeze point rather than working around it.** The subject
   is re-derived for *later* commands, so a query's subject stays live for
   `.trigger('click')` downstream. That makes `actionChain`'s `ProduceBox`
   boxing redundant: the query's subject *is* the found set and commands chain
   straight off it, deleting the freeze at `environment.ts:668-670`
   (`this.produce(box, undefined, options).then(() => command(this.runtime
   .jquery(box.found ?? [])))`) instead of routing around it.

### Typing and registration facts read off the local Cypress 16.6.0 typings

`node_modules/cypress/types/cypress.d.ts`:

- `:1036` `addQuery<T extends keyof Chainable>(name: T, fn: QueryFn<T>): void`
  — **the name is typed `keyof Chainable`**, i.e. TypeScript only accepts a name
  already declared on the `Chainable` interface. A library therefore cannot
  register a generic scan query without FIRST shipping a
  `declare global { namespace Cypress { interface Chainable { … } } }`
  augmentation (which is exactly the pattern the docs' TypeScript tab shows),
  or casting at the single registration boundary — the same shape of problem as
  decision 19, and the reason session 26's probe produced four TS2769/TS2345
  errors at its `Cypress.Commands.add` calls.
- `:1042` `overwriteQuery<T extends keyof Chainable>(name: T, fn:
  QueryFnWithOriginalFn<T>): void`.
- `:52-54` `QueryFn<T>` carries `this: Command`, hence the `function () {}`
  requirement.
- The docs' TypeScript tab adds a third seam worth using:
  `interface EnqueuedCommandAttributes { timeout?: number }` — the documented way
  to type a custom query's options.
- **Docs typo:** the Custom Queries page's History table spells the 12.6.0
  addition `overrideQuery`. The real API is `overwriteQuery`. Do not grep the
  docs for `overrideQuery`.

### The three query rules the docs state, and what they pin for this harness

The Custom Queries page opens with three rules. Two are satisfiable today, one
is a new constraint nobody has written down:

1. **"Queries are synchronous. Queries do not return or await promises."**
   `applyOps` is pure JS and already satisfies this — but it means the scan can
   never grow an `await`, and it is the formal statement of why `addCommand`
   (which may be async) and `addQuery` (which may not) are not interchangeable.
2. **"Queries are retriable. Once you return the inner function, Cypress takes
   control, handling retries on your behalf."** This is the mechanism B1-B7
   measured.
3. **"Queries are idempotent. … Invoking the inner function multiple times must
   not change the state of your application."** — **a new, unbudgeted
   constraint.** With ~50 invocations per assertion instead of one, any state
   the scan touches becomes ~50× more likely to matter. `applyOps` builds fresh
   arrays and `realmSafeOptions`/`computeAccessibleName` are pure, so today's
   scan is idempotent — but this is now a *load-bearing* property of the design
   and should be stated where `applyOps` lives, because a future op that
   records, caches, or mutates would silently break every retried assertion.

The docs also recommend defining queries in the `supportFile` ("an import
statement in the supportFile loads it before Cypress evaluates any test
files"). **`cypress.config.ts` sets `supportFile: false`**, so that recommendation
does not apply here: the harness must register its query lazily at first use or
from the spec, which is precisely the re-registration question below.

### Open questions this probe did NOT settle (do not treat as answered)

- **Re-registration.** The real implementation wants **one** generic query
  taking the op list as an argument, not one query per harness. Whether
  `addQuery` tolerates re-registering the same name (it is called from
  `before()`, per-test, or lazily at first use) is untested. B6 only proves a
  *single* registration is reusable, not that a *second* `addQuery` on the same
  name is safe. `Cypress.Commands.add` throws on duplicates; `addQuery`'s
  behaviour is unknown.
- **Log noise.** Every retry is a logged command. ~49 retries per assertion
  would flood the Command log unless the query is registered or invoked with
  `{ log: false }`. Untested.
- **Re-scan cost.** B5 implies a re-scan before *every* downstream action, not
  just before the assertion. ~16ms per retry (817ms / 49) is fine for the
  pure-JS `applyOps`, but `accessibleName` and `roleCandidates` are the
  expensive ops in `src/cypress/aria.ts` and have never been measured.
- **Timing semantics change.** Today the scan happens once and the subject is
  frozen; under a query the subject is live. Some currently-passing tests may be
  passing *because* of the freeze. Nothing was changed, so nothing was observed.

### The precise mechanism, read off the source afterwards (refines the above)

Both probes were run before anyone re-read `produce()`. Reading it
(`src/cypress/environment.ts:609-636`) shows the failure is **not** "the scan
runs once" — the scan already sits inside a retrying `should(cb)`:

```ts
return this.runtime.root(options).should((roots) => {
  const found = applyOps(this.ops, toElements(normalizeSubject(roots)));
  const element = found[0] ?? null;
  if (box.immediate) { box.found = found; return found; }
  if (element == null || (predicate && !predicate(element))) {
    throw new Error(`Timed out waiting for element matching: …`);
  }
  box.found = found;
  …
});
```

The retry loop exists. **Its gate is existence-only** — `element == null`. So
on a host that renders `one` and is replaced at 800ms by `two`:

1. `runtime.root(options)` is `cy.root(options)` (`environment.ts:1599-1604`),
   which yields the AUT's root element. That root is **stable**; replacing a
   descendant does not detach it. So the subject is not stale and the retry loop
   is not starved.
2. The first pass finds `one`. `element != null`, no `predicate` on this path,
   so the callback **does not throw** — `should(cb)` passes immediately and the
   retry budget is never consumed.
3. `box.found = ['one']`, and `actionChain` (`environment.ts:682-683`) hands it
   to the next command through
   `.then(() => command(this.runtime.jquery(box.found ?? [])))` — **the freeze
   point**. The subject is now a jQuery collection over a node that no longer
   will exist.
4. The user's `.should('have.text', 'two')` runs against frozen `one`. It fails,
   retries, and at 800ms the node detaches — producing the 4-second burn ending
   in Cypress's detachment error that P1/P6/B8 measured.

So the honest one-line diagnosis is: **the harness's scan retries toward
"something exists", never toward "the assertion holds"; and the element it
found is frozen into `box.found` before the assertion ever runs.** "Fails on the
instant of the scan" (decision 15) and "the harness never retries" are both
imprecise — the retry loop is real, it is just gated on the wrong thing, and
the freeze happens after it passes.

This also explains why the limitation is invisible for `should('exist')`-class
assertions: there, the existence gate *is* the assertion, so the retry loop and
the user's expectation coincide. `hostChain`'s own doc comment already names the
native contrast correctly — "Native bounds that one too, because its query
RE-QUERIES on every retry" (`environment.ts:703-708`) — but the codebase had
not connected that to the gate.

**Why `addQuery` fixes it, stated exactly:** with a query, Cypress re-invokes
the inner function until the *following assertion* passes, so the assertion
becomes the gate. The `ProduceBox` freeze becomes unnecessary rather than
merely bypassed, because the query's returned subject is re-derived each retry
and stays live for downstream commands (B5).

### Verification

No source file changed, so the counts are session 26's and are recorded here
only to state that this session did not move them: `pnpm exec tsc --noEmit`
clean; `pnpm exec playwright test` 214 passed; `pnpm exec cypress run` 153
passing, 0 failing (adapter 31, conformance 122). The probe itself was run
outside `specPattern` and is not part of the 153.

## Session 27 (cont.) — Cypress API survey: what else the harness could leverage

Requested after the probe verdicts were recorded: *"go deep into Cypress
documentation and give me an analysis of any other APIs we could be leveraging
to simplify the harness design using Cypress built-ins or extension points
that we may have missed."*

Method: the local Cypress 16.6.0 typings (`node_modules/cypress/types/
cypress.d.ts`, `types/aria-query.d.ts`) plus the docs. Facts below marked
*typings* are read off the installed package, not remembered. The Cypress
runtime itself is NOT greppable — it lives in the binary cache
(`~/.cache/Cypress/`), not in `node_modules/cypress` — so anything that would
need the implementation is marked UNVERIFIED rather than guessed.

**Bottom line: `addQuery` is the only API that changes the design.** The rest
of the survey is three polish wins, two evaluate-before-adopt candidates, and
a set of traps that look attractive and are not.

### ADOPT — cheap, and one of them deletes a workaround

1. **`Cypress.Commands.addQuery`** (session 27 probe B). The re-query fix.
   Nothing else in the survey subsumes it.

2. **`{ log: false }` on the query.** Probe B logged ~49 retries per assertion
   (`B1_runs: 49`, `B4_runs: 93`). A query that scans on every retry is a
   ~50× log amplifier across the conformance suite. `Loggable` is mixed into
   every query's options type, so this is one flag, not a redesign.
   *The docs' own reference implementation of an `addQuery` (`.focused()`) does
   something more elegant: create the log ONCE in the outer function
   (`const log = options.log !== false && Cypress.log({ timeout: options.timeout
   })`, which runs a single time) and mutate it in the inner function behind a
   `cy.state('current') === this` guard — one Command-log entry per query
   invocation instead of one per retry. **Do not adopt that without a probe:**
   `cy.state('current')` is an UNDOCUMENTED internal that appears only in that
   one example. `{ log: false }` is the documented-safe choice; the
   outer-log trick is the better-looking one and rests on an internal.
   `Cypress.log` methods are `end() / error(error) / finish() / get() / set() /
   snapshot(name)`; `log.error()` would carry the scan's `Timed out waiting for
   element matching: <sel>` more natively than a throw (see the trap below).

3. **DELETE the adjacency workaround at `environment.ts:614-619`.** That comment
   exists because *"Cypress propagates a command's `{ timeout }` only to the
   command that immediately follows it, so a `then` in between costs the
   timeout"* — which is why subject normalisation lives INSIDE the `should`
   callback. **That constraint is a symptom of the freeze, not a property of
   Cypress.** B4 proved a query honours its own per-invocation `{ timeout }`
   (failed at exactly 1524ms against a 1500ms budget, 93 runs). Once the scan
   is a query, the timeout belongs at the query's invocation site and the
   adjacency requirement disappears with it. Record this *before* someone
   re-adds a `then` and re-derives the workaround.

### EVALUATE — plausible, but each needs a probe before adoption

4. **`Cypress.ensure.isType` / `isElement` / `isDocument` / `isWindow`**
   (*typings :148-167*). Tempting: `aria.ts:61-68` hand-rolls `isElementLike`
   precisely because `instanceof Element` fails across the spec/AUT realm
   boundary, and `ensure.isType(subject, types, commandName, cy)` is the
   documented replacement for that hand-rolling.
   **The unresolved question is whether `ensure` is itself realm-safe.** It is
   what Cypress's own commands (`contains`, `get`) use to validate subjects that
   come from the AUT iframe, which is strong circumstantial evidence that it
   is — but the implementation is in the binary cache and could not be read.
   Do NOT adopt on inference. One probe settles it: feed `ensure.isElement` an
   AUT-realm element obtained via `cy.document()` and a spec-realm element, and
   compare. If it is realm-safe it also gives the harness a *spec error message*
   for free (`commandName` + `cy` are there to build it).

5. **`Cypress.dom.isVisible` / `isDetached` / `isHidden`** — same caveat as
   (4), same reason to probe first. `aria.ts:90-100` approximates Playwright's
   `isVisible` with a bounding-box + `visibility` check; `Cypress.dom` has a
   decade of edge cases in that function, and `isDetached` would give the
   harness a real detachment signal it currently has no way to observe.
   **But note the tension:** the harness must match *Playwright* semantics for
   the conformance matrix, not Cypress's. Adopting `Cypress.dom` could import
   Cypress's visibility definition into a cross-framework contract. Probe what
   it actually does before assuming it is a superset.

6. **Native `cy.getByRole` / `getByText` / `getByLabel` / `getByPlaceholder` /
   `getByAltText` / `getByTitle` / `getByTestId` + `findBy*` / `queryBy*`**
   (*typings :1684-1691*; `GetByRoleOptions` extends `Loggable`,
   `Timeoutable`, `Shadow`). These are the API surface dombledor mirrors.
   Two distinct uses, only one of which is viable:
   - **As a replacement for `aria.ts`: REJECT.** They take a single
     string/regex/name per call; they do not compose into an op list, and
     there is no `and` / `or` / `filter({ has })` — the set algebra that
     `applyOps` exists to evaluate. They also cannot serve the Playwright
     adapter, and cross-adapter parity is the entire point of the conformance
     matrix.
   - **As a CONFORMANCE ORACLE: ADOPT this idea.** `aria.ts`'s semantics were
     pinned by hand-probing Playwright 1.65 across five rounds (see the header
     comment, `aria.ts:8-54`). Cypress ships its own implementation of the same
     Playwright-derived semantics. Diffing `getHarness(loc).should('have.text',
     x)` against `cy.getByRole(...)` on the *same* fixture would validate the
     whole matching engine in one pass instead of round 6, 7, 8… of
     one-phenomenon-at-a-time probes. This is the single highest-leverage idea
     in the survey and it costs nothing but a spec.

### REJECT — looks attractive, is not

7. **`Cypress.Commands.add` / `prevSubject`** — refuted by probe A (P2/P3:
   one inner run, no retry, `{ timeout }` ignored at P4).

8. **`cy.retry()`** — the pre-12 mechanism, superseded by `addQuery`. Adding
   it now would be re-introducing the thing the probe proved insufficient.

9. **`cy.task` / `cy.exec`** — Node-side. Breaks the purity that lets
   `applyOps` run 50× per assertion, and a task cannot be retried per element.

10. **`Cypress.automation('inject:html' | 'inject:script' | 'add:linkTag' |
    'remove:script')` and `Cypress.require`** — these inject into the AUT realm
    and would solve the cross-realm problem *at the source* (`instanceof
    Element` would then work, and `dom-accessibility-api` would not need
    `realmSafeOptions`). **Reject anyway:** it couples the harness to Cypress
    runner internals, and the Playwright adapter has no equivalent injection
    point, so it would fork the adapter model rather than simplify it. The
    duck-typing in `aria.ts` is the cheaper price.

11. **The support file.** The Custom Queries docs recommend defining queries in
    the `supportFile` ("an import statement in the supportFile loads it before
    Cypress evaluates any test files"). **`cypress.config.ts:18` sets
    `supportFile: false`.** So that recommendation does not apply here, which
    is exactly *why* the registration question below is open: the harness must
    register lazily at first use or from the spec.

### The constraint nobody had written down

12. **Idempotency is now load-bearing.** The docs' third rule — *"Invoking the
    inner function multiple times must not change the state of your
    application"* — was previously a nice-to-have. With ~50 invocations per
    assertion instead of one, it is a correctness property of every retried
    assertion in the suite. `applyOps` builds fresh arrays and
    `computeAccessibleName`/`getRole`/`isInaccessible` are pure, so today's scan
    satisfies it. **State this at `applyOps`**, because a future op that
    records, memoises, or mutates would silently break every retried
    assertion rather than fail loudly.

13. **Synchrony is now a contract, not an implementation detail.** `addQuery`
    may not return or await a promise. `applyOps` satisfies this. It means the
    scan can NEVER grow an `await` — so any future op needing async resolution
    (a shadow-DOM boundary, an async accessible-name source) cannot live in
    the scan and must be handled outside it. This is also the formal reason
    `addCommand` and `addQuery` are not interchangeable.

14. **Registration needs a shipped type augmentation.** *typings :1036* —
    `addQuery<T extends keyof Chainable>`. See the typing section above.

15. **THE CONVERSION TRAP: `produce()`'s throw becomes a RETRY SIGNAL, not a
    failure.** Inside a query, throwing *is* the retry signal — that is how
    Cypress knows to invoke the inner function again. `environment.ts:627-631`
    throws `Timed out waiting for element matching: <sel>` when `element == null`
    or the predicate never held. Drop that throw unchanged into a query and it
    will be **silently retried until the budget expires** rather than surfaced,
    and the user sees Cypress's retry banner wrapping a message that describes a
    *passing* condition. B4 already showed the shape of the confusion: the
    scan's own error arriving under `Timed out retrying after 1500ms:`. The
    conversion must therefore **invert the gate** — the query returns the match
    set (empty on a miss) and lets the *following assertion* fail, which is
    exactly consequence 1's "the assertion drives the retries". This is the
    single most likely way to botch the conversion, and it is invisible in a
    happy-path test.

16. **`{ timeout: 0 }` MAY remove the strict/tolerant asymmetry — UNVERIFIED.**
    The retry-ability guide documents that *"overriding the timeout to `0`
    essentially disables retrying the query, since Cypress spends 0
    milliseconds retrying."* Consequence 3 above says `hostChainOrEmpty()` must
    NOT become a query because B3 proved an empty return is retried. If
    `{ timeout: 0 }` genuinely means one invocation, the six `ABSENCE_TOLERANT`
    assertions could go through the SAME query as the strict path, and the
    "easy to get wrong" asymmetry disappears. **But "essentially disables" is
    soft language, not a guarantee, and it was not probed.** Probe shape: a
    counting `addQuery` inner function + `cy.get(sel, { timeout: 0 }).should(
    'not.exist')` against a selector that appears at ~100ms — does the inner
    function run exactly once or zero times, and does the trailing `.should()`
    claim an independent `defaultCommandTimeout` budget? Do NOT record the
    asymmetry as removable until that runs.

17. **`cy.as(name, { type: 'static' })` (12.4.0) is a DOCUMENTED FREEZE — the
    conceptual twin of `ProduceBox`.** *typings :3145-3151*: a `'query'` alias
    "re-runs all queries leading up to the resulting value so it's always
    up-to-date"; a `'static'` alias is "read once when the alias is saved and is
    never updated". Worth knowing because it names, in Cypress's own vocabulary,
    exactly what `actionChain`'s boxing does — and because the whole point of
    decision 20 is to STOP doing it. Not a candidate for adoption; a candidate
    for the *documentation* of why `ProduceBox` goes.

### Corroboration from the long-tail survey (does not change any verdict)

- **`Cypress.on('command:retry', (attrs, error) => …)`** — "fires whenever a
  command begins its retrying routines… generally includes the **actual error**
  causing the retry to happen." Strictly better diagnostics than the string the
  scan throws. GOTCHA if adopted: `Cypress.on` listeners are **never
  auto-removed** by Cypress (`cy.on` is per-test), and **`cy` commands cannot be
  issued inside a `Cypress.on` callback**.
- **Mid-chain `.should()` is a retry boundary**, and after it passes the subject
  is locked. The docs' own wording for the resulting failure matches probe A's
  P1/B8 error verbatim in shape: *"…failed because the page updated as a result
  of this command, but you tried to continue the command chain. The subject is
  no longer attached to the DOM, and Cypress cannot requery the page after
  commands such as `cy.children()`."* Directly names `actionChain()`.
- **Only commands BEFORE a non-query command retry; commands execute once.**
  The formal statement of probe A's P2/P3.
- **`Cypress._` (LoDashStatic, *typings :351*) is the only useful bundle
  member** — the docs' own query examples use `_.isString` / `_.isPlainObject`
  for argument validation. `Cypress.$`, `.minimatch`, `.sinon`, `.Promise`,
  `.Blob`, `.Buffer`: no use.
- **`Cypress.testingType` / `isCy` / `isBrowser` / `arch` / `platform` /
  `version`** all exist (*typings :419-594*) — pure introspection, nothing to
  delete.
- **The `cy.then` docs confirm the existing design**: "The `.then()` callback is
  **not** retried and does not add retry-ability protection. The element
  reference captured by `.then()` can become stale." That sentence is decision
  15's limitation, stated by Cypress.
- **`cy.contains` cannot replace `textCandidates`** — it "yields at most one
  element… asserting a `length` greater than `1` throws an error", so it cannot
  produce the *set* of candidates. Options are `matchCase` (4.0.0, default
  `true`), `includeShadowDom` (5.2.0), `log`, `timeout`. Keep our matcher.
- **`cy.root()`** is a query, safe to chain, yields `<html>` (or the `.within()`
  subject). Confirms decision 20's reading that `runtime.root()` is `cy.root()`
  and that the root is stable — the freeze, not the root, was the bug.
- **The docs' official iframe pattern** is
  `cy.get(sel).its('0.contentDocument.body').should('not.be.empty').then(cy.wrap)`
  and "works for same-origin iframes only". Confirms the existing approach;
  nothing to delete.

### Corrections to this session's own earlier claims

- **`Cypress.require(id)` was rejected for the wrong reason.** I wrote that
  injection "would solve the cross-realm problem at the source". It would not:
  the typings scope it to *"include dependencies within the `cy.origin()`
  callback"*, gated by `experimentalOriginDependencies`. **Wrong realm
  entirely.** The REJECT stands and is now better founded — it fails on
  correctness, not merely on coupling.
- **`Cypress.automation` is internal, not merely risky.** *typings :487-490*:
  "Fire automation:request event for **internal use**."
- **There is no `Cypress.env()` in Cypress 16.6.0.** Only the command
  `cy.env(keys, options?)` (*typings :2481-2483*) and `ConfigOptions.env`.
  Anything planned around a synchronous spec-realm `Cypress.env()` side channel
  for `scanOptions` will not compile.
- **The `experimental*` surface is exhaustive and irrelevant** (verified against
  the local typings): `experimentalCspAllowList`,
  `experimentalCspAllowedDirectives`, `experimentalInteractiveRunEvents`,
  `experimentalModifyObstructiveThirdPartyCode`, `experimentalOriginDependencies`,
  `experimentalRunAllSpecs`, `experimentalSingleTabRunMode`,
  `experimentalStrategy`, `experimentalStudio`, `experimentalWebKitSupport`.
  **None** touch queries, subjects, or retry-ability.
- **`Cypress.config()`** is spec-file-scoped, synchronous, and does not wait for
  prior commands; the only retry-relevant key is `defaultCommandTimeout`, and
  per-command `{ timeout }` is explicitly preferred. **Since 16.0.0 it THROWS
  during test execution** for `blockHosts`, `viewportHeight`, `viewportWidth`.

### Still open after the survey — the probe queue, in priority order

1. **`{ timeout: 0 }` for `ABSENCE_TOLERANT`** (item 16). Would collapse the
   strict/tolerant asymmetry into one query. Counting inner function +
   `cy.get(sel, { timeout: 0 }).should('not.exist')` against a selector
   appearing at ~100ms. Highest value: it decides whether consequence 3's
   "easy to get wrong" asymmetry is real or an artefact of not knowing about
   `timeout: 0`.
2. **Does `addQuery` throw on re-registration?** Docs silent, typings return
   `void`. Register the same name twice and read the error. The real
   implementation wants ONE generic query taking an op list rather than one per
   harness; B6 only proved a single registration is reusable across tests. The
   `keyof Chainable` typing means the generic name must be declared once in the
   augmentation regardless.
3. **Log-flood fix in practice.** Count `Cypress.on('log:added')` firings
   across N retries with and without `{ log: false }`, and decide between the
   documented flag and the docs' outer-`Cypress.log` + `cy.state('current')`
   trick (item 2 above).
4. **`{ type: 'static' }` alias behaviour** (item 17) — does
   `cy.get('@alias')` yield the detached node after a re-render? Only matters
   for writing the *documentation* of why `ProduceBox` goes.
5. **`Cypress.ensure` and `Cypress.dom` realm-safety** — items 4 and 5.
6. **Cost of ~50 `computeAccessibleName` / `roleCandidates` calls per
   assertion.** ~16ms/retry is nothing for pure-JS `applyOps`, but the ARIA
   name path has never been measured and `dom-accessibility-api` is not free.
7. **Whether any currently-passing test passes *because* of the freeze.**
   Removing it is the point of the change, but the blast radius is unmeasured.

## Session 28 (2026-12-21) — the Phase 0 probes: three blocking questions, answered

Two throwaway probe rounds, both run outside `specPattern`
(`pnpm exec cypress run --config "specPattern=src/cypress/probe.cy.ts"`) and
deleted after this entry is written — the rule from session 26: a probe whose
answer matters is recorded here before the file goes. Round 4 was staged by the
previous window and run at the start of this one; round 5 was written here.

### Round 4 — the runner does not auto-log custom queries

A/B on the same chain with a `Cypress.on('log:added')` census:

- baseline `cy.root().should('have.length.greaterThan', 0)` → 3 entries per
  test: `visit|root|assert`.
- the same chain with a custom query in the middle → the **identical** 3
  entries. The query command contributes **zero** `log:added` entries.
- `runs=1` on the query: the assertion passed first pass, so this round measures
  logging only, not retries.

Round 3's hint ("3 log entries for the whole chain") is confirmed; its
"`{ log: false }` oddly ADDED entries" observation is moot — round 5 shows
there is no query log entry for the flag to suppress.

### Round 5 — re-registration, `timeout: 0`, and the retry-event census

(A) **Re-registration throws, at registration time, and the first
registration wins.** A second `addQuery('probeRR', …)` in the same bundle
threw `CypressError: \`Cypress.Commands.addQuery()\` is used to create new
queries, but \`probeRR\` is an existing Cypress command or query, or is
reserved internally by Cypress.\n\n If you want to override an existing command
or query, use \`Cypress.Commands.overrideQuery()\` instead.` — thrown
synchronously at the `addQuery` call (caught at module scope there); the first
body stayed live (`rrRan=B1`). Consequences: the generic scan query must be
registered **exactly once per bundle** (a module-scope singleton is enough —
each spec is its own bundle); the chosen name must avoid native command names
and the reserved set; anything that needs a second registration must use
`overwriteQuery` deliberately.

(B) **`this.set('timeout', 0)` means ONE invocation.** An always-empty scan
under `timeout: 0` ran `t0Runs=1`; the default-timeout control over the same
chain ran `defRuns=237` in 4000ms (~17ms/invocation). The retry-ability
guide's "essentially disables retrying the query" is exact at 0, not soft
language. Queue item 1's payoff: decision 20 consequence 3's strict/tolerant
asymmetry CAN collapse — a single invocation is precisely `hostChainOrEmpty()`'s
current semantics, so the tolerant path may share the strict query by invoking
it with `timeout: 0`. Whether to actually do so is a Phase 1 design choice.
Probe caveat: the fail-event message came back `[object Object]` (the event's
error object carried no `.message`), so no timing was extracted — the inner-run
count is the verdict.

(C) **There is no log flood.** Census on a retried query under a 300ms budget:
`censusRuns=18`, `command:retry` fired **17** times, `log:added` =
`[visit|root|assert]` — 3 entries, identical to the no-query baseline. Retries
fire `command:retry`, not log entries; session 27's "49–93 retries per
assertion" was a retry-event count, not a log count. Decision 21's
"`{ log: false }` adopt" has no target in `log:added`: moot, not rejected.
Queue item 3 CLOSED with no work.

### Probe queue status after Session 28

Items 1, 2 and 3 are CLOSED above. Items 4 (`{ type: 'static' }` alias), 5
(`Cypress.ensure` / `Cypress.dom` realm-safety) and 6 (ARIA re-scan cost)
remain evaluate-only and non-blocking. Item 7 (freeze-dependent tests) is not a
probe question: the suite run after the conversion settles it.

### Round 6 (Session 28, cont.) — the retry gate, measured

One probe round, four tests, all verdicts from inner-run counters captured
inside `.then`/`cy.then` (an earlier capture placed synchronously in the test
body read `runs=0` — the test function returns before the queue drains; that
artifact is the only measurement trap in this round).

- **(G1) The assertion IS the gate when one follows.** `probeScan` of an
  always-absent marker followed by `should('not.exist')`: `runs=1`, passed.
  The inverted-gate design (return the empty match set, let the assertion
  decide) is confirmed end-to-end: an absence-tolerant assertion passes on the
  FIRST invocation; a presence assertion retries the query until it passes or
  the timeout expires.
- **(G2) With NO assertion downstream, the gate is non-emptiness.** Late node
  appended at ~800ms, chain `root().probeScan(late).then(capture)`:
  `runs=51`, `len=1`, `nodePresent=true`, `atMs=826`. The query retried ~51
  times (~16ms apart) and the `.then` received the late node. Consequence for
  the adapter: `actionChain`'s action path (`.click()`, `.trigger(...)`,
  `.type(...)`, value assertions) gets native-like late-host waiting for FREE
  — no assertion needs to be synthesized, and the `ProduceBox` freeze in
  `actionChain` (environment.ts) can go.
- **(G3) The action path works under the gate.** Late button +
  `.trigger('click')`: `runs=52`, the click handler fired
  (`data-clicked=yes`). B5's "subject stays live for downstream commands"
  re-confirmed in the shipped query shape.
- **(G4) Emptiness-as-predicate converges.** Inner returns empty until
  `runs>=3`, then the node; `.then` downstream: `runs=4`, `len=1`. A
  predicate can live INSIDE the query (return the empty match set while the
  predicate fails), which makes `untilChain`'s predicate retry expressible as
  a query. Curiosity, non-blocking: first non-empty at run 3 but the chain
  observed 4 runs — one extra invocation after a non-empty return with a
  `.then` consumer; G2 (first non-empty at run 51) showed 51, G3 52. The
  off-by-one appears only on some chains; harmless either way.

**Gate model (settled):** the runner re-invokes the query until EITHER the
following assertion passes (when one follows) OR the returned subject is
non-empty (when no assertion follows), up to the timeout; `timeout: 0`
(verdict B) forces exactly one invocation. This is the complete contract
Phase 2 wires against:

- strict host scan under a user assertion -> query, inverted gate (G1 shape);
  miss = timeout = the assertion's failure, so `produce()`'s
  "Timed out waiting for element matching" throw inverts to the query's
  timeout banner;
- action path with no assertion -> query, non-emptiness gate (G2/G3 shape);
- `untilChain` predicate -> predicate folded into the query inner (G4 shape);
- `hostChainOrEmpty` and `visibleChain` stay immediate single scans — the
  task constraint stands even though verdict B showed `timeout: 0` COULD
  express them as queries; not doing so keeps the immediate path free of
  queue-subject semantics.

### Phases 1–3 (Session 28, cont.) — the conversion landed

The strict host scan is now the registered native query `harnessScan`
(environment.ts): the gate is INVERTED per decision 21's conversion trap — a
miss returns the empty match set (`Cypress.$([])`), never a throw, and the
runner's own timeout banner replaces the adapter's. Observed replacement
message (pinned in the specs, never guessed):

    Timed out retrying after Nms: Expected to find element: `undefined`, but never found it.

- `produce()`: immediate path keeps `root().should(cb)`; strict path rides
  `runtime.scan(ops, timeout, predicate)` → `harnessScan`. The old
  "Timed out waiting for element matching: <ops>" throw is gone, with it the
  `describeOps` helper.
- `actionChain`: box-capture freeze deleted — the action command chains
  straight onto the query subject (G2/G3 non-emptiness gate), so a late host
  is waited for natively.
- `untilChain`: the predicate folds INTO the query (G4); an async predicate
  throws inside the query, which IS the retry signal (B4).
- Per-assertion timeout now bounds the WHOLE retryable unit (scan AND the
  forwarded assertion) via `this.set('timeout', …)` on the query — decision
  16's residual is resolved in the same edit; the `root(options)` propagation
  workaround is deleted and `CypressRuntime.root()` takes no options again.
- `ABSENCE_TOLERANT` / `hostChainOrEmpty()` / `visibleChain()` stay immediate
  single scans, unchanged.
- adapter.test.ts's fake deliberately still throws the OLD message (the fake
  has no queue/budget): documented divergence, its three pins unchanged.
- Pins: adapter.cy.ts 31→33 — "re-queries a host replaced mid-retry" (proves
  the scan-once fix) and "bounds the forwarded assertion with the query
  timeout" (`{ timeout: 500 }` → failure "after 500ms").
- Fragments updated to observed reality: matrix.ts cyHarness ×4
  (`/but never found it/i`), adapter.cy.ts ×5 (`'Timed out retrying'`).
  cyNative/pw* fragments untouched.

### Phase 4 (Session 28, cont.) — the native-query oracle: verdicts

`src/conformance/oracle.cy.ts` (PERMANENT, in `cypress.config.ts`
specPattern): the harness `getByRole` engine is diffed against Cypress
16.6's NATIVE `cy.getByRole` on `/conformance.html` — decision 21 item 6's
"costs nothing but a spec" oracle. 21 oracle-able cases (ACCN 13 + ROLE 15,
minus the 7 carrying a state/level filter the native options surface cannot
express) × 3 tests (harness read / native read / compare) = 63 tests.

**Runner facts read off the local 16.6.0 typings and probes:**

1. `getByRole` is the ONLY native getBy* — no getByLabel / getByText /
   getByAltText / getByTitle / getByTestId / find* / queryBy* in the
   typings. The matrix's label and text dimensions have no native counterpart.
2. Native option surface is `name` / `hidden` / `native` only — no
   checked/pressed/expanded/selected/level/exact.
3. A native string `name` "must match the whole name"; the oracle therefore
   lowers every harness TextMatch string to a RegExp (exact → `/^…$/`
   case-sensitive, non-exact → `/…/i` substring) so the diff tests name
   COMPUTATION, not string semantics. RegExp names pass through.
4. `native: false` rides every native read — it only widens (implicit +
   role-attribute roles), matching the harness engine, and lets
   role-div-button participate without per-case special-casing.
5. Native `getByRole` is NOT strict and NOT first-only: it resolves ALL
   matches in document order (throwaway probe: unscoped `combobox` →
   `count=2 marks=role-select,state-select`; probe deleted after recording).
   The harness's first-match READ therefore agrees on `mark`.

**Verdict: 20 of 21 cases AGREE.** One divergence, already adjudicated by the
matrix, allowlisted in the oracle with its rationale:

- `accn-prefill-placeholder` — the harness falls back to the `placeholder`
  attribute as a textbox name LAST RESORT (the decision-21 survey's backend
  bug fix, PW-conformant; matrix pins `allAccnOk`). Native cy computes NO
  name for the empty textbox (dom-accessibility-api strict accname excludes
  placeholder). The harness deliberately tracks Playwright here, NOT
  Cypress-native — do not "fix" aria.ts toward the native engine; the PW
  adapter would regress.

Everything else conforms on both engines, including the high-stakes name
computation: accname source precedence (aria-label > label > title >
placeholder), labelledby concatenation ('Full Name'), hidden-text exclusion
from the computed name (accn-hidden-excluded fails on BOTH engines),
ARIA-tree exclusion of display:none candidates, `<a>`-without-href is not a
link, `input[type=button]` value as name, and title-as-last-resort.

Stale comments corrected: matrix.ts dimension 6 and conformance.cy.ts
dimensions 4/6 headers no longer claim "raw cy has no role/accessible-name
engine" — the cyNative ABSENCE in the matrix is a structural choice (the
three-path shape), and the native engine is diffed in oracle.cy.ts.

### Session 28 verification (final counts)

- `pnpm exec tsc --noEmit`: **clean** (one TS2304 along the way: the `cypress`
  package is not a dependency, so `Chainable<Subject>` does not compile —
  the bare `Chainable` cast at the fromGlobalCy boundary is the fix).
- `pnpm exec playwright test`: **214 passed (1.2m)** — unchanged throughout;
  the "must not affect core or playwright" constraint held.
- `pnpm exec cypress run`: **218 passing, 0 failing (2:11)** — adapter.cy.ts
  33, conformance.cy.ts 122, oracle.cy.ts 63.

## Session 29 (2026-12-22) — the spec-pattern footgun, and the opt-in native getByRole overwrite

Two changes, both user-directed after the session-28 close.

### The specPattern footgun, closed

`cypress.config.ts` listed its three specs EXPLICITLY — the session-28 oracle
was invisible to `cypress run` until it was added by hand. The list is now a
glob, `'src/**/*.cy.ts'`, with the failure mode recorded in a comment.
Verified: the full run picks up exactly the real specs (218 at the time; 224
after the session's new pin spec). Probe/scratch specs must not be left
under `src/` — the glob runs everything there (the archive rule from 2026-12-18
still applies).

### Decision 23 — `Cypress.Commands.overwriteQuery('getByRole', …)`, opt-in, hybrid

The user asked whether the harness's functionally fuller `getByRole` could
replace the native one. Surveyed and built as an OPT-IN export,
`overwriteNativeGetByRole()` in `src/cypress/environment.ts`; deliberately NOT
called by `fromGlobalCy`.

- **The API.** `overwriteQuery` (the docs' History table misspells it
  `overrideQuery` — LEDGER session-27 survey already pinned that). The
  replacement receives the native `originalFn` injected, so the true native
  engine stays recoverable: the overwrite captures it into
  `capturedNativeGetByRole()`. That defuses the oracle-killer — the oracle
  diffs harness vs native and never loads the overwrite, so it is untouched;
  if the overwrite ever goes default-on, the oracle can diff against the
  captured original.
- **Hybrid mapping** (`mapNativeGetByRoleOptions`, exported and unit-pinned):
  `name` string/RegExp → harness; `hidden: true` → `includeHidden`;
  `native: false` is the harness's natural mode (no mapping); harness-only
  `exact`/`checked`/`expanded`/`pressed`/`selected`/`level` pass through.
  UNEXPRESSIBLE → delegate to the native original: explicit `native: true`,
  number-form `name`, function-form `name`.
- **Why opt-in.** The harness accname makes placeholder a last-resort name
  (PW-conformant, the oracle's allowlisted divergence); native is strict.
  Default-on would silently change a documented public API for every user.

Runner facts, all probed on Cypress 16.6 (throwaway
`src/cypress/probe-overwrite.cy.ts`, verdicts recorded here, spec deleted):

1. A chain-ROOT query receives `subject === undefined`
   (`subj=[object Undefined]`).
2. 16.6's `$Command` instance exposes only `attributes` and `state`, and
   `state` is a STRING — there is no `this.doc` and no callable
   `this.state('document')`. (Older Cypress commands had both; do not reach
   for them.)
3. `cy.state('window')` from inside the overwritten query returns the AUT
   window (`win=Window doc=9 qsa=function`) — the root-subject fallback. It
   is read PER INVOCATION because `visit` swaps the document under the same
   window. The runner-realm `document` is the wrong realm.
4. The native body READS `this` (`setUpGetByRole → logQuery` does
   `this.set`; a free call throws `Cannot read properties of undefined
   (reading 'set')`). Delegation must be
   `originalFn.call(this, role, options)` and the inner subject fn
   `inner.call(this, subject)`.

Pins: `src/cypress/overwrite.cy.ts` (6 tests) — singleton registration +
capture-not-until-first-use, the pure mapping table (expressible and
unexpressible), harness-only `checked` filtering (native would ignore the
option and return both checkboxes), the harness accname semantics
(placeholder-as-name resolves `accn-prefill`), function-name delegation to
native (resolves `accn-arialabel` — the harness `matchesText` cannot consume
a function, so passing proves the delegate path), and capture-after-first-use.

### Session 29 verification (final counts)

- `pnpm exec tsc --noEmit`: **clean** (two errors mid-flight: an
  `unknown`→`Element` array cast, and the deleted probe's `this` typing).
- `pnpm exec playwright test`: **214 passed (1.2m)** — unchanged; the
  constraint held.
- `pnpm exec cypress run`: **224 passing, 0 failing (2:11)** — adapter.cy.ts
  33, conformance.cy.ts 122, oracle.cy.ts 63, overwrite.cy.ts 6.

## Session 30 (2026-12-22) — dropping ProduceBox: the immediate paths ride the query

### The question

Item 16 / queue item 1 left `{ timeout: 0 }` as the one fact that could collapse
the strict/tolerant asymmetry: if `timeout: 0` means exactly one invocation
(round 5 verdict B), `hostChainOrEmpty()` could share the strict `harnessScan`
query instead of keeping its own `should(cb)` + `ProduceBox` capture. Round 5
also left a caveat: its always-empty `timeout: 0` chain produced a **fail
event** (`[object Object]` — the event's error carried no readable message), so
the verdict was invocation count only, not the pass-through-vs-fail behaviour
the ship shapes need.

### Probe — `src/cypress/probe-emptysubject.cy.ts` (throwaway, deleted after this entry)

Five shapes against the REAL registered `harnessScan` (ops
`[{op:'locator',selector:'[role="dialog"]'}]`, fixture.html, dialog absent
until the trigger click). Reporting rule learned the hard way: `console.log`
from the spec realm does NOT reach the `cypress run` terminal, and a trailing
`cy.then` is skipped after a command failure — so a failure verdict must be
encoded as the test's own pass/fail via the `expectFailure` listener pattern,
with timing assertions INSIDE the `cy.on('fail')` listener. One probe bug:
issuing `cy.log`/`expect` inside a `.then` callback and returning a synchronous
value is rejected ("you invoked 1 or more cy commands but then returned a
synchronous value") — the callback must return a plain value only.

| # | shape | verdict |
| --- | --- | --- |
| T1 | absence + `scan(ops, 0)` + `should('not.exist')` | **PASS, 70ms** — the assertion IS the gate at `timeout: 0`; the empty `Cypress.$([])` subject reaches chai and `not.exist` passes on the first invocation. `hostChainOrEmpty` ship shape confirmed. |
| T2 | absence + `scan(ops, 0)` + `.then(read subject)` | **FAILS FAST, <30ms** — with a `.then` consumer the gate is NON-EMPTINESS, and at `timeout: 0` the budget expires with the empty subject: the chain fails (round 5's `[object Object]` event was this shape). A never-failing immediate read CANNOT ride the query this way. |
| T3 | absence + `root().then(sync scan)` | **PASS** — `.then` on the root has NO gate: the callback runs once, the sync scan yields `[]`, the chain resolves `false`. Never fails. `visibleChain` ship shape confirmed. |
| T4 | rendered host + `scan(ops, 0)` + `should('not.exist')` | **FAILS FAST (<1500ms asserted inside the listener; whole test 98ms)** with `not to exist in the DOM` — consequence 3's B3 trap (4s budget burn waiting for the node to disappear) does NOT apply at `timeout: 0`. |
| T5 | rendered host + `root().then(sync scan)` | **PASS, 89ms** — resolves `true`. |

### Design consequences

1. **`hostChainOrEmpty()` becomes `runtime.scan(ops, 0)`** — no `.then`, no
   box: the query's subject is already the jQuery collection (empty on a miss,
   `Cypress.$(found)` on a hit), and the forwarded absence-tolerant assertion
   gates it (T1/T4). The strict/tolerant asymmetry of decision 20 consequence
   3 COLLAPSES after all — one query, two budgets.
2. **`visibleChain()` becomes `root().then(($roots) =>
   isVisibleSubject(scanOps(ops, $roots)))`** — a sync scan inside `.then`,
   which unlike the query has no non-emptiness gate (T2 is why). Still ONE
   immediate read, still `false`-on-absence.
3. **`ProduceBox` is deleted.** Both immediate paths no longer capture from
   inside a `should(cb)`; the box's only reason to exist is gone. `produce()`
   loses its `box` parameter entirely.

### Verification (session 30)

| command | result |
| --- | --- |
| `pnpm exec tsc --noEmit` | clean |
| `pnpm exec playwright test` | **214 passed** (unchanged — core/playwright untouched by design) |
| `pnpm exec cypress run` | **224 passing / 224** — conformance.cy 122, oracle.cy 63, adapter.cy 33, overwrite.cy 6 |

Probe spec deleted after the verdicts were recorded (specPattern is a glob
`src/**/*.cy.ts` — no scratch spec may survive under `src/`). The dead
`runtime.jquery` seam (interface + `fromGlobalCy` wiring + test fake) was
removed with ProduceBox: the multi-match subject now arrives from the query
itself, so no `Cypress.$` wrap is needed at the seam.

## Session 31 (2026-12-22) — the absence-tolerant seam is collapsed

User: "recheck whether the absent-tolerant paths still need this seam, it
may not be needed anymore" — and on the finding, "This is not a tradeoff,
this is expected behaviour, parity with Cypress as mentioned. Collapse it."

**The experiment.** `hostChainOrEmpty()` temporarily reverted from
`runtime.scan(ops, 0)` to `runtime.scan(ops)` (the strict, default-timeout
query — i.e. what the absence branch would collapse into) → **cypress
224/224**, unchanged; adapter.cy.ts 21s→25s (one failing `not.exist` on a
rendered host now burns the full timeout instead of failing fast — the ONLY
observable difference). No spec asserts latency (grep: no `elapsed`/`Date.now`
/`performance.now` anywhere in the specs).

**Why the strict query covers every absence case.** The gate model does the
work: the forwarded assertion IS the gate, so on an ABSENT host the first
invocation's empty jQuery subject satisfies `not.exist`/`not.be.empty`/etc.
with no retries — `timeout: 0` was never what made them pass. And a FAILING
absence assertion (`not.be.visible` control, callback shape,
`not().should('exist')`, `not.exist` on a rendered host) burning the full
timeout is native parity: `cy.get(rendered).should('not.exist')` burns it
natively too. Session 30's T4 "fail fast" was a divergence, not a
requirement.

**What was removed** (Cypress-only; core/playwright untouched):
- `hostChainOrEmpty()` and the `ABSENCE_TOLERANT` set — the proxy's
  `absence ? hostChainOrEmpty() : hostChain(scanOptions)` branch is ONE
  path; absence-tolerant names now also get `{ timeout }` scan-option
  threading (harmless, arguably more native).
- The enumerated-set knowledge (41-chainer probe, the dead `not.detached`
  entry) survives here and in session 25's entry; the dimension-9 CONTROL
  pin still guards the parity line — if absence handling ever leaks past the
  existence names, `not.be.visible` on an absent host resolves 'ok' and the
  pin fails.

**Supersedes:** decision 20's consequence 3 ("hostChainOrEmpty must not
become a default-timeout query" — the B3 trap only ever applied to FAILING
assertions, and the burn there is expected); decision 24's "hostChainOrEmpty
ship shape confirmed" (T1/T4 probed the shape, but the strict shape is
equally conformant and simpler). **Stands:** session 30 T2/T3 — `visibleChain`
still cannot ride the query (a `.then` consumer fails on an empty subject
even at `timeout: 0`); `timeout: 0` simply has no production caller now.

### Verification (session 31)

| command | result |
| --- | --- |
| `pnpm exec tsc --noEmit` | clean |
| `pnpm exec playwright test` | **214 passed** (unchanged) |
| `pnpm exec cypress run` | **224 passing / 224 (2:11)** — conformance.cy 122, oracle.cy 63, adapter.cy 33, overwrite.cy 6 |

## Session 32 (2026-12-22) — the then-fold investigation: probed, then abandoned

### The question

Whether the `then` chain is collapsible — an action returning a harness
consumed directly (`open().should(...)`) without a `then`, and whether a bare
`.then()` acts as an identity passthrough (`then(a => a)`).

### Probe — `src/cypress/probe-thenfold.cy.ts` (throwaway, deleted after this entry)

`pnpm exec cypress run --spec src/cypress/probe-thenfold.cy.ts`:
**4 passing / 3 failing (2s)**, exit 3 — the three failures are the
diagnostics/findings, not regressions. Verdicts:

- **T1 ✓** — interleaved `action(); harness.should(...)` chains need NO
  `then` at all: bare drainable statements enqueue at construction, forwarded
  harness assertions enqueue independent scan chains at call time, and queue
  order == call order; the lazy re-rooted scan makes stale harness references
  harmless. The laziness premise is confirmed.
- **T2/T3 ✓** — a command enqueued from a `then` CALLBACK runs INLINE, ahead
  of later pending top-level statements (forward and mirror case both green).
- **T4 ✗ (diagnostic)** — two sibling `.then` links on ONE drainable chain
  poison each other: the second link's subject is the jQuery object left by
  the first link's enqueued assertions (`ctor=jQuery should=undefined`), not
  the harness. Deferred-then forwarding is unsound for >1 forwarded call.
- **T4b ✗ (diagnostic)** — a single `.then` link's done-value subject IS the
  harness proxy (`should=function instanceOfDPart=true hasHost=true
  keys=[environment]`).
- **T5 ✗ (finding)** — bare `.then()` FAILS:
  `TypeError: Cannot read properties of undefined (reading 'apply')`. Cypress
  requires a callback; it is NOT equivalent to `then(a => a)`.
- **T6 ✓** — `.then((a) => a).should('be.instanceof', DPart)` passes — chai
  `instanceof` sees through the Proxy. Caveat: object-level assertions only
  (the subject is the harness, not the DOM element; `have.text` would fail).

### Verdict — then-fold abandoned

The user rejected the fold implementation ("too complicated") and abandoned the
direction ("Cancel that, I'm abandoning the then fold approach"). The only
viable fold shape would require the drainable to know the result harness at
construction (capture a harness-like `final`-step value, return a hybrid
drainable/harness + type intersection) — **do not resurrect it without an
explicit user instruction.** The adapter is untouched; session 31's state
stands.

### Verification (session 32)

No production code changed; the trio was not re-run (probe-only session).
Probe rerun for the record: **4 passing / 3 failing (2s)**.

## Session 33 (2026-12-22) — the three-package restructure, a power loss, and a `toHave` defect the smoke test caught

### The restructure

The repo went from one package to a pnpm workspace of three publishable
packages under `@antischematic/` (core, playwright adapter, cypress adapter),
plus the private `packages/conformance` matrix. No bundler: plain `tsc` emit
per package, `target es2022` / `module esnext`, `dist/` mirroring `src/` with
source maps and declarations. Peers, not direct deps — `@playwright/test` and
`cypress` are peers of their adapters, core is a peer of both, and the only
real dependency in the workspace is `dom-accessibility-api` in the cypress
package. Discovery prose moved out of the source into 12 adjacent `.mdx` files;
the public surface gained TSDoc.

A build step now joins the test workflow, because the adapters import core by
package name, which resolves through the exports map to `dist`. The dev-only
`paths` map that makes `tsc --noEmit` work before any `dist` exists must stay
in the root `tsconfig.json` and **must not** move to `tsconfig.base.json` —
a per-package build inheriting it resolves siblings to `packages/*/src/*.ts`,
and `rootDir: src` then rejects the out-of-root file with TS6059.

Two emit facts were established rather than assumed. TS 7.1.2's
`rewriteRelativeImportExtensions` rewrites `.ts` → `.js` in JS emit but leaves
`.ts` specifiers in **declaration** emit; that is harmless, because TypeScript
resolves a `.ts` specifier inside a shipped declaration to the sibling `.d.ts`
under `moduleResolution` bundler, node16 and nodenext alike (verified with a
minimal repro plus a negative control confirming the type genuinely flows
through). And `MakeMatchers` is not exported from `@playwright/test`, so the
locator-matcher object cannot be named directly — the
`typeof baseExpect extends (actual: Locator) => infer R` extraction yields
`never`.

### The power loss

A hard crash with power loss wiped `/tmp` (the scratch smoke project and the
tarball directory) but left the repo tree intact: `git fsck --connectivity-only`
clean, no stray probe/backup files, no zero-byte sources, `LEDGER.md` a pure
rename against `HEAD`. Everything in `/tmp` was recreated and the whole
verification re-run in the foreground — a pre-crash pass is not evidence about
the tree that exists now.

### Finding — `toHave` could never pass under `.not`

The smoke consumer, driving the **packed tarballs** rather than workspace
links, failed on its first assertion of the negated form:

```ts
await expect(environment).not.toHave(Button.with('Cancel'), { timeout: 300 });
// Error: Match found for harness query   ← the SUCCESS message, under .not
```

Root cause, read out of `playwright@1.66.1`'s `lib/matchers/expect.js`
(`callMatcherAsStep`'s finalizer):

```js
if (result.pass === !!info.isNot) { /* throw ExpectError */ }
```

Playwright does not invert a custom matcher's `pass`. It requires the matcher
to report the **positive** outcome and fails whenever `pass === isNot`.
`toHave` returned `{ pass: true }` unconditionally, so under `.not` the test
held and the assertion failed whatever the page looked like. Fixed by returning
`pass: !negated` with a negation-specific message. The `hidden`/`visible`
wait selection was already right — Playwright counts an absent element as
hidden, which is what makes `not.toHave` mean "does not resolve to a visible
element" rather than "is absent".

**Why it survived 32 sessions: no spec in the repo imported `./expect.ts`.**
`toHave`, the package's headline matcher, had zero tests; the only references
were a TSDoc `@example` and `expect.mdx`. And `expect.mdx` asserted the bug
was intended — "The matcher always returns `pass: true`" — which is why nobody
questioned it. That sentence is now replaced, and
`packages/playwright/src/expect.test.ts` (5 tests) is the first spec to import
the matcher. Reverting `pass: !negated` to `pass: true` fails exactly the two
negated-positive tests, so the pin is real and not vacuous.

### Finding — overloaded Playwright matchers cannot be re-declared

Separate, and **not fixed** — it is a public-API redesign, not a packaging
concern. `packages/playwright/src/expect.ts` re-declares each locator matcher
as `(subject, ...rest: Parameters<BaseMatchers[key]>) => …`, and `Parameters<>`
keeps only the **last** signature of an overloaded function type. Playwright
then collapses it again: its own
`ToUserMatcher<F, R> = F extends (first: any, ...args: infer Rest) => infer R`
also keeps only the last. So `toHaveAttribute` is typed as the presence-only
`(name, options?)` overload and the value-carrying form does not compile:

```
await expect(save).toHaveAttribute('data-mark', 'ok');
// error TS2559: Type '"ok"' has no properties in common with type
// '{ signal?: AbortSignal | undefined; timeout?: number | undefined; }'
```

Three members of the re-declared set are affected: `toHaveAttribute` (2
signatures), `toHaveScreenshot` (4), `toMatchAriaSnapshot` (4). Verified
working: `toBeVisible()`, `toHaveText('Save')`,
`expect(save.host).toHaveText('Save')`, `toContainText('ave')`,
`toHaveCount(1)`, `toHaveAttribute('data-mark')`, `not.toHaveAttribute('open')`.
Declaring the overloads in `ExtendedMatchers` cannot repair it, because
Playwright strips them. This is pre-existing — `HEAD`'s `src/playwright/expect.ts`
has the identical `Parameters<>` mapping — session 33 only surfaced it by
writing a TSDoc example that used the broken form.

### Verification (session 33)

Run twice in the foreground: once to re-establish the post-crash baseline, and
again after the `toHave` fix landed.

| command | result |
| --- | --- |
| `pnpm install --frozen-lockfile` | "Lockfile is up to date", supply-chain policies pass (195 entries), pnpm v12.4.1 |
| `pnpm exec tsc --noEmit` | clean |
| `pnpm build` | clean — core 11 js + 11 js.map + 11 d.ts + 11 d.ts.map = 44 files; playwright 3+3+3+3 = 12; cypress 4+4+4+4 = 16; **0 test files in any dist**; 0 `.ts` specifiers in emitted JS |
| `pnpm exec playwright test` | **219 passed (1.2m)** — the plan's 214 unchanged, plus 5 new `expect.test.ts` |
| `pnpm exec cypress run` | **224 passing / 224 (2:11)** — conformance.cy 122, oracle.cy 63, adapter.cy 33, overwrite.cy 6 |
| `pnpm pack` ×3 | each tarball = `dist/` + `logo.svg` + `README.md` + `package.json`, nothing else |
| smoke consumer vs the tarballs | `tsc --noEmit` clean; `playwright test` **1 passed (361ms)** |

The playwright count moved 214 → 219 against the plan's "counts must not
move". The move is the plan's own acceptance step working: step 7 found a
defect, and the fix is unpinnable without a test. The constraint's intent
still holds — all 214 pre-existing tests pass unchanged and cypress is still
224/224.

**Licence:** MIT, elected by the user — the one question the restructure plan
left open rather than guessing at. Root `LICENSE` plus an identical copy in
each publishable package, `"license": "MIT"` in each of the three manifests,
and `"LICENSE"` added to each `files` array; `Copyright (c) 2026 Michael
Muscat`. Verified: all three tarballs now ship `package/LICENSE` alongside
`dist/`, `logo.svg`, `README.md` and `package.json`, with dist counts unchanged
(44 / 16 / 12), `pnpm install --frozen-lockfile` still clean, `tsc --noEmit`
clean, and the tarball smoke test still passing. The private root and
`packages/conformance` deliberately carry no `license` field.

## Session 34 (2026-12-22) — `createFlow` becomes internal, and the harness surface becomes `yield*`

The request, verbatim: **"Make createFlow an internal implementation detail.
Harness code must not rely on it directly. Ensure that Cypress works with
multiple `yield*` statements that are a combination of reads/actions.
createFlow should not be reachable on Harness or HarnessEnvironment
subclasses."** Four clauses, all four closed.

### The design move

`createFlow` was **deleted, not deprecated**. It left two places: the abstract
`createFlow(root: E): FlowBuilder<E>` on `HarnessEnvironment`, and the
`FlowBuilder` member on `Harness`. The capability that looked like it needed a
flow — waiting — did not: the flow vocabulary already had an `until` *step*, so
it moved onto the backend-neutral `action` seam as
`Harness.until(predicate, options?): Action<boolean>`
(`packages/core/src/harness.ts:154-158`), returning
`this.environment.action('until', this.host, [predicate, options])`. On
Cypress the predicate folds into the scan as a `should(cb)` retry unit
(`packages/cypress/src/environment.ts:1120-1127`), so the runner owns the budget
and the predicate receives a **synchronous** element view — raw reads, never
Promises. That is why `until` is `Action<boolean>` rather than a Promise-returning
method.

The flow *types* survive; only their reachability changed. `packages/core/src/public.ts`
narrows `export * from './flow.ts'` to `export { FlowTimeoutError } from
'./flow.ts';` — `FlowTimeoutError` stays public because it is the error a harness
author catches — and a new `packages/core/src/internal.ts` re-exports
`FlowBuilder`, `sequentialExecutor`, `DEFAULT_FLOW_TIMEOUT_MS` and the types
`FlowStep`, `FlowExecutor`, `FlowReads`, `FlowContext`. `package.json` declares
the `"./internal"` subpath, and the root `tsconfig.json` gains the matching
dev-only `paths` entry. `packages/core/dist/public.d.ts` contains **zero**
mentions of `FlowBuilder`; `internal.d.ts` re-exports it from `./flow.ts`,
keeping the `.ts` specifier in declarations that session 33's decision 28
already investigated and ruled a non-issue.

Each backend then keeps its recorder module-private, so nothing on an environment
hands one out:

- **Playwright** — `function flowAt(root: Locator)` at
  `packages/playwright/src/environment.ts:13`, and `action` is a method lookup:
  `(flowAt(host) as any)[name](...args)` at `:84-85`. The unit *is* the recorded
  `FlowBuilder`: awaitable (sequential interpreter) and `yield*`-able (the
  `Action` one-shot iterator), so no wrapper type is needed.
- **Cypress** — **no `FlowBuilder` at all.** `flowView`, `toChainable`,
  `flowQueue`, `compileFlowChain`, `createCypressFlowExecutor`, `createFlow` and
  `untilSync` are deleted; `action<T>` at `:1494-1499` is
  `new CypressUnit<T>(() => flowChain(host, name, args))`, a name→chainable
  switch (`:1068`). A `CypressUnit` is built eagerly — the constructor runs the
  factory — because an action invoked as a bare statement is the test's command
  (decision 10). The consequence for the pump is that **no flow case is left in
  `nativeChainable`**: every yielded value takes one of three branches, and a
  thenable must never reach `cy.wrap`.

The sessions-22-to-32 scope guard ("must not affect core or playwright") was
**deliberately lifted** — this task is about core, and Playwright's `action` seam
had to change with it. That is recorded as a deviation rather than left to look
like a breach.

### The conformance-spec migration

Seventeen call sites moved from `env.createFlow(loc).X(args)` to
`env.action<T>('X', loc, args)`: **8** in `conformance.test.ts`, **8** in
`conformance.cy.ts`, **1** in `oracle.cy.ts`. `matrix.ts` needed six prose
comments changed (`"harness flow "` → `"harness path "`) — the runner still
drives a flow internally, so only the *name* left the public surface.

`[CYPRESS_QUEUE]` is still consumed — eight sites in `conformance.cy.ts`
(`:143, :209, :272, :336, :373, :409, :515, :556`) and one in `oracle.cy.ts`
(`:88`) — but the argument is now an `env.action<T>(…)` unit that already owns a
`[CYPRESS_CHAINABLE]`, so the queued work is queue-linking that happens inside
the unit. Decision 11's stated prerequisite ("make `FlowBuilder` itself
queue-linkable") is therefore **moot**: `FlowBuilder` is not reachable from a
spec any more. The pin itself stands — `[CYPRESS_QUEUE]` must not be removed
until those nine sites have a first-class alternative.

**One real bug on the way.** The `getAttribute` rewrite dropped its
`'data-mark'` argument at five sites, and **55 of 221 playwright tests failed**
with:

```
Error: unexpected failure: locator.getAttribute: name: expected string, got object
```

The locator received the options object where a name string belongs. It was
caught only because the full output was captured and `✓`/`✘` counted separately —
a bare `tail` ending in `166 passed` reads as a clean pass, and the 55 failures
scrolled past it. Fixed at 5 sites in `conformance.test.ts` and 6 across
`conformance.cy.ts` + `oracle.cy.ts`. **Never judge a suite run by its tail.**

### Clause (c) — Cypress and multiple `yield*`

With no flow to record, the generator pump is the **only** carrier of a
multi-step composition on Cypress, so that is now pinned explicitly.
`LedgerPart.actAndRead()` in `packages/cypress/src/adapter.cy.ts:537-551` is five
sequential yields — action, read, read, action, read — with each resumed value
carried to the next step:

```ts
*actAndRead() {
  yield* this.click();
  const mark = yield* this.getAttribute('data-mark');
  const text = yield* this.textContent();
  yield* this.hover();
  const visible = yield* this.isVisible();
  return { mark, text, visible };
}
```

The test at `:589` asserts `{ mark: 'save', text: 'Save', visible: true }`
**and** that the page recorded `clicks === ['save']`. The second assertion is
the load-bearing one: a drain that resumed values but skipped the *action* would
still satisfy the first.

Why this was ever at risk is decision 12's first bullet — `driveChainable` steps
the generator **synchronously at build time**, so each `yield*` re-entry must
LINK the cached `[CYPRESS_CHAINABLE]()` chain and never push an already-consumed
generator onto a stack (which advances it past its first command). The
symptom back in session 23 was `expected 'called:undefined' to equal
'called:save'`. Removing the flow compiler did not change that mechanics, it
removed the fourth branch from `nativeChainable` that could have reintroduced
the `command_returned_promise_and_commands` failure by wrapping a thenable.

### Test-file churn

| change | detail |
| --- | --- |
| `packages/playwright/src/flow.test.ts` **deleted** | `git rm` refused ("staged content different from both the file and the HEAD") because the restructure is staged but uncommitted; plain `rm` used rather than `-f`, which would have discarded the staged addition silently. Status shows `AD`. |
| `packages/playwright/src/sequence.test.ts` **new** | 6 tests, 1:1 with the deleted file — the sequence/`yield*` behaviour, now named for what it tests |
| `packages/core/src/lowering.test.ts` **+2** | `FakeEnvironment.createFlow` → module-private `flowAt(root)`; new cases `until hands the predicate the harness host` and `read stores into the context returnWith consumes` |
| `packages/cypress/src/adapter.cy.ts` **+1 → 34** | the clause-(c) pin above |
| `packages/cypress/src/adapter.test.ts` | the last `createFlow` site rewritten promise-native: `await expect(host.textContent()).rejects.toThrow(/Timed out waiting for element matching/)` |

### The documentation pass

Eight files, so that no shipped page still describes `createFlow` as public:
`core/src/loader.mdx` (the environment-seam list now reads "`HarnessEnvironment`
(`action`, `keyboardPress`, `wrap`) stay behind it"), `core/src/flow.ts` (the
`FlowBuilder` `@example` rebuilt around a module-private `flowAt`, plus an
`@remarks` saying it ships only through `./internal`), `core/src/flow.mdx`
(internal banner; the WRONG/RIGHT snippet de-`this.flow`d),
`core/src/harness.mdx` and `core/src/environment.mdx` (Flow vocabulary marked
internal; the `createFlow(root)` row deleted from the Backend seams table),
`core/README.md` (Surface list drops `FlowBuilder`, gains `FlowTimeoutError`;
new paragraph on `…/internal`), `cypress/README.md` (generator example is now
`*close() { yield* this.getHarness(Closer).click(); }`; Notes rewritten around
chainables and `CYPRESS_QUEUE`), `playwright/src/environment.mdx` (section
retitled "The Action unit is the FlowBuilder — built module-private"), and
`cypress/src/environment.mdx` (status paragraph records that no `FlowBuilder`
reaches the pump).

A repo-wide `rg createFlow` afterwards leaves only historical records — this
ledger, `HANDOFF.md` — and four deliberate explanatory comments
(`core/src/internal.ts:5`, `cypress/src/adapter.cy.ts:585`, `core/src/flow.mdx:4`,
`core/src/harness.mdx:27`). **Zero hits in any code file and zero in any shipped
`dist`.**

### Packaging and the consumer smoke test

`pnpm pack --pack-destination /tmp/pack` ×3. The core tarball now carries
`dist/internal.{js,d.ts,js.map,d.ts.map}`; all three still ship
`package/LICENSE`. The scratch consumer in `/tmp/smoke` was installed from the
**tarballs**, not workspace links, and grew from 1 test to 3:

1. a real page driven end to end — `toBeVisible`, `toHaveText`, `toHave`,
   `not.toHave`, a click, and the page's own log asserted;
2. **the clause-(d) unreachability proof** — `core.FlowBuilder` is `undefined`,
   `FlowTimeoutError` is still a function, and `createFlow` is not an own
   property of `Harness.prototype`, `HarnessEnvironment.prototype`, or a harness
   *instance*. `Object.getOwnPropertyNames` rather than `in`, because `in` also
   matches an inherited member and a subclass could re-add it there;
3. a live `FlowBuilder` + `sequentialExecutor` pipeline through the `internal`
   subpath, `.read('slot', …)` → `'button'`.

`grep -rn createFlow /tmp/smoke/node_modules/@antischematic/` returns **nothing**.

Two corrections the smoke test forced before it ran: the internal-pipeline
assertion was first written vacuously (`.returnWith(({ reads }) => reads.mark ??
null)` expecting `null`, when there is no `mark` read at all), and
`pwExpect(FlowTimeoutError).toBeTypeOf('function')` does not compile —
`smoke.test.ts(32,30): error TS2339: Property 'toBeTypeOf' does not exist on type
'MakeMatchers<void, typeof FlowTimeoutError, {}>'`. Both fixed; the second became
`typeof FlowTimeoutError).toBe('function')`.

### Verification (session 34)

Every command run in the foreground, after the documentation pass landed.

| command | result |
| --- | --- |
| `pnpm install --frozen-lockfile` | exit 0 — "Lockfile is up to date", supply-chain policies pass, pnpm v12.4.1 |
| `pnpm exec tsc --noEmit` | exit 0, clean |
| `pnpm run build` | exit 0, all 4 packages Done — **core 12+12+12+12 = 48** (was 44; the new `internal.ts`), playwright 12, cypress 16; **0 test files in any dist**, 0 `.ts` specifiers in emitted JS |
| `pnpm exec playwright test` | exit 0 — **221 passed (1.2m)**, 221 `✓`, 0 `✘` |
| `pnpm exec cypress run` | exit 0 — "✔ All specs passed! 02:11 **225** 225 - - -"; conformance.cy 122, oracle.cy 63, **adapter.cy 34**, overwrite.cy 6 |
| `pnpm pack --pack-destination /tmp/pack` ×3 | core now ships `dist/internal.*`; all three ship `package/LICENSE` |
| `/tmp/smoke` (vs the tarballs) | `pnpm install` exit 0 ("Packages: +2"); `tsc --noEmit` exit 0; `playwright test` **3 passed (483ms)** |
| `grep -rn createFlow /tmp/smoke/node_modules/@antischematic/` | no matches |
| `git status --short` | 76 entries, all staged-but-uncommitted; branch `feat/cypress-refactor`, tip `a74027d` "wip" |

Count deltas, all additive: playwright 219 → **221** (`flow.test.ts`'s 6 tests
replaced 1:1 by `sequence.test.ts`; the +2 are the new `lowering.test.ts`
cases), cypress 224 → **225** (the clause-(c) pin), core dist 44 → **48**,
smoke consumer 1 → **3**. Nothing was dropped to make a number work.

### Process notes

`jbcontext search "createFlow"` was run first, per the Mandatory Search Rule, and
returned only pre-restructure paths at stale revision `temp_9c8fa98`; `rg` did
the actual lookup. **Second consecutive session with that deviation**, standing
reason unchanged: the index predates the restructure, so every path it returns is
wrong. The rule was honoured in form, not in effect.

Nothing is committed. The restructure and this session's work are staged but
uncommitted, on `feat/cypress-refactor` at `a74027d` "wip", and the user has not
asked for a commit.

## Session 35 (2026-12-22) — the logo: transparent, orange, and a blue `</>`

The request, verbatim: *"Change the logo, remove the background, make the hat
less geometric, and add a code bracket symbol to it with a pleasing contrast
color (I suggest blue at hat orange logo. Add more sparkles so it glitters"*.

Five sub-asks, all landed. **No code changed** — this is the first session in the
run that touches nothing but an asset, and it is worth recording precisely because
of that: the verification section below is a *checked* claim that the test suite
was unaffected, not an assumption.

### The request was ambiguous in two places, and both were resolved by reading

The user wrote "a pleasing contrast color (I suggest blue at hat orange logo)".
Two things follow from that phrasing.

First, **"hat orange" was not true of the mark**. The cone was purple
(`#8b83f5` → `#4b45c9`) on a dark indigo field. The phrase was read as a
description of the *target*, not the current state: an orange hat carrying a blue
bracket. Blue↔orange is the complementary pair, so that reading also delivers the
"pleasing contrast" the request asked for, which the alternative reading — keep
the purple cone, add a blue bracket — would not, because blue on blue-violet has
no contrast at all. **Recorded as HANDOFF deviation 17 and flagged to the user.**

Second, **the eyes had to go, and nobody asked for that**. The mark carried two
`<ellipse rx="26" ry="13">` eyes at cx 234 / 306, cy 262. They were the last
perfectly-geometric element in the drawing, which the request explicitly wanted
reduced, and they occupied exactly the region a `</>` needs. Removing them is an
interpretation. **Recorded as HANDOFF deviation 16 and flagged to the user** —
with the note that restoring them at cy 262 would collide, so a future session
should either move them above the bracket or move the bracket into the crown's
upper third.

### "Less geometric" made concrete

The request was a vibe; the work was four specific substitutions.

| Element | Before | After |
| --- | --- | --- |
| Hatband | two straight `<rect>`s — `#120f33` at y 238–286 and `url(#gold)` at y 326–376 | one curved band, `M104 316C180 348 332 348 408 316L408 362C332 396 180 396 104 362Z`, whose edges **dip at the centre** the way a real hatband does in perspective, plus a `#ffd479` trim stroke along its top edge |
| Brim | two perfect `<ellipse rx="178" ry="40">` | two organic asymmetric bezier blobs — a dark `url(#brimShade)` under a lighter `url(#brim)` — keeping the two-layer trick but losing the symmetry |
| Cone | 5 anchors, straight-ish left edge | 7 anchors, a drooping tip that curls right, and a three-stop gradient `#ffcf7d` → `#fb8f22` → `#dd5a08` |
| Background | `<rect rx="80" fill="url(#field)"/>` over a `#2a2560`→`#141134` radial | **gone**, and the `field` gradient deleted with it since nothing else referenced it |

The band's straight `L` ends fall outside the cone and are removed by the
`hatClip` clipPath, which is why the band needs no explicit side geometry.

### The background removal drove a palette rule

With the field gone the mark sits on **npm's white page and the IDE's dark pane
at once**. That kills the obvious sparkle choice: a near-white highlight such as
`#fff6e0` is invisible on white. So every sparkle colour is saturated —
`#ffc94d` gold, `#f0991c` deep gold, `#ffd98a` warm gold, `#4aa8ff` blue — and
nothing in the mark is lighter than `#ffd98a`. **Pinned as part of HANDOFF
decision 33**; a later session that "brightens the sparkles" will break the mark
on npm.

### The bracket, and why the sparkles are not `<use>` references

The `</>` is three round-cap / round-join strokes at width 16 over a
`#4ab3ff` → `#0d63c4` gradient, centred near (266, 258). The cone at y = 258
spans x ≈ 190…339, so the bracket's x 214…318 leaves ~20 px of margin each side
— measured from the bezier control points, not guessed, because a bracket that
overhangs the cone reads as a bug.

The 24 sparkles are **inlined `<path>` elements, never a `<defs>` + `<use
href>` symbol**. GitHub renders README images through Camo and sanitises the SVG,
and `<use>` references are a known casualty. Twenty-four inline paths are
verbose and bulletproof; the verbosity is the point.

The census, for the record: **9** rounded four-point stars, **4** sharp
four-point stars, **3** six-point stars, **8** `<circle>` dots — up from **3**
identical scaled stars. Colours are mixed warm and cool so the glitter echoes the
orange-hat / blue-bracket pairing rather than repeating one hue.

### The four-copy trap

`logo.svg` exists **four times**, byte-identical, and each published package
renders its own copy in its README (`<img src="logo.svg" width="96">`). Editing
one and not the others would silently desynchronise the three tarballs. All four
were confirmed at md5 `6d3f776e15c34eaba7f53c908514750f` before the change and
all four are `f69f270139044014dcb68325fe6bfdd5` (4913 bytes) after. A repo-wide
glob for `**/*.{svg,png,ico,jpg,webp}` returns exactly these four plus
`node_modules`, so there is no raster asset to keep in sync, and all three
`package.json` `files` arrays already list `logo.svg`, so packaging needed no
change.

### Verification (session 35)

No code changed, so **the test trio was deliberately not re-run** — and that is a
checked claim rather than an assumption.

| command | result |
| --- | --- |
| `md5sum logo.svg packages/*/logo.svg` — before | all four `6d3f776e15c34eaba7f53c908514750f` |
| `md5sum logo.svg packages/*/logo.svg` — after | all four `f69f270139044014dcb68325fe6bfdd5`, 4913 bytes |
| `xmllint --noout logo.svg` | exit 0, well-formed |
| `rg -i logo` over the repo, excluding `node_modules` | **zero hits in any `.ts` or `.js` source or test**; the only consumers are the three READMEs and the three `files` arrays |
| Glob `**/*.{svg,png,ico,jpg,webp}` | exactly the four `logo.svg` files plus `node_modules` |
| `pnpm exec playwright screenshot`, light + dark panels at 256 / 96 / 64 / 32 px | rendered and **looked at**; reads on both surfaces |

The `rg -i logo` hits inside `DialogOverlay*` and `Dialog.with` are
case-insensitive false positives on the substring "logO" — noted so a later
session does not read them as a real dependency.

**The caveat that matters:** this reasoning holds *only* because nothing in the
module graph reads the asset. Any future session that touches `logo.svg` **and**
code must re-run the trio; the "asset-only change" exemption does not carry.

### Process notes

`jbcontext search "logo"` was run first, per the Mandatory Search Rule, and
returned only pre-restructure paths at stale revision `temp_9c8fa98` with no
snippets; `rg` did the actual lookup. **Third consecutive session with that
deviation**, standing reason unchanged. The rule was honoured in form, not in
effect.

There is no system SVG renderer on this box — `rsvg-convert`, `inkscape`,
`chromium` and `google-chrome` are all absent, and ImageMagick's internal MSVG
renderer is too poor to judge bezier work. The verification path that works is
Playwright's bundled chromium:
`pnpm exec playwright screenshot --viewport-size=W,H "file:///tmp/logoview/…"`
run **from the repo root**, since `playwright` is a root devDependency and does
not resolve from `/tmp`. Two gotchas cost a round trip each: `playwright
screenshot` has **no `--device-scale-factor`** flag (exit 2, "unknown option"),
so small-size legibility was checked by screenshotting at natural size and
magnifying with `magick -filter point -resize 300%`; and a `cd /tmp && …`
command resets the shell cwd afterwards, so every `pnpm exec` has to be re-rooted.

**Reasoning about bezier control points in the abstract is not verification.**
The mark was rendered and looked at at three sizes on two backgrounds before it
was declared done, and the bracket's stroke width was raised from 14 to 16 only
after seeing the 32 px case. That is the whole method.

Nothing is committed. The restructure and sessions 33–35 are staged but
uncommitted, on `feat/cypress-refactor` at `a74027d` "wip", and the user has not
asked for a commit. **One precision note:** the four `logo.svg` files are
*untracked* (`??`), not staged — they were created during session 33 and never
`git add`ed, unlike the other 72 entries. They are also not gitignored. Whoever
commits this must add them explicitly or the published packages ship a README
with a broken image.
