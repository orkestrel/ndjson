import { NDJSONParser, createNDJSONParser, isNDJSONError } from '@src/core'
import { captureError, feedChunks } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import { INVALID_OPTIONS, LF, buildThrowingOptionProxy } from '../../setup.js'

// The parser factory — createNDJSONParser returns a working NDJSONParserInterface.
// Full buffering, malformed, and cross-chunk behavior lives in NDJSONParser.test.ts;
// these cases assert the factory hands back isolated, working handles.

describe('createNDJSONParser', () => {
	it('returns a working NDJSONParserInterface (parses a complete line)', () => {
		const parser = createNDJSONParser()

		expect(parser.parse('{"a":1}\n')).toEqual([{ a: 1 }])
	})

	it('buffers a line split across calls until its newline arrives', () => {
		const parser = createNDJSONParser()

		expect(parser.parse('{"a":1,"b')).toEqual([])
		expect(parser.parse('":2}\n')).toEqual([{ a: 1, b: 2 }])
	})

	it('drops buffered state on clear', () => {
		const parser = createNDJSONParser({ strict: false })

		expect(parser.parse('{"a":1,"b')).toEqual([])
		parser.clear()

		expect(parser.parse('":2}\n{"fresh":true}\n')).toEqual([{ fresh: true }])
	})

	it('hands back independent handles that do not share buffer state', () => {
		const first = createNDJSONParser()
		const second = createNDJSONParser()

		// A partial buffered in `first` must not leak into `second`.
		expect(first.parse('{"a":1')).toEqual([])
		expect(second.parse('{"c":3}\n')).toEqual([{ c: 3 }])
		expect(first.parse('}\n')).toEqual([{ a: 1 }])
	})

	it('matches literal corpus records and direct NDJSONParser output', () => {
		const corpus =
			'{"message":{"content":"The"},"done":false}\n' +
			'{"message":{"content":" quick"},"done":false}\n' +
			'{"message":{"content":""},"done":true,"eval_count":2}\n'
		const expected = [
			{ message: { content: 'The' }, done: false },
			{ message: { content: ' quick' }, done: false },
			{ message: { content: '' }, done: true, eval_count: 2 },
		]

		const fromFactory = feedChunks(createNDJSONParser(), [corpus])
		const fromClass = feedChunks(new NDJSONParser(), [corpus])

		expect(fromFactory).toEqual(expected)
		expect(fromClass).toEqual(expected)
	})

	it('refuses a bad line through the factory by default', () => {
		const error = captureError(() => createNDJSONParser().parse('not json' + LF))

		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})

	it('skips a bad line when built lenient and counts skipped lines across flush', () => {
		const parser = createNDJSONParser({ strict: false })

		expect(parser.parse('not json' + LF + '{"a":1}' + LF + '{"unterminated":')).toEqual([{ a: 1 }])
		expect(parser.skipped).toBe(1)
		expect(parser.flush()).toEqual([])
		expect(parser.skipped).toBe(2)
		parser.clear()
		expect(parser.skipped).toBe(0)
	})

	it('flushes a trailing valid record and enforces configured limit', () => {
		const parser = createNDJSONParser({ limit: 10 })

		expect(parser.parse('{"a":1}')).toEqual([])
		expect(parser.flush()).toEqual([{ a: 1 }])
		const limitError = captureError(() => parser.parse('{"toolong":1}'))
		expect(isNDJSONError(limitError) && limitError.code).toBe('LIMIT')
	})

	it.for(INVALID_OPTIONS)('refuses malformed option (%s) with OPTION', ([, options]) => {
		const error = captureError(() => Reflect.apply(createNDJSONParser, undefined, [options]))

		expect(isNDJSONError(error) && error.code).toBe('OPTION')
	})

	it('forwards key, known keys, and underlying cause in OPTION failures', () => {
		const unknownError = captureError(() =>
			Reflect.apply(createNDJSONParser, undefined, [{ unknownKey: true }]),
		)
		expect(isNDJSONError(unknownError) && unknownError.code).toBe('OPTION')
		expect(isNDJSONError(unknownError) && unknownError.context).toEqual({
			key: 'unknownKey',
			reason: 'unknown',
			known: ['strict', 'limit'],
		})

		const trapError = captureError(() => createNDJSONParser(buildThrowingOptionProxy()))
		expect(isNDJSONError(trapError) && trapError.code).toBe('OPTION')
		expect(isNDJSONError(trapError) && trapError.cause).toBeInstanceOf(RangeError)
	})
})
