import type { NDJSONErrorCode, NDJSONErrorOptions } from './types.js'
import { holds, INTRINSICS, isFunction, isInstance, isObject } from '@orkestrel/contract'
import { NDJSON_ERROR_BRAND } from './constants.js'
import { isNDJSONErrorCode } from './validators.js'

/**
 * Represents a parser or serializer refusal carrying a machine-readable
 * {@link NDJSONErrorCode} and optional structured context.
 *
 * @remarks
 * - **Codes.** `'SYNTAX'` marks a non-string chunk or malformed JSON line; `'RECORD'` marks
 *   a valid JSON value that is not a plain object (or an unserializable record in
 *   `renderNDJSON`); `'LIMIT'` marks a line exceeding the configured `limit`; `'OPTION'`
 *   marks invalid parser constructor options.
 * - **Fixed message.** Messages state the contract invariant without quoting stream text.
 *
 * @example
 * ```ts
 * import { createNDJSONParser, isNDJSONError } from '@orkestrel/ndjson'
 *
 * const parser = createNDJSONParser()
 * try {
 * 	parser.parse('{"a":\n')
 * } catch (error) {
 * 	if (isNDJSONError(error)) error.code // 'SYNTAX'
 * }
 * ```
 */
export class NDJSONError extends Error {
	readonly code: NDJSONErrorCode
	declare readonly context?: Readonly<Record<string, unknown>>

	/**
	 * Creates an NDJSON error carrying a machine-readable code and optional metadata.
	 *
	 * @param message - Fixed human-readable description carried as `Error.message`
	 * @param options - Error options holding required `code` and optional `context` and `cause`
	 */
	constructor(message: string, options: NDJSONErrorOptions) {
		super(message, options.cause === undefined ? undefined : { cause: options.cause })
		INTRINSICS.define(this, NDJSON_ERROR_BRAND, { value: this })
		this.name = 'NDJSONError'
		this.code = options.code
		if (options.context !== undefined) this.context = options.context
	}
}

/**
 * Narrows an unknown caught value to an {@link NDJSONError}.
 *
 * @remarks
 * Recognizes the own identity brand, a declared {@link NDJSONErrorCode}, and valid
 * optional `context` across package copies and module formats. Refuses unbranded
 * look-alikes, transparent proxies, and objects with an unknown code or invalid context.
 * Never throws.
 *
 * @param value - The value to test (typically a `catch` binding)
 * @returns True if `value` is an `NDJSONError`; false otherwise
 *
 * @example
 * ```ts
 * import { createNDJSONParser, isNDJSONError } from '@orkestrel/ndjson'
 *
 * const parser = createNDJSONParser()
 * try {
 * 	parser.parse('[1,2]\n')
 * } catch (error) {
 * 	if (isNDJSONError(error)) error.code // 'RECORD'
 * }
 * ```
 */
export function isNDJSONError(value: unknown): value is NDJSONError {
	return holds(() => {
		if (!isInstance(value, Error) || INTRINSICS.prototype(value) === Error.prototype) return false
		if (INTRINSICS.describe(value, NDJSON_ERROR_BRAND)?.value !== value) return false
		const code: unknown = INTRINSICS.reflect.read(value, 'code')
		if (!isNDJSONErrorCode(code)) return false
		const context: unknown = INTRINSICS.reflect.read(value, 'context')
		return context === undefined || isObject(context) || isFunction(context)
	})
}
