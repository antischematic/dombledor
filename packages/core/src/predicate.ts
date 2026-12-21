import type { AriaRole, TextMatch } from './locator.ts';
import type { HarnessEnvironment } from './environment.ts';

/**
 * The declarative filter vocabulary a harness query may carry: accessible
 * `role`/`name`, text-ish `text`/`altText`/`title`/`placeholder`, the `id`
 * attribute, ARIA states, and `content` — a descendant query the host must
 * contain.
 *
 * @remarks `exact` applies to every text-ish option at once. `content` may be
 * a single query or an array; an array becomes successive descendant filters,
 * so the host must contain one match for *each* entry.
 */
export interface HarnessFilters {
  role?: AriaRole;
  name?: TextMatch;
  text?: TextMatch;
  id?: string;
  title?: TextMatch;
  altText?: TextMatch;
  placeholder?: TextMatch;
  exact?: boolean;
  content?: HarnessQuery<any> | HarnessQuery<any>[];
  checked?: boolean;
  expanded?: boolean;
  level?: number;
  pressed?: boolean;
  selected?: boolean;
}

/**
 * What a query argument may be: a harness class, or a predicate built from one
 * with `HTMLHarness.with`. The class form matches every host the class names;
 * the predicate form narrows it.
 *
 * @example
 * ```ts
 * environment.getHarness(Button);                  // class form
 * environment.getHarness(Button.with('Save'));    // predicate form
 * ```
 */
export type HarnessQuery<T extends HarnessLike> =
  | HarnessConstructor<T>
  | HarnessPredicate<T>;

/**
 * The shorthand forms `HTMLHarness.with` accepts before they are normalized
 * into {@link HarnessFilters}.
 *
 * @example
 * ```ts
 * Button.with('Save');                       // string  -> { text: 'Save' }
 * Button.with({ name: 'Save', exact: true });// filters, passed through
 * Button.with(DialogPart.with('Confirm'));   // query   -> { content: … }
 * Button.with([DialogPart, InputPart]);      // array   -> { content: […] }
 * ```
 */
export type WithQuery<T extends HarnessFilters = HarnessFilters> =
  | T
  | HarnessQuery<HarnessLike>
  | HarnessQuery<HarnessLike>[]
  | string;

function normalizeQuery(query: WithQuery | HarnessFilters): HarnessFilters {
  if (typeof query === 'string') {
    return { text: query };
  }
  if (typeof query === 'function' || Array.isArray(query)) {
    return { content: query };
  }
  if ('harnessType' in query) {
    return { content: query };
  }
  return { ...query };
}

/**
 * Structural stand-in for the Harness class, breaking the type-level cycle
 * between predicate, harness and environment.
 *
 * @remarks Deliberately structural and deliberately `any`-typed: it exists so
 * `predicate.ts` can talk about "anything with a host" without importing
 * `harness.ts`, which imports this module. Keep it that way.
 */
export interface HarnessLike {
  get host(): any;
}

/**
 * The *built* form of a predicate: a plain object carrying the normalized
 * {@link HarnessFilters} plus the `harnessType` it was built from. This is what
 * {@link HarnessPredicate.build} produces and what the environment consumes.
 *
 * @remarks The class of the same name is the *builder*. They merge into one
 * exported name on purpose, so a caller can pass either a built predicate or a
 * builder where a {@link HarnessQuery} is accepted.
 */
export interface HarnessPredicate<T extends HarnessLike> extends HarnessFilters {}

/**
 * Builds a {@link HarnessPredicate}: normalizes a {@link WithQuery} into
 * filters and remembers the harness class it constrains.
 *
 * @example
 * ```ts
 * // Usually reached through HTMLHarness.with, not constructed directly.
 * const built = new HarnessPredicate({ name: 'Save' }, Button).build();
 * // built === { name: 'Save', harnessType: Button }
 * ```
 */
export class HarnessPredicate<T extends HarnessLike> implements HarnessFilters {
  /** The harness class this predicate constrains. */
  readonly harnessType: HarnessConstructor<T>;
  /** The normalized filters, before {@link build} folds `content` in. */
  readonly data: HarnessFilters;
  /** Descendant queries queued by {@link addOption}, in order. */
  readonly content: HarnessQuery<any>[] = [];

  constructor(query: WithQuery, harnessType: HarnessConstructor<T>) {
    this.harnessType = harnessType;
    this.data = { ...normalizeQuery(query) };
  }

  /**
   * Queues a descendant query built from `value`, replacing any filter already
   * stored under `key`. A `null`/`undefined` value removes the filter instead
   * of queueing one, which is how an option becomes "match any".
   *
   * @returns this, so options chain.
   */
  addOption<U>(
    key: string,
    value: U | undefined,
    factory: (value: U) => HarnessQuery<any>,
  ): this {
    delete (this.data as Record<string, unknown>)[key];
    if (value != null) {
      this.content.push(factory(value));
    }
    return this;
  }

  /**
   * Produces the built predicate: the queued `content` queries collapse into a
   * single `content` filter — one entry becomes the filter itself, several
   * become an array the environment applies as successive descendant filters.
   */
  build(): HarnessPredicate<T> {
    const predicate = { ...this.data } as Record<string, unknown>;
    if (this.content.length === 1) {
      predicate.content = this.content[0];
    } else if (this.content.length > 1) {
      predicate.content = this.content;
    }
    return {
      ...predicate,
      harnessType: this.harnessType,
    } as HarnessPredicate<T>;
  }
}

/**
 * The shape a harness class must have to be usable as a query: a `hostSelector`
 * naming its element, and a constructor the environment can call with an
 * environment.
 *
 * @remarks `hostSelector` may be a CSS selector string *or* a
 * {@link HarnessFilters} object. An object host carries no selector of its own,
 * so the scope starts empty and the first `getBy*`/`id` query becomes it —
 * see `environment.mdx`.
 */
export interface HarnessConstructor<T extends HarnessLike> {
  hostSelector: string | HarnessFilters;
  new (environment: HarnessEnvironment<any>): T;
}