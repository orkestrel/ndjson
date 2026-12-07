import { matchesNDJSON } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	BACKSLASH,
	CLEAN_CORPUS,
	CR,
	LF,
	MALFORMED_LINES,
	NON_RECORD_LINES,
	NON_STRING_CHUNKS,
	tabulation,
} from '../../setup.js'

describe('matchesNDJSON — positive multi-record inputs', () => {
	it('returns true for two or more JSON record lines', () => {
		expect(matchesNDJSON('{"a":1}' + LF + '{"b":2}')).toBe(true)
		expect(matchesNDJSON('{"a":1}' + LF + '{"b":2}' + LF)).toBe(true)
		expect(matchesNDJSON('{"a":1}' + CR + LF + '{"b":2}' + CR + LF)).toBe(true)
		expect(matchesNDJSON('{"a":1}' + LF + '{"b":2}' + LF + '{"c":3}' + LF)).toBe(true)
	})

	it('returns true for multi-record NDJSON containing blank lines or escaped newlines', () => {
		expect(matchesNDJSON(CLEAN_CORPUS)).toBe(true)
		expect(
			matchesNDJSON('{"a":"x' + BACKSLASH + 'ny"}' + LF + '{"b":"p' + BACKSLASH + 'nq"}' + LF),
		).toBe(true)
	})
})

describe('matchesNDJSON — single-line JSON stays disjoint', () => {
	it('returns false for a single JSON object line', () => {
		expect(matchesNDJSON('{"a":1}')).toBe(false)
		expect(matchesNDJSON('{"a":1}' + LF)).toBe(false)
		expect(matchesNDJSON('{"a":1}' + CR + LF)).toBe(false)
		expect(matchesNDJSON('  {"a":1}  ' + LF + LF)).toBe(false)
	})
})

describe('matchesNDJSON — empty, prose, and invalid inputs', () => {
	it.for<readonly [string, string]>([
		['empty string', ''],
		['spaces only', '   '],
		['single LF', LF],
		['multiple blank lines', LF + tabulation + LF + CR + LF],
	])('returns false for %s', ([, input]) => {
		expect(matchesNDJSON(input)).toBe(false)
	})

	it('returns false for multi-line array or primitive JSON lines', () => {
		expect(matchesNDJSON('[1]' + LF + '[2]')).toBe(false)
		expect(matchesNDJSON('42' + LF + '"hi"')).toBe(false)
		expect(matchesNDJSON('null' + LF + 'true')).toBe(false)
	})

	it.for(NON_RECORD_LINES)(
		'returns false when a non-record JSON line (%s) follows valid records',
		([, line]) => {
			expect(matchesNDJSON('{"a":1}' + LF + '{"b":2}' + LF + line)).toBe(false)
		},
	)

	it.for(MALFORMED_LINES)(
		'returns false when a malformed line (%s) appears after valid records',
		([, line]) => {
			expect(matchesNDJSON('{"a":1}' + LF + '{"b":2}' + LF + line)).toBe(false)
		},
	)

	it('returns false for prose and trailing prose', () => {
		expect(matchesNDJSON('hello' + LF + 'world')).toBe(false)
		expect(matchesNDJSON('{"a":1}' + LF + '{"b":2}' + LF + 'trailing prose')).toBe(false)
	})

	it('returns false for multi-line pretty-printed JSON', () => {
		expect(matchesNDJSON('{' + LF + '  "a": 1' + LF + '}')).toBe(false)
		expect(
			matchesNDJSON('{' + LF + '  "a": 1' + LF + '}' + LF + '{' + LF + '  "b": 2' + LF + '}'),
		).toBe(false)
	})

	it.for(NON_STRING_CHUNKS)(
		'returns false without throwing for non-string input (%s)',
		([, value]) => {
			expect(Reflect.apply(matchesNDJSON, undefined, [value])).toBe(false)
		},
	)
})
