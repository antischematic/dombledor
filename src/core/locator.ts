export type TextMatch = string | RegExp;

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

export interface TextOptions {
  exact?: boolean;
}

export interface FilterOptions<E> {
  has?: E;
  hasText?: TextMatch;
}

// The query algebra. Every method returns a new lazy descriptor of the same
// locator type E; nothing resolves or performs I/O until an action runs.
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