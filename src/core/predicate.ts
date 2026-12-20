import type { AriaRole, TextMatch } from './locator.ts';
import type { HarnessEnvironment } from './environment.ts';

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

export type HarnessQuery<T extends HarnessLike> =
  | HarnessConstructor<T>
  | HarnessPredicate<T>;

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

// Structural stand-in for the Harness class, breaking the type-level cycle
// between predicate, harness and environment.
export interface HarnessLike {
  get host(): any;
}

export interface HarnessPredicate<T extends HarnessLike> extends HarnessFilters {}

export class HarnessPredicate<T extends HarnessLike> implements HarnessFilters {
  readonly harnessType: HarnessConstructor<T>;
  readonly data: HarnessFilters;
  readonly content: HarnessQuery<any>[] = [];

  constructor(query: WithQuery, harnessType: HarnessConstructor<T>) {
    this.harnessType = harnessType;
    this.data = { ...normalizeQuery(query) };
  }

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

export interface HarnessConstructor<T extends HarnessLike> {
  hostSelector: string | HarnessFilters;
  new (environment: HarnessEnvironment<any>): T;
}