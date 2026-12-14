// Base test setup — environment-agnostic helpers loaded first by every
// Vitest project (`setupFiles[0]`). Keep this file free of `node:*` and of
// `document` / `window`: this package is core-only.
//
// Scoped to the `ndjson` corpus, option fixtures, and serialization record helpers.

import { feedChunks, sliceChunks } from '@orkestrel/test'
import { NDJSONParser } from '@src/core'
import { afterEach, vi } from 'vitest'

afterEach(() => {
	vi.restoreAllMocks()
})

// ── NDJSON line-terminator / whitespace constants (shared) ──

// Control bytes spelled as codepoints so the raw wire content is unambiguous
// in source (a literal `'\r'` is identical, but the codepoint removes doubt).
export const LF = String.fromCharCode(10)
export const CR = String.fromCharCode(13)
export const TAB_CHARACTER = String.fromCharCode(9)
export const FF = String.fromCharCode(12)
export const VT = String.fromCharCode(11)
export const BACKSLASH = String.fromCharCode(92)

/** Parses a stream through fixed-size chunks and collects its records. */
export function drainStream(stream: string, size: number): ReadonlyArray<Record<string, unknown>> {
	if (stream.length === 0) return []
	return feedChunks(new NDJSONParser(), sliceChunks(stream, size))
}

/** Parses numbered records one character at a time and collects them. */
export function drainCharacters(count: number): ReadonlyArray<Record<string, unknown>> {
	if (count <= 0) return []
	const stream = Array.from({ length: count }, (_, index) => JSON.stringify({ index }) + LF).join(
		'',
	)
	return feedChunks(new NDJSONParser(), Array.from(stream))
}

// ── Strict-mode fixtures: refused lines, trimmed spaces, and hand-decoded corpora ──

/** Lists titled complete lines, each without a line terminator, that are not valid JSON. */
export const MALFORMED_LINES: ReadonlyArray<readonly [string, string]> = Object.freeze([
	['prose', 'not json at all'],
	['truncated object', '{"oops":'],
	['trailing comma', '{"a":1,}'],
	['single quotes', "{'a':1}"],
	['unquoted key', '{a:1}'],
	['two values on one line', '{"a":1} {"b":2}'],
	['bare word', 'NaN'],
])

/** Lists titled complete lines that are valid JSON but not a plain record. */
export const NON_RECORD_LINES: ReadonlyArray<readonly [string, string]> = Object.freeze([
	['empty array', '[]'],
	['array', '[1,2]'],
	['null', 'null'],
	['integer', '42'],
	['negative zero', '-0'],
	['exponent', '1e3'],
	['string', '"s"'],
	['true', 'true'],
	['false', 'false'],
])

/** Lists option values that leave a parser strict: absence, `undefined`, or `true`. */
export const STRICT_OPTIONS: readonly unknown[] = Object.freeze([
	undefined,
	{},
	{ strict: undefined },
	{ strict: true },
])

/** Lists malformed parser option inputs refused with `NDJSONError` code `'OPTION'`. */
export const INVALID_OPTIONS: ReadonlyArray<readonly [string, unknown]> = Object.freeze([
	['non-record null', null],
	['non-record primitive', 42],
	['non-record array', []],
	['string strict flag true', { strict: 'true' }],
	['string strict flag false', { strict: 'false' }],
	['numeric strict flag', { strict: 0 }],
	['zero limit', { limit: 0 }],
	['negative limit', { limit: -1 }],
	['fractional limit', { limit: 1.5 }],
	['NaN limit', { limit: Number.NaN }],
	['infinite limit', { limit: Number.POSITIVE_INFINITY }],
	['string limit', { limit: '10' }],
	['unknown key', { unknownKey: true }],
])

/** Lists titled chunk values that are not strings, none of which a stream ever delivers as text. */
export const NON_STRING_CHUNKS: ReadonlyArray<readonly [string, unknown]> = Object.freeze([
	['undefined', undefined],
	['null', null],
	['number', 42],
	['boolean', true],
	['record', {}],
	['array', ['{"a":1}\n']],
	['bytes', new Uint8Array([123, 125, 10])],
])

/**
 * Lists titled single code points that `String.prototype.trim` strips, every one but LF,
 * each written as an escape so no invisible or control character sits in the source.
 */
export const TRIMMED_SPACES: ReadonlyArray<readonly [string, string]> = Object.freeze([
	['character tabulation', '\u{9}'],
	['line tabulation', '\u{B}'],
	['form feed', '\u{C}'],
	['carriage return', '\u{D}'],
	['space', '\u{20}'],
	['no-break space', '\u{A0}'],
	['ogham space mark', '\u{1680}'],
	['en quad', '\u{2000}'],
	['em quad', '\u{2001}'],
	['en space', '\u{2002}'],
	['em space', '\u{2003}'],
	['three-per-em space', '\u{2004}'],
	['four-per-em space', '\u{2005}'],
	['six-per-em space', '\u{2006}'],
	['figure space', '\u{2007}'],
	['punctuation space', '\u{2008}'],
	['thin space', '\u{2009}'],
	['hair space', '\u{200A}'],
	['line separator', '\u{2028}'],
	['paragraph separator', '\u{2029}'],
	['narrow no-break space', '\u{202F}'],
	['medium mathematical space', '\u{205F}'],
	['ideographic space', '\u{3000}'],
	['zero width no-break space', '\u{FEFF}'],
])

/**
 * Holds a stream of object lines with an empty line, a line of spaces and a tab, a
 * CRLF-terminated record, a line holding only CR, and an escaped newline inside a string.
 */
export const CLEAN_CORPUS =
	'{"id":1,"text":"alpha"}' +
	LF +
	LF +
	'   ' +
	TAB_CHARACTER +
	LF +
	'{"id":2,"nested":{"list":[1,2,3]}}' +
	CR +
	LF +
	CR +
	LF +
	'{"id":3,"text":"line' +
	BACKSLASH +
	'nbreak"}' +
	LF +
	'{"id":4,"text":"omega"}' +
	LF

/** Lists the records of `CLEAN_CORPUS`, decoded by hand. */
export const CLEAN_RECORDS: ReadonlyArray<Record<string, unknown>> = Object.freeze([
	{ id: 1, text: 'alpha' },
	{ id: 2, nested: { list: [1, 2, 3] } },
	{ id: 3, text: 'line' + LF + 'break' },
	{ id: 4, text: 'omega' },
])

/** Holds object lines interleaved with malformed, non-record, blank, and CRLF lines. */
export const MIXED_CORPUS =
	'{"a":1}' +
	LF +
	'not json' +
	LF +
	'[1,2]' +
	LF +
	LF +
	'{"b":2}' +
	CR +
	LF +
	'null' +
	LF +
	'   ' +
	LF +
	'{"c":' +
	LF +
	'42' +
	CR +
	LF +
	'{"d":{"e":[true]}}' +
	LF +
	'"text"' +
	LF +
	"{'x':1}" +
	LF +
	'{"f":"g"}' +
	LF

/** Lists the object records of `MIXED_CORPUS`, decoded by hand. */
export const MIXED_RECORDS: ReadonlyArray<Record<string, unknown>> = Object.freeze([
	{ a: 1 },
	{ b: 2 },
	{ d: { e: [true] } },
	{ f: 'g' },
])

/** Builds a throwing getter record fixture for serialization failure tests. */
export function buildThrowingGetterRecord(): Record<string, unknown> {
	return Object.defineProperty({}, 'boom', {
		enumerable: true,
		get() {
			throw new Error('getter fault')
		},
	})
}

/** Builds a record whose `toJSON` returns an array for refusal tests. */
export function buildArrayToJSONRecord(): Record<string, unknown> {
	return {
		toJSON() {
			return [1, 2]
		},
	}
}

/** Builds a record whose `toJSON` returns `undefined` for refusal tests. */
export function buildUndefinedToJSONRecord(): Record<string, unknown> {
	return {
		toJSON() {
			return undefined
		},
	}
}

/** Builds an array whose slot getter throws an `Error` for serialization failure tests. */
export function buildThrowingElementArray(): ReadonlyArray<Record<string, unknown>> {
	const records: Array<Record<string, unknown>> = [{ a: 1 }]
	Object.defineProperty(records, 0, {
		enumerable: true,
		get() {
			throw new Error('slot fault')
		},
	})
	return records
}

/** Builds a proxy options container whose `ownKeys` trap throws a `RangeError`. */
export function buildThrowingOptionProxy(): Record<string, unknown> {
	return new Proxy(
		{},
		{
			ownKeys() {
				throw new RangeError('option trap')
			},
		},
	)
}

/** Builds an array proxy whose `length` getter throws an `Error`. */
export function buildThrowingLengthProxy(): ReadonlyArray<Record<string, unknown>> {
	return new Proxy([{ a: 1 }], {
		get(target, key, receiver) {
			if (key === 'length') throw new Error('length fault')
			return Reflect.get(target, key, receiver)
		},
	})
}

/** Builds an array proxy whose `length` getter returns `length`. */
export function buildLengthProxy(length: number): ReadonlyArray<Record<string, unknown>> {
	return new Proxy([{ a: 1 }], {
		get(target, key, receiver) {
			if (key === 'length') return length
			return Reflect.get(target, key, receiver)
		},
	})
}
