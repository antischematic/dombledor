// The normalized key vocabulary for press(). Playwright's keyboard is the
// baseline — it takes MDN KeyboardEvent.key values, physical-code names and
// `Modifier+Key` combinations — so the vocabulary is spelled that way and each
// adapter maps down to whatever its runner accepts. Nothing here may import a
// backend: the vocabulary is runner-agnostic by construction.
//
// Two Playwright names are deliberately NOT in the set: ControlOrMeta and
// ShiftLeft are platform- or physical-key specific, and no adapter could map
// them portably. Callers reach them through the string escape hatch.

export type Modifier = 'Shift' | 'Control' | 'Alt' | 'Meta';

export const MODIFIERS: readonly Modifier[] = [
  'Shift',
  'Control',
  'Alt',
  'Meta',
];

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

// The escape hatch keeps printable characters ('a', '+', '#') and any
// backend-specific name compiling; parseKey is what actually rejects them.
export type Key = NamedKey | (string & {});

export interface ParsedKey {
  readonly modifiers: readonly Modifier[];
  /** A NamedKey or a single character. */
  readonly key: string;
}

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

// Shape validation only — whether a backend can actually deliver the key is the
// adapter's call, made in its own mapper.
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