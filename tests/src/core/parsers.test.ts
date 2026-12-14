import { NDJSONParser, parseNDJSON } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	BACKSLASH,
	CLEAN_CORPUS,
	CLEAN_RECORDS,
	CR,
	LF,
	MALFORMED_LINES,
	NON_RECORD_LINES,
	NON_STRING_CHUNKS,
	TRIMMED_SPACES,
	TAB_CHARACTER,
} from '../../setup.js'

describe('parseNDJSON — valid records', () => {
	it('parses a single record line without a trailing newline', () => {
		expect(parseNDJSON('{"a":1}')).toEqual([{ a: 1 }])
	})

	it('parses a single record line with LF or CRLF terminator', () => {
		expect(parseNDJSON('{"a":1}' + LF)).toEqual([{ a: 1 }])
		expect(parseNDJSON('{"a":1}' + CR + LF)).toEqual([{ a: 1 }])
	})

	it('parses multiple record lines with and without a trailing newline', () => {
		expect(parseNDJSON('{"a":1}' + LF + '{"b":2}')).toEqual([{ a: 1 }, { b: 2 }])
		expect(parseNDJSON('{"a":1}' + CR + LF + '{"b":2}' + CR + LF)).toEqual([{ a: 1 }, { b: 2 }])
	})

	it('preserves nested values, unicode, and escaped control sequences inside strings', () => {
		const input =
			'{"n":1,"s":"line1' +
			BACKSLASH +
			'nline2' +
			BACKSLASH +
			't' +
			BACKSLASH +
			'r","b":true,"z":null,"o":{"k":[1,2]}}' +
			LF +
			'{"emoji":"\u{1F600}","cjk":"你好"}' +
			LF

		expect(parseNDJSON(input)).toEqual([
			{ n: 1, s: 'line1' + LF + 'line2' + TAB_CHARACTER + CR, b: true, z: null, o: { k: [1, 2] } },
			{ emoji: '\u{1F600}', cjk: '你好' },
		])
	})

	it('skips blank lines and matches NDJSONParser on CLEAN_CORPUS', () => {
		const parser = new NDJSONParser()

		expect(parseNDJSON(CLEAN_CORPUS)).toEqual(CLEAN_RECORDS)
		expect(parseNDJSON(CLEAN_CORPUS)).toEqual(parser.parse(CLEAN_CORPUS))
	})

	it.for(TRIMMED_SPACES)('trims %s around a valid record line', ([, space]) => {
		expect(parseNDJSON(space + '{"a":1}' + space + LF)).toEqual([{ a: 1 }])
	})

	it('keeps a literal __proto__ key without polluting Object.prototype', () => {
		const records = parseNDJSON('{"__proto__":{"polluted":true},"a":1}' + LF)

		expect(records?.map((record) => Object.keys(record))).toEqual([['__proto__', 'a']])
		expect(Reflect.get({}, 'polluted')).toBeUndefined()
	})

	it('returns a distinct array on each call', () => {
		const first = parseNDJSON('{"a":1}')
		const second = parseNDJSON('{"a":1}')

		expect(first).toEqual(second)
		expect(first).not.toBe(second)
	})
})

describe('parseNDJSON — empty and blank inputs', () => {
	it.for<readonly [string, string]>([
		['empty string', ''],
		['spaces only', '   '],
		['single LF', LF],
		['single CRLF', CR + LF],
		['multiple newlines', LF + LF + LF],
		['mixed whitespace lines', '  ' + TAB_CHARACTER + LF + CR + LF + '   '],
	])('returns undefined for %s', ([, input]) => {
		expect(parseNDJSON(input)).toBeUndefined()
	})
})

describe('parseNDJSON — invalid and non-record inputs', () => {
	it.for(MALFORMED_LINES)('returns undefined for malformed line (%s)', ([, line]) => {
		expect(parseNDJSON(line)).toBeUndefined()
		expect(parseNDJSON('{"ok":1}' + LF + line + LF)).toBeUndefined()
	})

	it.for(NON_RECORD_LINES)('returns undefined for non-record JSON line (%s)', ([, line]) => {
		expect(parseNDJSON(line)).toBeUndefined()
		expect(parseNDJSON('{"ok":1}' + LF + line + LF)).toBeUndefined()
	})

	it('returns undefined for multi-line array records', () => {
		expect(parseNDJSON('[1]' + LF + '[2]')).toBeUndefined()
	})

	it('returns undefined for multi-line prose and trailing prose', () => {
		expect(parseNDJSON('hello' + LF + 'world')).toBeUndefined()
		expect(parseNDJSON('{"a":1}' + LF + '{"b":2}' + LF + 'trailing prose')).toBeUndefined()
		expect(parseNDJSON('leading prose' + LF + '{"a":1}')).toBeUndefined()
	})

	it('returns undefined for multi-line pretty-printed JSON', () => {
		expect(parseNDJSON('{' + LF + '  "a": 1' + LF + '}')).toBeUndefined()
		expect(
			parseNDJSON('{' + LF + '  "a": 1' + LF + '}' + LF + '{' + LF + '  "b": 2' + LF + '}'),
		).toBeUndefined()
	})

	it('returns undefined for a CR-only stream with multiple objects on one line', () => {
		expect(parseNDJSON('{"a":1}' + CR + '{"b":2}' + CR)).toBeUndefined()
	})

	it.for(NON_STRING_CHUNKS)(
		'returns undefined without throwing for non-string input (%s)',
		([, value]) => {
			expect(Reflect.apply(parseNDJSON, undefined, [value])).toBeUndefined()
		},
	)

	it('never throws on extreme nesting depth', () => {
		const depth = 100_000
		const line = '{"a":'.repeat(depth) + '1' + '}'.repeat(depth)

		expect(() => parseNDJSON(line)).not.toThrow()
		expect(parseNDJSON('{"ok":true}')).toEqual([{ ok: true }])
	})
})
