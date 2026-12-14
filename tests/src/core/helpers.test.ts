import {
	createNDJSONParser,
	extractNDJSONLines,
	isNDJSONError,
	matchesNDJSON,
	parseNDJSON,
	renderNDJSON,
} from '@src/core'
import { captureError } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	BACKSLASH,
	CLEAN_CORPUS,
	CR,
	LF,
	MALFORMED_LINES,
	NON_RECORD_LINES,
	NON_STRING_CHUNKS,
	buildArrayToJSONRecord,
	buildLengthProxy,
	buildThrowingElementArray,
	buildThrowingGetterRecord,
	buildThrowingLengthProxy,
	buildUndefinedToJSONRecord,
	TAB_CHARACTER,
} from '../../setup.js'

describe('extractNDJSONLines', () => {
	it('splits on LF, trims whitespace around lines, and skips blank lines without decoding JSON', () => {
		expect(
			extractNDJSONLines(
				'  {"a":1}  ' + LF + LF + '   ' + TAB_CHARACTER + LF + 'not-json' + CR + LF,
			),
		).toEqual(['{"a":1}', 'not-json'])
		expect(extractNDJSONLines('   ' + LF + '  ')).toEqual([])
	})

	it.for(NON_STRING_CHUNKS)('returns an empty array for non-string input (%s)', ([, value]) => {
		expect(Reflect.apply(extractNDJSONLines, undefined, [value])).toEqual([])
	})
})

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
		['multiple blank lines', LF + TAB_CHARACTER + LF + CR + LF],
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

describe('renderNDJSON', () => {
	it('returns an empty string for an empty record array', () => {
		expect(renderNDJSON([])).toBe('')
	})

	it('serializes plain records as LF-delimited lines and round-trips through parseNDJSON and NDJSONParser', () => {
		const input = [
			{ a: 1, text: 'hello' + LF + 'world' },
			{ b: [true, null, 3.5], nested: { ok: true } },
		]
		const encoded = renderNDJSON(input)

		expect(encoded).toBe(
			'{"a":1,"text":"hello\\nworld"}\n{"b":[true,null,3.5],"nested":{"ok":true}}\n',
		)
		expect(parseNDJSON(encoded)).toEqual(input)
		expect(createNDJSONParser().parse(encoded)).toEqual(input)
	})

	it('refuses a non-array records input with RECORD and absent context', () => {
		const error = captureError(() => Reflect.apply(renderNDJSON, undefined, ['not an array']))

		expect(isNDJSONError(error) && error.code).toBe('RECORD')
		expect(isNDJSONError(error) && error.context).toBeUndefined()
	})

	it('refuses sparse slots and non-record entries with the 1-based failing line number', () => {
		const sparse: Array<Record<string, unknown>> = []
		sparse[0] = { ok: true }
		sparse.length = 2
		const sparseError = captureError(() => renderNDJSON(sparse))
		expect(isNDJSONError(sparseError) && sparseError.code).toBe('RECORD')
		expect(isNDJSONError(sparseError) && sparseError.context).toEqual({ line: 2 })

		const nonRecordError = captureError(() =>
			Reflect.apply(renderNDJSON, undefined, [[{ a: 1 }, [2], { c: 3 }]]),
		)
		expect(isNDJSONError(nonRecordError) && nonRecordError.code).toBe('RECORD')
		expect(isNDJSONError(nonRecordError) && nonRecordError.context).toEqual({ line: 2 })
	})

	it('refuses circular objects, bigint properties, throwing getters, and non-object toJSON outputs', () => {
		const cyclic: Record<string, unknown> = { ok: true }
		cyclic['self'] = cyclic
		const cycleError = captureError(() => renderNDJSON([cyclic]))
		expect(isNDJSONError(cycleError) && cycleError.code).toBe('RECORD')
		expect(isNDJSONError(cycleError) && cycleError.context).toEqual({ line: 1 })
		expect(isNDJSONError(cycleError) && cycleError.cause).toBeInstanceOf(TypeError)

		const bigintError = captureError(() => renderNDJSON([{ n: 1n }]))
		expect(isNDJSONError(bigintError) && bigintError.code).toBe('RECORD')
		expect(isNDJSONError(bigintError) && bigintError.cause).toBeInstanceOf(TypeError)

		const throwingGetter = buildThrowingGetterRecord()
		const getterError = captureError(() => renderNDJSON([throwingGetter]))
		expect(isNDJSONError(getterError) && getterError.code).toBe('RECORD')
		expect(isNDJSONError(getterError) && getterError.context).toEqual({ line: 1 })

		const elementError = captureError(() => renderNDJSON(buildThrowingElementArray()))
		expect(isNDJSONError(elementError) && elementError.code).toBe('RECORD')
		expect(isNDJSONError(elementError) && elementError.context).toEqual({ line: 1 })
		expect(isNDJSONError(elementError) && elementError.cause).toBeInstanceOf(Error)

		const lengthError = captureError(() => renderNDJSON(buildThrowingLengthProxy()))
		expect(isNDJSONError(lengthError) && lengthError.code).toBe('RECORD')
		expect(isNDJSONError(lengthError) && lengthError.context).toBeUndefined()
		expect(isNDJSONError(lengthError) && lengthError.cause).toBeInstanceOf(Error)

		const overflowError = captureError(() => renderNDJSON(buildLengthProxy(2 ** 32)))
		expect(isNDJSONError(overflowError) && overflowError.code).toBe('RECORD')
		expect(isNDJSONError(overflowError) && overflowError.context).toBeUndefined()
		expect(isNDJSONError(overflowError) && overflowError.cause).toBeUndefined()

		const negativeError = captureError(() => renderNDJSON(buildLengthProxy(-1)))
		expect(isNDJSONError(negativeError) && negativeError.code).toBe('RECORD')
		expect(isNDJSONError(negativeError) && negativeError.context).toBeUndefined()
		expect(isNDJSONError(negativeError) && negativeError.cause).toBeUndefined()

		const fractionalError = captureError(() => renderNDJSON(buildLengthProxy(1.5)))
		expect(isNDJSONError(fractionalError) && fractionalError.code).toBe('RECORD')
		expect(isNDJSONError(fractionalError) && fractionalError.context).toBeUndefined()
		expect(isNDJSONError(fractionalError) && fractionalError.cause).toBeUndefined()

		const revoked = Proxy.revocable([{ a: 1 }], {})
		revoked.revoke()
		const revokedError = captureError(() => renderNDJSON(revoked.proxy))
		expect(isNDJSONError(revokedError) && revokedError.code).toBe('RECORD')
		expect(isNDJSONError(revokedError) && revokedError.context).toBeUndefined()
		expect(isNDJSONError(revokedError) && revokedError.cause).toBeUndefined()

		const arrayToJSON = buildArrayToJSONRecord()
		const undefinedToJSON = buildUndefinedToJSONRecord()
		expect(isNDJSONError(captureError(() => renderNDJSON([arrayToJSON])))).toBe(true)
		expect(isNDJSONError(captureError(() => renderNDJSON([undefinedToJSON])))).toBe(true)
	})
})
