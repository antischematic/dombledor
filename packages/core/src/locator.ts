/**
 * How a text-ish query matches. A string is an unanchored, case-insensitive
 * substring match unless the query sets `exact`, which anchors it; a RegExp is
 * applied as-is, so it keeps whatever anchoring it carries.
 */
export type TextMatch = string | RegExp;

/**
 * The ARIA roles a {@link Queryable.getByRole} query accepts — the WAI-ARIA
 * 1.2 role set, spelled the way `getByRole` spells it.
 */
export type AriaRole =
  | 'alert'
  | 'alertdialog'
  | 'application'
  | 'article'
  | 'banner'
  | 'blockquote'
  | 'button'
  | 'caption'
  | 'cell'
  | 'checkbox'
  | 'code'
  | 'columnheader'
  | 'combobox'
  | 'complementary'
  | 'contentinfo'
  | 'definition'
  | 'deletion'
  | 'dialog'
  | 'directory'
  | 'document'
  | 'emphasis'
  | 'feed'
  | 'figure'
  | 'form'
  | 'generic'
  | 'grid'
  | 'gridcell'
  | 'group'
  | 'heading'
  | 'img'
  | 'insertion'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'log'
  | 'main'
  | 'marquee'
  | 'math'
  | 'meter'
  | 'menu'
  | 'menubar'
  | 'menuitem'
  | 'menuitemcheckbox'
  | 'menuitemradio'
  | 'navigation'
  | 'none'
  | 'note'
  | 'option'
  | 'paragraph'
  | 'presentation'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'rowgroup'
  | 'rowheader'
  | 'scrollbar'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'strong'
  | 'subscript'
  | 'superscript'
  | 'switch'
  | 'tab'
  | 'table'
  | 'tablist'
  | 'tabpanel'
  | 'term'
  | 'textbox'
  | 'time'
  | 'timer'
  | 'toolbar'
  | 'tooltip'
  | 'tree'
  | 'treegrid'
  | 'treeitem';

/**
 * Constraints for a `getByRole` query: the accessible `name`, and the ARIA
 * states (`checked`, `expanded`, `level`, `pressed`, `selected`) a role can
 * carry. Every option narrows; none widens.
 *
 * @example
 * ```ts
 * root.getByRole('dialog', { name: 'Confirm', exact: true });
 * root.getByRole('tab', { selected: true, level: 2 });
 * ```
 */
export interface RoleOptions {
  checked?: boolean;
  exact?: boolean;
  expanded?: boolean;
  includeHidden?: boolean;
  level?: number;
  name?: TextMatch;
  pressed?: boolean;
  selected?: boolean;
}

/** Options for the `getByText`/`getByLabel`/… family. */
export interface TextOptions {
  exact?: boolean;
}

/**
 * Descendant constraints for {@link Queryable.filter}: `has` keeps elements
 * containing a match for another locator, `hasText` keeps elements whose text
 * matches.
 */
export interface FilterOptions<E> {
  has?: E;
  hasText?: TextMatch;
}

/**
 * The query algebra. Every method returns a new lazy descriptor of the same
 * locator type `E`; nothing resolves or performs I/O until an action runs.
 *
 * @example
 * ```ts
 * const row = root
 *   .getByRole('row')
 *   .filter({ hasText: 'Invoice' })
 *   .nth(2);
 * ```
 *
 * @remarks Because the result is typed `E`, queries compose and intersect
 * without an intervening resolution — which is what lets a backend root an
 * environment on either a `Page` or a `Locator`. See `environment.mdx`.
 */
export interface Queryable<E> {
  and(other: E): E;
  filter(options: FilterOptions<E>): E;
  first(): E;
  getByAltText(altText: TextMatch, options?: TextOptions): E;
  getByLabel(label: TextMatch, options?: TextOptions): E;
  getByPlaceholder(placeholder: TextMatch, options?: TextOptions): E;
  getByRole(role: AriaRole, options?: RoleOptions): E;
  getByTestId(testId: string): E;
  getByText(text: TextMatch, options?: TextOptions): E;
  getByTitle(title: TextMatch, options?: TextOptions): E;
  last(): E;
  locator(selector: string): E;
  nth(index: number): E;
  or(other: E): E;
}