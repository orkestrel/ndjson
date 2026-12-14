import { NDJSONError, NDJSON_ERROR_BRAND, NDJSON_ERROR_CODES, isNDJSONError } from '@src/core'
import { describe, expect, it } from 'vitest'

describe('NDJSONError and isNDJSONError', () => {
	it('constructs with every declared code, context, and cause', () => {
		const cause = new RangeError('underlying')
		const errors = NDJSON_ERROR_CODES.map(
			(code, index) =>
				new NDJSONError(`message-${code}`, {
					code,
					context: { line: index + 1 },
					cause,
				}),
		)

		expect(errors.map((error) => error.code)).toEqual([...NDJSON_ERROR_CODES])
		expect(errors.map((error) => error.context)).toEqual([
			{ line: 1 },
			{ line: 2 },
			{ line: 3 },
			{ line: 4 },
		])
		expect(errors.every((error) => error.cause === cause && error.name === 'NDJSONError')).toBe(
			true,
		)
		expect(errors.every((error) => isNDJSONError(error))).toBe(true)
	})

	it('accepts an NDJSONError subclass without requiring its name', () => {
		class DerivedError extends NDJSONError {}

		const derived = new DerivedError('derived', { code: 'RECORD' })
		derived.name = 'DerivedError'
		const fnContext = new NDJSONError('function context', { code: 'RECORD' })
		Object.defineProperty(fnContext, 'context', { value: () => undefined })
		const mapContext = new NDJSONError('instance context', { code: 'LIMIT' })
		Object.defineProperty(mapContext, 'context', { value: new Map() })

		expect(isNDJSONError(derived)).toBe(true)
		expect(isNDJSONError(fnContext)).toBe(true)
		expect(isNDJSONError(mapContext)).toBe(true)
	})

	it('refuses a look-alike, proxy, bare branded Error, plain branded object, unknown code, or invalid context', () => {
		class LookalikeError extends Error {
			readonly code = 'SYNTAX' as const
		}

		const bareBranded = new Error('bare')
		Object.defineProperty(bareBranded, NDJSON_ERROR_BRAND, { value: bareBranded })
		Object.defineProperty(bareBranded, 'code', { value: 'SYNTAX' })
		const plain = { code: 'SYNTAX' }
		Object.defineProperty(plain, NDJSON_ERROR_BRAND, { value: plain })
		const unknownCode = new NDJSONError('foreign', { code: 'SYNTAX' })
		Object.defineProperty(unknownCode, 'code', { value: 'FOREIGN' })
		const badContext = new NDJSONError('bad context', { code: 'LIMIT' })
		Object.defineProperty(badContext, 'context', { value: 42 })

		const values = [
			new LookalikeError('look-alike'),
			new Proxy(new NDJSONError('proxied', { code: 'SYNTAX' }), {}),
			bareBranded,
			plain,
			unknownCode,
			badContext,
			undefined,
			null,
		]

		expect(values.map((value) => isNDJSONError(value))).toEqual(values.map(() => false))
	})

	it('stamps a hidden, fixed brand', () => {
		const error = new NDJSONError('branded', { code: 'RECORD' })
		const descriptor = Object.getOwnPropertyDescriptor(error, NDJSON_ERROR_BRAND)

		expect(descriptor?.value).toBe(error)
		expect(descriptor?.enumerable).toBe(false)
		expect(descriptor?.writable).toBe(false)
	})
})
