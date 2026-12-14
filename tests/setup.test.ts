// The shared test infrastructure's own proof. `tests/setup.ts` exports the wire
// constants and corpus fixtures that the `src:core` suites feed the parser
// through, so each one is proved here rather than trusted. It covers the
// workspace's fixtures rather than one module, which is why it sits at the tests root
// in its own `setup` project.
//
// Every expectation arrives by a route `tests/setup.ts` cannot share: the wire
// constants through the compiler's escape table and the platform's JSON grammar,
// and the strict-mode fixtures through `JSON.parse` and Unicode whitespace matching.
// This package is core-only, so `tests/setup.ts` is host-independent and the whole
// module is reachable from the Node `setup` project.

import { attempt, isInstance } from '@orkestrel/contract'
import { captureError } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	BACKSLASH,
	buildArrayToJSONRecord,
	buildLengthProxy,
	buildThrowingElementArray,
	buildThrowingGetterRecord,
	buildThrowingLengthProxy,
	buildThrowingOptionProxy,
	buildUndefinedToJSONRecord,
	CLEAN_CORPUS,
	CLEAN_RECORDS,
	CR,
	drainCharacters,
	drainStream,
	FF,
	INVALID_OPTIONS,
	LF,
	MALFORMED_LINES,
	MIXED_CORPUS,
	MIXED_RECORDS,
	NON_RECORD_LINES,
	NON_STRING_CHUNKS,
	STRICT_OPTIONS,
	TAB_CHARACTER,
	TRIMMED_SPACES,
	VT,
} from './setup.js'

describe('wire constants', () => {
	it('spells each constant as the single character its name denotes', () => {
		// Second route: the compiler's escape table rather than `String.fromCharCode`.
		expect([LF, CR, TAB_CHARACTER, FF, VT, BACKSLASH]).toEqual(['\n', '\r', '\t', '\f', '\v', '\\'])
	})

	it('keeps every constant distinct and one character wide, so a corpus can mix them', () => {
		const constants = [LF, CR, TAB_CHARACTER, FF, VT, BACKSLASH]

		expect(new Set(constants).size).toBe(constants.length)
		expect(constants.filter((constant) => constant.length !== 1)).toEqual([])
	})

	it('composes BACKSLASH with a letter into the JSON escape a consumer embeds in a line', () => {
		// The `src:core` suites build wire lines like `{"content":"a\nb\tc"}` from
		// BACKSLASH plus a letter. Second route: the platform's JSON grammar decodes it.
		const decoded: unknown = JSON.parse('{"content":"a' + BACKSLASH + 'nb' + BACKSLASH + 'tc"}')

		expect(decoded).toEqual({ content: 'a' + LF + 'b' + TAB_CHARACTER + 'c' })
	})
})

describe('drainStream', () => {
	it('parses CLEAN_CORPUS across fixed-width chunks into CLEAN_RECORDS', () => {
		expect(drainStream(CLEAN_CORPUS, 7)).toEqual(CLEAN_RECORDS)
	})

	it('returns an empty array for an empty stream', () => {
		expect(drainStream('', 4)).toEqual([])
	})
})

describe('drainCharacters', () => {
	it('parses the requested count of numbered records one character at a time', () => {
		expect(drainCharacters(3)).toEqual([{ index: 0 }, { index: 1 }, { index: 2 }])
	})

	it('returns an empty array when count is zero', () => {
		expect(drainCharacters(0)).toEqual([])
	})
})

// Each expectation comes from the platform's JSON grammar or its regular-expression
// whitespace class, never from the parser these fixtures feed.
describe('strict-mode fixtures', () => {
	it('makes JSON.parse refuse each malformed line', () => {
		const accepted = MALFORMED_LINES.filter(([, line]) => {
			const error = captureError(() => JSON.parse(line))
			return !isInstance(error, SyntaxError)
		}).map(([title]) => title)

		expect(accepted).toEqual([])
		expect(MALFORMED_LINES.filter(([, line]) => line.includes(LF) || line.includes(CR))).toEqual([])
		expect(new Set(MALFORMED_LINES.map(([title]) => title)).size).toBe(MALFORMED_LINES.length)
	})

	it('parses each non-record line to a non-object', () => {
		const objects = NON_RECORD_LINES.filter(([, line]) => {
			const value: unknown = JSON.parse(line)
			return value !== null && !Array.isArray(value) && typeof value === 'object'
		}).map(([title]) => title)

		expect(objects).toEqual([])
		expect(new Set(NON_RECORD_LINES.map(([title]) => title)).size).toBe(NON_RECORD_LINES.length)
	})

	it('lists only chunk values that are not strings', () => {
		const strings = NON_STRING_CHUNKS.filter(([, chunk]) => typeof chunk === 'string').map(
			([title]) => title,
		)

		expect(strings).toEqual([])
		expect(new Set(NON_STRING_CHUNKS.map(([title]) => title)).size).toBe(NON_STRING_CHUNKS.length)
	})

	it('lists each code point trim strips but LF', () => {
		const spaces = TRIMMED_SPACES.map(([, space]) => space)
		const expected = Array.from({ length: 0x10000 }, (_, point) =>
			String.fromCodePoint(point),
		).filter((character) => character !== LF && /^\s$/u.test(character))

		expect(new Set(TRIMMED_SPACES.map(([title]) => title)).size).toBe(TRIMMED_SPACES.length)
		expect(spaces.filter((space) => Array.from(space).length !== 1 || space.trim() !== '')).toEqual(
			[],
		)
		expect(spaces.toSorted()).toEqual(expected)
	})

	it('lets JSON.parse admit only TAB, CR, and SP', () => {
		const admitted = TRIMMED_SPACES.filter(([, space]) => {
			const error = captureError(() => JSON.parse('{"a":1}' + space))
			return !isInstance(error, SyntaxError)
		}).map(([, space]) => space)

		expect(admitted).toEqual([TAB_CHARACTER, CR, ' '])
	})

	it('exposes strict option variants, malformed option entries, and serialization fault builders', () => {
		expect(STRICT_OPTIONS).toStrictEqual([undefined, {}, { strict: undefined }, { strict: true }])
		expect(INVALID_OPTIONS.map(([title]) => title)).toEqual([
			'non-record null',
			'non-record primitive',
			'non-record array',
			'string strict flag true',
			'string strict flag false',
			'numeric strict flag',
			'zero limit',
			'negative limit',
			'fractional limit',
			'NaN limit',
			'infinite limit',
			'string limit',
			'unknown key',
		])
		expect(JSON.stringify(buildArrayToJSONRecord())).toBe('[1,2]')
		expect(JSON.stringify(buildUndefinedToJSONRecord())).toBeUndefined()
		expect(captureError(() => Object.values(buildThrowingGetterRecord()))).toBeInstanceOf(Error)
		expect(captureError(() => buildThrowingElementArray()[0])).toBeInstanceOf(Error)
		expect(captureError(() => Reflect.ownKeys(buildThrowingOptionProxy()))).toBeInstanceOf(
			RangeError,
		)
		expect(captureError(() => buildThrowingLengthProxy().length)).toBeInstanceOf(Error)
		expect(buildLengthProxy(2 ** 32).length).toBe(2 ** 32)
		expect(buildLengthProxy(-1).length).toBe(-1)
		expect(buildLengthProxy(1.5).length).toBe(1.5)
	})

	it('decodes CLEAN_CORPUS to CLEAN_RECORDS', () => {
		const records = CLEAN_CORPUS.split(/\r?\n/u)
			.filter((line) => line.trim() !== '')
			.map((line): unknown => JSON.parse(line))

		expect(records).toEqual(CLEAN_RECORDS)
	})

	it('keeps the plain objects of MIXED_CORPUS', () => {
		const objects = MIXED_CORPUS.split(LF).flatMap((line) => {
			const result = attempt((): unknown => JSON.parse(line))
			return result.success &&
				result.value !== null &&
				typeof result.value === 'object' &&
				Object.getPrototypeOf(result.value) === Object.prototype
				? [result.value]
				: []
		})

		expect(objects).toEqual(MIXED_RECORDS)
	})
})
