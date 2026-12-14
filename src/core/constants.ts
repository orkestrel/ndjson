import type { NDJSONErrorCode } from './types.js'

/**
 * Identifies branded {@link NDJSONError} instances across module formats and package copies.
 *
 * @example
 * ```ts
 * import { NDJSONError, NDJSON_ERROR_BRAND } from '@orkestrel/ndjson'
 *
 * const error = new NDJSONError('bad line', { code: 'SYNTAX' })
 * Reflect.get(error, NDJSON_ERROR_BRAND) === error // true
 * ```
 */
export const NDJSON_ERROR_BRAND = Symbol.for('@orkestrel/ndjson.NDJSONError')

/**
 * Lists the declared {@link NDJSONErrorCode} literals, frozen.
 *
 * @example
 * ```ts
 * import { NDJSON_ERROR_CODES } from '@orkestrel/ndjson'
 *
 * NDJSON_ERROR_CODES.includes('LIMIT') // true
 * ```
 */
export const NDJSON_ERROR_CODES: readonly NDJSONErrorCode[] = Object.freeze([
	'SYNTAX',
	'RECORD',
	'LIMIT',
	'OPTION',
])
