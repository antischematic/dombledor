import { expect, test } from '@playwright/test';
import type { NamedKey } from './keys.ts';
import { UnsupportedKeyError, parseKey } from './keys.ts';

const NAMED_KEYS: readonly NamedKey[] = [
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
];

test('every named key parses bare', () => {
  for (const key of NAMED_KEYS) {
    expect(parseKey(key)).toEqual({ modifiers: [], key });
  }
});

test('modifiers are kept in the order given', () => {
  expect(parseKey('Control+Shift+a')).toEqual({
    modifiers: ['Control', 'Shift'],
    key: 'a',
  });
  expect(parseKey('Alt+Meta+Enter')).toEqual({
    modifiers: ['Alt', 'Meta'],
    key: 'Enter',
  });
});

test('single characters pass through', () => {
  expect(parseKey('a')).toEqual({ modifiers: [], key: 'a' });
  expect(parseKey('A')).toEqual({ modifiers: [], key: 'A' });
  expect(parseKey('#')).toEqual({ modifiers: [], key: '#' });
});

test('the literal plus key parses bare and combined', () => {
  expect(parseKey('+')).toEqual({ modifiers: [], key: '+' });
  expect(parseKey('Control++')).toEqual({
    modifiers: ['Control'],
    key: '+',
  });
});

test('bad input throws UnsupportedKeyError echoing the value', () => {
  const bad = ['', 'Shift+', 'Control+Bogus', 'Shift+Control', 'ctrl+a'];
  for (const input of bad) {
    expect(() => parseKey(input), input).toThrow(UnsupportedKeyError);
    expect(() => parseKey(input), input).toThrow(/Unsupported key/);
  }
  expect(() => parseKey('ctrl+a')).toThrow(/"ctrl\+a"/);
});