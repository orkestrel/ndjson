import type { Guard } from '@orkestrel/contract'
import type { NDJSONErrorCode } from './types.js'
import { literalOf } from '@orkestrel/contract'
import { NDJSON_ERROR_CODES } from './constants.js'

/**
 * Checks whether an unknown value is a declared {@link NDJSONErrorCode}.
 *
 * @param value - The unknown candidate value to test
 * @returns True if `value` is `'SYNTAX'`, `'RECORD'`, `'LIMIT'`, or `'OPTION'`; false otherwise
 *
 * @example
 * ```ts
 * import { isNDJSONErrorCode } from '@orkestrel/ndjson'
 *
 * isNDJSONErrorCode('LIMIT') // true
 * isNDJSONErrorCode('UNKNOWN') // false
 * ```
 */
export const isNDJSONErrorCode: Guard<NDJSONErrorCode> = literalOf(NDJSON_ERROR_CODES)
