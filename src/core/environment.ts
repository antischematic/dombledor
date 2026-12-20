import type { Action } from './action.ts';
import type { TestLocator } from './actions.ts';
import { wrapHarness } from './drain.ts';
import type { HarnessFor } from './drain.ts';
import type { FlowBuilder } from './flow.ts';
import type { ParsedKey } from './keys.ts';
import type {
  AriaRole,
  RoleOptions,
  TextMatch,
  TextOptions,
} from './locator.ts';
import { HarnessPredicate } from './predicate.ts';
import type {
  HarnessConstructor,
  HarnessFilters,
  HarnessLike,
  HarnessQuery,
} from './predicate.ts';

// The query surface a lowering root must provide — and the ONLY surface the
// environment ever applies to its root. Playwright's Page and Locator both
// satisfy it with identical semantics, which is what lets a single environment
// be rooted on either: a Page lowers prefix-less, a Locator lowers under
// itself. Everything else in the Queryable algebra (and/or/filter/first/
// last/nth) and every action run on *results*, never on the root, so a query
// that cannot start with one of these has no valid lowering and must throw.
export interface QueryRoot<E> {
  locator(selector: string): E;
  getByRole(role: AriaRole, options?: RoleOptions): E;
  getByText(text: TextMatch, options?: TextOptions): E;
  getByAltText(altText: TextMatch, options?: TextOptions): E;
  getByLabel(label: TextMatch, options?: TextOptions): E;
  getByPlaceholder(placeholder: TextMatch, options?: TextOptions): E;
  getByTestId(testId: string): E;
  getByTitle(title: TextMatch, options?: TextOptions): E;
}

function pickDefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry != null),
  ) as Partial<T>;
}

// The environment interprets declarative queries as compositions of the
// Queryable algebra — it never resolves anything itself, and gains racing
// (or/and/first/nth) for free because the algebra lives on E.
//
// Two type parameters, one root. E is the host type: what a harness narrows to
// after lowering, always a real element satisfying the full TestLocator
// contract. R is the root type: the scope queries lower *from*, which a backend
// may widen beyond E — Playwright's document root is a Page, a valid QueryRoot
// but not a locator. The default keeps single-root backends (Cypress, fakes)
// spelled as they were.
export abstract class HarnessEnvironment<
  E extends TestLocator<E>,
  R extends QueryRoot<E> = E,
> {
  constructor(
    // The one scope every query lowers from. Never duplicated: a document-rooted
    // environment reads its host by narrowing this through createEnvironment,
    // which is why no second root field exists.
    readonly root: R
  ) {}

  // Accepts either a lowered element or a root scope, because both are valid
  // places to root an environment: a harness host (E) and the document (R).
  abstract createEnvironment(element: E | R): HarnessEnvironment<E, R>;
  abstract documentRoot(): R;

  // Backends supply the executor that runs a flow's recorded steps: a
  // sequential-await interpreter on Playwright, a single-pipeline compile on
  // Cypress.
  abstract createFlow(root: E): FlowBuilder<E>;

  // Backend seam: the Action unit a harness action method returns for this
  // host. Playwright returns a recorded FlowBuilder (awaited natively);
  // Cypress returns a chainable-based unit whose iterator yields the
  // chainable, so generator pumps stay inside the queue.
  abstract action<T>(name: string, host: E, args: unknown[]): Action<T>;

  // Page-level keyboard convenience, NOT a locator action: the key goes to
  // whatever the page has focused, so the caller owns focus before pressing
  // (Playwright page.keyboard, Cypress cy.press). The key arrives already
  // parsed and shape-validated (see keys.ts); the backend maps it to its own
  // syntax and rejects what it cannot express. No timeout option — a bare key
  // press has nothing to wait on.
  abstract keyboardPress(key: ParsedKey): Action<void>;

  // Backend seam: how a constructed harness is wrapped for the consumer
  // boundary. The default drains generator methods with the native-Promise
  // loop (Playwright); queued backends override with their own drainable.
  protected wrap<T extends object>(harness: T): HarnessFor<T> {
    return wrapHarness(harness);
  }

  documentRootEnvironment(): HarnessEnvironment<E, R> {
    return this.createEnvironment(this.documentRoot());
  }

  locatorFor<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): () => HarnessFor<T> {
    return () => this.getHarness(...query);
  }

  // The consumer boundary: the constructed harness is wrapped so its
  // generator methods drain at the call boundary (see drain.ts). Action
  // methods and queries pass through untouched.
  getHarness<T extends HarnessLike>(
    ...query: HarnessQuery<T>[]
  ): HarnessFor<T> {
    const [first, ...rest] = query.map((entry) => this.resolveQuery(entry));
    let locator = first.locator;
    for (const entry of rest) {
      locator = locator.or(entry.locator);
    }
    if (rest.length > 0) {
      locator = locator.first();
    }
    return this.wrap(
      this.createComponentHarness(first.harnessType, locator),
    );
  }

  protected createComponentHarness<T extends HarnessLike>(
    harnessType: HarnessConstructor<T>,
    element: E,
  ): T {
    return new harnessType(this.createEnvironment(element));
  }

  // Content (descendant) queries are lowered through this hook because
  // Playwright re-roots the inner locator of filter({has}) under the outer
  // candidate: an inner selector carrying an element prefix (e.g. "body >>")
  // can never match inside it. Environments with that semantics override this
  // to lower against a prefix-less document scope.
  protected contentQuery(
    query: HarnessQuery<any>,
    root: QueryRoot<E> = this.root,
  ): E {
    return this.resolveQuery(query, root).locator;
  }

  protected resolveQuery<T extends HarnessLike>(
    query: HarnessQuery<T>,
    root: QueryRoot<E> = this.root,
  ): { harnessType: HarnessConstructor<T>; locator: E } {
    if (typeof query === 'function') {
      return {
        harnessType: query,
        locator: this.hostLocator(query.hostSelector, {}, root),
      };
    }
    const resolved = query instanceof HarnessPredicate ? query.build() : query;
    const { harnessType, ...filters } = resolved;
    return {
      harnessType,
      locator: this.hostLocator(harnessType.hostSelector, filters, root),
    };
  }

  protected hostLocator(
    hostSelector: string | HarnessFilters,
    filters: HarnessFilters,
    root: QueryRoot<E> = this.root,
  ): E {
    const merged: HarnessFilters = {
      ...(typeof hostSelector === 'string' ? {} : hostSelector),
      ...filters,
    };
    // An object host carries no selector of its own, so the scope starts
    // empty: the first getBy*/id query becomes it and everything after
    // intersects. A string host lowers straight off the root.
    let locator: E | undefined =
      typeof hostSelector === 'string' ? root.locator(hostSelector) : undefined;

    const roleOptions = pickDefined({
      name: merged.name,
      exact: merged.exact,
      checked: merged.checked,
      expanded: merged.expanded,
      level: merged.level,
      pressed: merged.pressed,
      selected: merged.selected,
    });
    const getByQueries: Array<{
      value: unknown;
      query: (value: any) => E;
    }> = [
      {
        value: merged.role,
        query: (value) => root.getByRole(value as AriaRole, roleOptions),
      },
      {
        value: merged.placeholder,
        query: (value) =>
          root.getByPlaceholder(value as TextMatch, { exact: merged.exact }),
      },
      {
        value: merged.altText,
        query: (value) =>
          root.getByAltText(value as TextMatch, { exact: merged.exact }),
      },
      {
        value: merged.title,
        query: (value) =>
          root.getByTitle(value as TextMatch, { exact: merged.exact }),
      },
    ];
    for (const { value, query } of getByQueries) {
      if (value == null) {
        continue;
      }
      const next = query(value);
      locator = locator == null ? next : locator.and(next);
    }
    if (merged.id != null) {
      const byId = root.locator(`[id=${JSON.stringify(merged.id)}]`);
      locator = locator == null ? byId : locator.and(byId);
    }
    if (locator == null) {
      // First-selector rule: the root is only ever a QueryRoot, so the chain
      // has to begin with a core selector. A query that cannot name one — a
      // bare `content` predicate, or a hostSelector expressing only algebra
      // such as nth/first/last — has no valid lowering and is rejected here
      // instead of being silently dropped.
      throw new Error(
        'A harness query must start with a core selector: a hostSelector string, or one of the "role", "placeholder", "altText", "title" or "id" options',
      );
    }
    if (merged.text != null) {
      // filter({hasText}) is Playwright's case-insensitive substring filter,
      // but it has no exact option. A string query with an explicit `exact`
      // lowers through getByText instead so the flag is honored; that
      // narrows to the text-matching elements rather than predicating on the
      // subject, which is the intended host for an exact text query.
      if (typeof merged.text === 'string' && merged.exact != null) {
        locator = locator.getByText(merged.text, { exact: merged.exact });
      } else {
        locator = locator.filter({ hasText: merged.text });
      }
    }
    if (merged.content != null) {
      const contents = Array.isArray(merged.content)
        ? merged.content
        : [merged.content];
      for (const content of contents) {
        locator = locator.filter({ has: this.contentQuery(content, root) });
      }
    }
    return locator;
  }
}