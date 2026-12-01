import { NDJSONParser, createNDJSONParser, isNDJSONError } from '@src/core'
import { captureError, feedChunks } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import { LF } from '../../setup.js'

// The parser factory — createNDJSONParser returns a working NDJSONParserInterface.
// Full buffering / malformed / cross-chunk behavior lives in NDJSONParser.test.ts;
// here we assert the factory hands back a usable, independent handle.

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

	it('isolates state across independent createNDJSONParser() instances', () => {
		const first = createNDJSONParser()
		const second = createNDJSONParser()

		expect(first.parse('{"buffered":true')).toEqual([])
		expect(second.parse('{"independent":true}\n')).toEqual([{ independent: true }])
		// The first instance's buffered fragment is untouched by the second's activity.
		expect(first.parse('}\n')).toEqual([{ buffered: true }])
	})

	it('behaves identically between createNDJSONParser() and `new NDJSONParser()` over a shared corpus', () => {
		const corpus =
			'{"message":{"content":"The"},"done":false}\n' +
			'{"message":{"content":" quick"},"done":false}\n' +
			'{"message":{"content":""},"done":true,"eval_count":2}\n'

		const fromFactory = feedChunks(createNDJSONParser(), [corpus])
		const fromClass = feedChunks(new NDJSONParser(), [corpus])

		expect(fromFactory).toEqual(fromClass)
	})

	it('refuses a bad line through the factory by default', () => {
		const error = captureError(() => createNDJSONParser().parse('not json' + LF))

		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})

	it('skips a bad line when built lenient', () => {
		const parser = createNDJSONParser({ strict: false })

		expect(parser.parse('not json' + LF + '{"a":1}' + LF)).toEqual([{ a: 1 }])
	})
})
