/**
 * The normalized key vocabulary for `press()`, spelled the way Playwright's
 * keyboard spells it and mapped down by each adapter.
 *
 * @remarks Runner-agnostic by construction: nothing in this module may import
 * a backend. See `keys.mdx`.
 */

export type Modifier = 'Shift' | 'Control' | 'Alt' | 'Meta';

/** The modifier set {@link parseKey} accepts, in the order it spells them. */
export const MODIFIERS: readonly Modifier[] = [
  'Shift',
  'Control',
  'Alt',
  'Meta',
];

/**
 * The non-printable keys `press()` names directly. Printable characters and any
 * backend-specific name go through {@link Key}'s string half instead.
 */
export type NamedKey =
  | 'Escape'
  | 'Enter'
  | 'Tab'
  | 'Backspace'
  | 'Delete'
  | 'Insert'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'Space'
  | 'F1'
  | 'F2'
  | 'F3'
  | 'F4'
  | 'F5'
  | 'F6'
  | 'F7'
  | 'F8'
  | 'F9'
  | 'F10'
  | 'F11'
  | 'F12';

/**
 * What `press()` accepts. The `(string & {})` half is the escape hatch: it
 * keeps printable characters (`'a'`, `'+'`, `'#'`) and any backend-specific
 * name compiling. {@link parseKey} is what actually rejects them.
 *
 * @example
 * ```ts
 * await harness.press('Enter');
 * await harness.press('Control+Shift+a');
 * await harness.press('+');
 * ```
 */
export type Key = NamedKey | (string & {});

/**
 * The normalized result of {@link parseKey}: the modifiers to hold down and the
 * key to deliver. This is the only structure a backend ever sees.
 */
export interface ParsedKey {
  readonly modifiers: readonly Modifier[];
  /** A NamedKey or a single character. */
  readonly key: string;
}

/**
 * Thrown by {@link parseKey} for a key string that is not shape-valid — an
 * empty string, an unknown modifier, or a multi-character name that is not a
 * {@link NamedKey}. The message lists the accepted vocabulary.
 */
export class UnsupportedKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedKeyError';
  }
}

const NAMED_KEYS: ReadonlySet<string> = new Set([
  'Escape',
  'Enter',
  'Tab',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

function describeKey(input: unknown): string {
  return (
    `Unsupported key: ${JSON.stringify(input)}. press() accepts a named key ` +
    `(${[...NAMED_KEYS].join(', ')}), a single character, or a combination ` +
    `of ${MODIFIERS.join('/')} and a key, for example "Control+Shift+a".`
  );
}

/**
 * Splits a key string into its modifiers and its key, throwing
 * {@link UnsupportedKeyError} when the shape is not valid.
 *
 * @example
 * ```ts
 * parseKey('Control+Shift+a'); // { modifiers: ['Control', 'Shift'], key: 'a' }
 * parseKey('Escape');          // { modifiers: [], key: 'Escape' }
 * parseKey('Control+');        // throws — a dangling separator is not a key
 * ```
 *
 * @remarks Shape validation only — whether a backend can actually deliver the
 * key is the adapter's call, made in its own mapper. The `+` cases and the two
 * excluded Playwright names are explained in `keys.mdx`.
 */
export function parseKey(input: string): ParsedKey {
  if (typeof input !== 'string' || input.length === 0) {
    throw new UnsupportedKeyError(describeKey(input));
  }
  // The bare '+' key carries no separator to split on.
  if (input === '+') {
    return { modifiers: [], key: '+' };
  }
  const segments = input.split('+');
  // A trailing empty segment is the literal '+' key, but only when the input
  // really ends in two separators ("Control++"); a single trailing '+' is a
  // dangling separator, not a key.
  const literalPlus = segments.at(-1) === '' && input.endsWith('++');
  const key = literalPlus ? '+' : segments[segments.length - 1];
  const modifiers = literalPlus
    ? segments.slice(0, -2)
    : segments.slice(0, -1);
  for (const modifier of modifiers) {
    if (!MODIFIERS.includes(modifier as Modifier)) {
      throw new UnsupportedKeyError(describeKey(input));
    }
  }
  if (!NAMED_KEYS.has(key) && key.length !== 1) {
    throw new UnsupportedKeyError(describeKey(input));
  }
  return { modifiers: modifiers as Modifier[], key };
}