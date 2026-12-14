import { NDJSON_ERROR_BRAND, NDJSON_ERROR_CODES, isNDJSONErrorCode } from '@src/core'
import { describe, expect, it } from 'vitest'

describe('isNDJSONErrorCode', () => {
	it('accepts every declared NDJSONErrorCode literal and freezes error constants', () => {
		expect(NDJSON_ERROR_BRAND).toBe(Symbol.for('@orkestrel/ndjson.NDJSONError'))
		expect(Object.isFrozen(NDJSON_ERROR_CODES)).toBe(true)
		expect(NDJSON_ERROR_CODES).toEqual(['SYNTAX', 'RECORD', 'LIMIT', 'OPTION'])
		expect(
			(['SYNTAX', 'RECORD', 'LIMIT', 'OPTION'] as const).map((code) => isNDJSONErrorCode(code)),
		).toEqual([true, true, true, true])
	})

	it('refuses unknown strings, case variants, and non-string values', () => {
		const invalid: readonly unknown[] = [
			'syntax',
			'FOREIGN',
			'',
			undefined,
			null,
			42,
			true,
			{},
			['SYNTAX'],
			Symbol('SYNTAX'),
		]

		expect(invalid.map((value) => isNDJSONErrorCode(value))).toEqual(invalid.map(() => false))
	})
})
