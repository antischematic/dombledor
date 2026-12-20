import {
  computeAccessibleName,
  getRole,
  isInaccessible,
} from 'dom-accessibility-api';
import type { AriaRole, RoleOptions, TextMatch } from '../core/locator.ts';

// ---------------------------------------------------------------------------
// Playwright-faithful matching primitives. Semantics were pinned empirically
// against @playwright/test 1.65 (probe/semantics*.spec.ts, 2026-12-17):
//
// - String matching for getByText / getByLabel / getByPlaceholder /
//   getByAltText / getByTitle and the role `name` option defaults to
//   CASE-INSENSITIVE SUBSTRING on whitespace-normalized text; `exact: true`
//   is case-sensitive whole-string (both sides normalized); RegExp is used
//   as-is, tested against normalized text.
// - filter({hasText}) strings are case-insensitive substring; no exact option.
// - Element text follows innerText-like rules: script/style subtrees and
//   display:none SUBTREE content are excluded from an element's aggregated
//   text, but a display:none element is still a candidate against its own
//   textContent. visibility:hidden and aria-hidden text IS included in
//   ancestor text. input[type=button|submit|reset] text = value attribute;
//   other inputs have no text.
// - Matching tests each element's AGGREGATED text, not individual text nodes
//   (`Sa<span>ve</span>Me` matches 'SaveMe'), and every matching element is
//   returned — but ancestors are excluded: an element whose aggregated text
//   matches is dropped when a descendant matches (deepest matches only;
//   conformance dimension 3 + probe round 4, 2026-12-17: `Outer
//   <span>Inner</span>` + 'Inner' yields the span only).
// - Scope: getByText candidates include the scoped root itself; getByRole,
//   getByLabel, getByPlaceholder, getByAltText, getByTitle and getByTestId
//   match DESCENDANTS only.
// - getByRole resolves implicit roles (HTML-AAM) via dom-accessibility-api's
//   getRole (explicit role attribute first token wins; <a> without href is
//   not a link; select multiple/size>1 is a listbox; input type mapping;
//   h1-h6 headings) and spec accessible names via computeAccessibleName
//   (aria-labelledby chains; hidden content excluded), PLUS PW's last
//   resort: the placeholder attribute when the computed name is empty
//   (probe round 5 + conformance dimension 4, 2026-12-17: label and title
//   beat placeholder; input value never names a textbox). Elements hidden per
//   ARIA tree exclusion (display:none, visibility:hidden, hidden attribute,
//   aria-hidden — self or any ancestor) are excluded unless includeHidden.
//   checked/selected also consult native control state; a heading without
//   aria-level never satisfies a level filter.
//
// Cross-realm safety: the Cypress AUT runs in an iframe, so `instanceof
// Element` against the spec realm FAILS for AUT elements. Everything here
// uses duck typing (nodeType, tag strings, property access) and derives
// windows through element.ownerDocument.defaultView.
//
// Subjects may also be non-DOM fakes (unit tests stub the runtime). Each
// candidate function branches on isElementLike: real elements get the full
// engine, fakes get a structural approximation (attribute/text property
// access; no implicit roles, no label resolution).
// ---------------------------------------------------------------------------

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const VALUE_INPUT_TYPES = new Set(['button', 'submit', 'reset']);

/** Duck-typed element check that works across iframe realms. */
export function isElementLike(value: unknown): value is Element {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Node).nodeType === 1 &&
    typeof (value as Element).querySelectorAll === 'function'
  );
}

function tagOf(el: Element): string {
  return (el.tagName ?? '').toUpperCase();
}

function viewOf(el: Element): Window | null {
  return el.ownerDocument?.defaultView ?? null;
}

function isDisplayed(el: Element): boolean {
  const view = viewOf(el);
  return view ? view.getComputedStyle(el).display !== 'none' : true;
}

/**
 * Playwright isVisible approximation: the element must be rendered — a
 * non-empty bounding box (zero for anything under a display:none ancestor)
 * and no visibility:hidden (computed visibility is inherited, so one check
 * covers the element's own chain). Non-DOM fake subjects are structurally
 * visible.
 */
export function isVisibleElement(subject: unknown): boolean {
  if (!isElementLike(subject)) {
    return true;
  }
  const view = viewOf(subject);
  if (view && view.getComputedStyle(subject).visibility === 'hidden') {
    return false;
  }
  const rect = subject.getBoundingClientRect?.();
  return rect ? rect.width > 0 || rect.height > 0 : true;
}

function attrOf(subject: unknown, name: string): string | null {
  const getAttribute = (subject as { getAttribute?: (n: string) => string | null })
    ?.getAttribute;
  return typeof getAttribute === 'function' ? getAttribute.call(subject, name) : null;
}

function textOf(subject: unknown): string {
  return String((subject as { textContent?: string | null })?.textContent ?? '');
}

/**
 * dom-accessibility-api binds computed style to the SPEC realm's window by
 * default; the AUT lives in another realm, so always pass the element's own.
 */
function realmSafeOptions(el: Element) {
  const view = viewOf(el);
  return {
    getComputedStyle: view
      ? (target: Element) => view.getComputedStyle(target)
      : undefined,
    computedStyleSupportsPseudoElements: true,
  };
}

export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Playwright TextMatch semantics. RegExp as-is against normalized text;
 * string default is case-insensitive substring; `exact` is case-sensitive
 * whole-string; both sides whitespace-normalized.
 */
export function matchesText(
  match: TextMatch,
  text: string,
  exact = false,
): boolean {
  const hay = normalizeText(text);
  if (match instanceof RegExp) {
    return match.test(hay);
  }
  const needle = normalizeText(match);
  return exact
    ? hay === needle
    : hay.toLowerCase().includes(needle.toLowerCase());
}

/** input[type=button|submit|reset] text is their value attribute. */
function valueTextOf(el: Element): string | null {
  if (tagOf(el) === 'INPUT') {
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    if (VALUE_INPUT_TYPES.has(type)) {
      return el.getAttribute('value') ?? '';
    }
  }
  return null;
}

/** textContent with script/style/etc. subtrees removed. */
function textContentLike(el: Element): string {
  let text = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      text += node.nodeValue ?? '';
    } else if (isElementLike(node) && !SKIP_TAGS.has(tagOf(node))) {
      text += textContentLike(node);
    }
  }
  return text;
}

/**
 * Walks `el`'s subtree collecting the DEEPEST elements whose aggregated
 * innerText-like text matches: an element is pushed only when no descendant
 * was pushed (probe round 4, 2026-12-17 — PW excludes an ancestor whose
 * match comes from a matching descendant: `Outer <span>Inner</span>` +
 * 'Inner' yields the span only). A display:none element is itself a
 * candidate (against its own textContent) but contributes nothing to its
 * parent and its subtree is not walked.
 */
interface TextWalk {
  /** Aggregated text of `el`'s rendered subtree. */
  text: string;
  /** True when `el` (or, transitively, a descendant) was pushed. */
  pushed: boolean;
}

function walkText(
  el: Element,
  isMatch: (text: string) => boolean,
  matches: Element[],
): TextWalk {
  if (SKIP_TAGS.has(tagOf(el))) {
    return { text: '', pushed: false };
  }
  const valueText = valueTextOf(el);
  if (valueText !== null) {
    const pushed = isMatch(valueText);
    if (pushed) {
      matches.push(el);
    }
    return { text: '', pushed };
  }
  if (!isDisplayed(el)) {
    const own = textContentLike(el);
    const pushed = isMatch(own);
    if (pushed) {
      matches.push(el);
    }
    return { text: '', pushed };
  }
  let text = '';
  let descendantPushed = false;
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      text += node.nodeValue ?? '';
    } else if (isElementLike(node)) {
      const walk = walkText(node, isMatch, matches);
      text += walk.text;
      descendantPushed = descendantPushed || walk.pushed;
    }
  }
  const ownMatch = isMatch(text);
  if (ownMatch && !descendantPushed) {
    matches.push(el);
  }
  // `pushed` propagates ANY push in the subtree upward: an ancestor of a
  // match must be excluded even when the intermediate levels did not match
  // themselves (button two levels under html excluded html via body).
  return { text, pushed: descendantPushed || ownMatch };
}

/** Aggregated text of a single subject (filter({hasText}) style predicates). */
export function elementText(subject: unknown): string {
  return isElementLike(subject)
    ? walkText(subject, () => false, []).text
    : textOf(subject);
}

function sortDocumentOrder(elements: Element[]): Element[] {
  return [...elements].sort((a, b) => {
    if (a === b) {
      return 0;
    }
    if (typeof a.compareDocumentPosition !== 'function') {
      // Structural fakes carry no document: keep discovery order.
      return 0;
    }
    const position = a.compareDocumentPosition(b);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) {
      return -1;
    }
    if (position & Node.DOCUMENT_POSITION_PRECEDING) {
      return 1;
    }
    return 0;
  });
}

function finalize(found: Element[]): Element[] {
  const seen = new Set<Element>();
  const unique: Element[] = [];
  for (const el of found) {
    if (!seen.has(el)) {
      seen.add(el);
      unique.push(el);
    }
  }
  return sortDocumentOrder(unique);
}

/**
 * Text query candidates (getByText). Real roots are walked with innerText-like
 * aggregation and INCLUDE the root itself; fake subjects are matched against
 * their textContent property.
 */
export function textCandidates(
  roots: ReadonlyArray<unknown>,
  match: TextMatch,
  exact: boolean,
): Element[] {
  const isMatch = (text: string) => matchesText(match, text, exact);
  const found: Element[] = [];
  for (const root of roots) {
    if (isElementLike(root)) {
      walkText(root, isMatch, found);
    } else if (isMatch(textOf(root))) {
      found.push(root as Element);
    }
  }
  return finalize(found);
}

/**
 * Attribute-value queries (placeholder/alt/title). Descendants only — the
 * scoped root is not a candidate.
 */
export function attributeCandidates(
  roots: ReadonlyArray<unknown>,
  attr: string,
  match: TextMatch,
  exact: boolean,
): Element[] {
  const found: Element[] = [];
  for (const root of roots) {
    if (isElementLike(root)) {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        const value = el.getAttribute(attr);
        if (value != null && matchesText(match, value, exact)) {
          found.push(el);
        }
      }
    } else {
      const value = attrOf(root, attr);
      if (value != null && matchesText(match, value, exact)) {
        found.push(root as Element);
      }
    }
  }
  return finalize(found);
}

/** getByTestId: exact attribute equality, descendants only. */
export function testIdCandidates(
  roots: ReadonlyArray<unknown>,
  attr: string,
  testId: string,
): Element[] {
  const found: Element[] = [];
  for (const root of roots) {
    if (isElementLike(root)) {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.getAttribute(attr) === testId) {
          found.push(el);
        }
      }
    } else if (attrOf(root, attr) === testId) {
      found.push(root as Element);
    }
  }
  return finalize(found);
}

/**
 * CSS descendant query (locator()). querySelectorAll semantics; fake subjects
 * pass through unchanged (the structural stand-in for "the selector matched").
 */
export function cssCandidates(
  roots: ReadonlyArray<unknown>,
  selector: string,
): Element[] {
  const found: Element[] = [];
  for (const root of roots) {
    if (isElementLike(root)) {
      for (const el of Array.from(root.querySelectorAll(selector))) {
        found.push(el);
      }
    } else {
      found.push(root as Element);
    }
  }
  return finalize(found);
}

function isCheckableInput(el: Element): boolean {
  if (tagOf(el) !== 'INPUT') {
    return false;
  }
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  return type === 'checkbox' || type === 'radio';
}

function roleStateMatches(el: Element, options: RoleOptions): boolean {
  if (options.checked != null) {
    const aria = el.getAttribute('aria-checked');
    const nativeChecked = isCheckableInput(el)
      ? (el as unknown as { checked?: boolean }).checked === true
      : null;
    const matches =
      aria === String(options.checked) ||
      (nativeChecked !== null && nativeChecked === options.checked);
    if (!matches) {
      return false;
    }
  }
  if (options.selected != null) {
    const aria = el.getAttribute('aria-selected');
    const nativeSelected =
      tagOf(el) === 'OPTION'
        ? (el as unknown as { selected?: boolean }).selected === true
        : null;
    const matches =
      aria === String(options.selected) ||
      (nativeSelected !== null && nativeSelected === options.selected);
    if (!matches) {
      return false;
    }
  }
  if (options.pressed != null) {
    if (el.getAttribute('aria-pressed') !== String(options.pressed)) {
      return false;
    }
  }
  if (options.expanded != null) {
    if (el.getAttribute('aria-expanded') !== String(options.expanded)) {
      return false;
    }
  }
  if (options.level != null) {
    const ariaLevel = Number.parseInt(el.getAttribute('aria-level') ?? '', 10);
    const implicit = /^H[1-6]$/.test(tagOf(el))
      ? Number(tagOf(el).slice(1))
      : undefined;
    const level = Number.isNaN(ariaLevel) ? implicit : ariaLevel;
    if (level !== options.level) {
      return false;
    }
  }
  return true;
}

/**
 * getByRole candidates. Descendants only. Real elements: getRole (explicit +
 * implicit HTML-AAM), ARIA tree-exclusion hidden filtering unless
 * includeHidden, and aria/native state. The `name` option is applied by the
 * caller as a separate filter step (see environment.getByRole) so the
 * accessible name is only computed for elements that already match.
 * Fake subjects: explicit role attribute only.
 */
export function roleCandidates(
  roots: ReadonlyArray<unknown>,
  role: AriaRole,
  options: RoleOptions,
): Element[] {
  const found: Element[] = [];
  const includeHidden = options.includeHidden === true;
  for (const root of roots) {
    if (isElementLike(root)) {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (getRole(el) !== role) {
          continue;
        }
        if (!includeHidden && viewOf(el) && isInaccessible(el, realmSafeOptions(el))) {
          continue;
        }
        if (!roleStateMatches(el, options)) {
          continue;
        }
        found.push(el);
      }
    } else if (attrOf(root, 'role') === role) {
      found.push(root as Element);
    }
  }
  return finalize(found);
}

/**
 * Accessible name per the accname spec for real elements; structural
 * approximation for fake (non-DOM) test subjects.
 */
export function accessibleName(subject: unknown): string {
  if (isElementLike(subject)) {
    const name = computeAccessibleName(subject, realmSafeOptions(subject));
    // PW's last resort beyond the accname spec: the placeholder attribute
    // names the control when nothing else does (probe round 5, 2026-12-17:
    // label and title BOTH beat placeholder; input value never does).
    // computeAccessibleName already returns title when present, so the
    // fallback only fires with no labelledby/aria-label/label/content/title.
    if (!name) {
      return subject.getAttribute('placeholder') ?? '';
    }
    return name;
  }
  const ariaLabel = attrOf(subject, 'aria-label');
  if (ariaLabel) {
    return ariaLabel;
  }
  const title = attrOf(subject, 'title');
  if (title) {
    return title;
  }
  const labels = (subject as { labels?: ArrayLike<{ textContent?: string | null }> })
    ?.labels;
  if (labels && labels.length > 0) {
    return labels[0].textContent ?? '';
  }
  return textOf(subject);
}

/**
 * getByLabel candidates. Descendants only. An element matches when ANY
 * associated label text matches: label[for] association, wrapping label
 * (el.labels), or aria-labelledby references. Fake subjects cannot resolve
 * associations without a document and never match.
 */
export function labelCandidates(
  roots: ReadonlyArray<unknown>,
  match: TextMatch,
  exact: boolean,
): Element[] {
  const found: Element[] = [];
  for (const root of roots) {
    if (!isElementLike(root)) {
      continue;
    }
    const document = root.ownerDocument;
    if (!document) {
      continue;
    }
    const forMap = new Map<string, string[]>();
    for (const label of Array.from(document.querySelectorAll('label[for]'))) {
      const forId = label.getAttribute('for');
      if (forId) {
        const texts = forMap.get(forId) ?? [];
        texts.push(textContentLike(label));
        forMap.set(forId, texts);
      }
    }
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const associated: string[] = [];
      const id = el.getAttribute('id');
      if (id) {
        associated.push(...(forMap.get(id) ?? []));
      }
      const labels = (el as unknown as { labels?: ArrayLike<Element> }).labels;
      if (labels) {
        for (const label of Array.from(labels)) {
          associated.push(textContentLike(label));
        }
      }
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        for (const refId of labelledBy.split(/\s+/).filter(Boolean)) {
          const target = document.getElementById(refId);
          if (target) {
            associated.push(textContentLike(target));
          }
        }
      }
      if (associated.some((text) => matchesText(match, text, exact))) {
        found.push(el);
      }
    }
  }
  return finalize(found);
}