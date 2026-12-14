/**
 * Represents the stateful NDJSON (newline-delimited JSON) stream-parser contract a
 * consumer holds — a `parse` that turns each string chunk into the complete records
 * decoded so far, a `flush` that completes any held partial line at stream end, a
 * `clear` that resets the parser for a fresh stream, and `skipped` tracking lenient
 * drops.
 *
 * @example
 * ```ts
 * import type { NDJSONParserInterface } from '@orkestrel/ndjson'
 *
 * function consume(parser: NDJSONParserInterface, chunk: string): ReadonlyArray<Record<string, unknown>> {
 * 	return parser.parse(chunk)
 * }
 * ```
 */
export interface NDJSONParserInterface {
	/** Counts invalid lines skipped in lenient mode since construction or `clear()`. */
	readonly skipped: number

	/**
	 * Appends `chunk` to the buffer and returns every complete `\n`-terminated line
	 * parsed to a record, refusing a malformed, non-record, or over-limit line unless
	 * configured behavior permits otherwise; any refusal returns no records, drops unread
	 * remainder text in `chunk` while advancing the line counter for dropped `\n`
	 * separators, resets held partial fragments (entering discard state when an unterminated
	 * line exceeds `limit`), and preserves `skipped` and the line counter.
	 *
	 * @param chunk - Stream text scanned incrementally by line feed
	 * @returns Every complete line parsed to a record, in arrival order
	 * @throws {NDJSONError} Thrown when `chunk` is not a string (`'SYNTAX'`), when a line
	 *   exceeds `limit` UTF-16 code units (`'LIMIT'`), or in strict mode when a complete
	 *   line is not valid JSON (`'SYNTAX'`) or not a plain record (`'RECORD'`).
	 */
	parse(chunk: string): ReadonlyArray<Record<string, unknown>>

	/**
	 * Parses any remaining buffered partial line as a complete record, resets held buffer
	 * and discard state, and preserves `skipped` for caller inspection.
	 *
	 * @returns At most one parsed record from the final unterminated line, or an empty
	 *   array when empty, blank, discarding, or skipped in lenient mode
	 * @throws {NDJSONError} Thrown in strict mode when the buffered partial line is not
	 *   valid JSON (`'SYNTAX'`) or not a plain record (`'RECORD'`).
	 */
	flush(): ReadonlyArray<Record<string, unknown>>

	/**
	 * Resets held partial fragments, discard state, line counter, and `skipped`, leaving
	 * the handle ready for a fresh stream.
	 */
	clear(): void
}

/**
 * Configures the parser `createNDJSONParser` builds and the `NDJSONParser` constructor
 * accepts — `strict` selects refusal versus skipping of invalid lines, and `limit` caps
 * buffered partial line length in UTF-16 code units.
 *
 * @remarks
 * - `strict`: If `true`, `parse` and `flush` throw `NDJSONError` on malformed JSON
 *   (`'SYNTAX'`) or non-record JSON (`'RECORD'`); if `false`, invalid lines are skipped
 *   and counted in `skipped`. Default: `true`.
 * - `limit`: Positive safe integer capping the UTF-16 code units a single line can hold
 *   before its terminating line feed arrives; when absent, partial line length is
 *   unbounded. Thrown with code `'OPTION'` when the value is not a positive safe integer.
 *
 * @example
 * ```ts
 * import type { NDJSONParserOptions } from '@orkestrel/ndjson'
 *
 * const options: NDJSONParserOptions = { strict: false, limit: 65_536 }
 * ```
 */
export interface NDJSONParserOptions {
	readonly strict?: boolean
	readonly limit?: number
}

/**
 * Names the machine-readable code an `NDJSONError` carries — `'SYNTAX'` for non-string
 * chunks or malformed JSON, `'RECORD'` for non-record values, `'LIMIT'` for a line
 * exceeding the configured `limit`, and `'OPTION'` for invalid parser options.
 *
 * @example
 * ```ts
 * import type { NDJSONErrorCode } from '@orkestrel/ndjson'
 *
 * const code: NDJSONErrorCode = 'LIMIT'
 * ```
 */
export type NDJSONErrorCode = 'SYNTAX' | 'RECORD' | 'LIMIT' | 'OPTION'

/**
 * Carries structured metadata passed when constructing an {@link NDJSONError}.
 *
 * @remarks
 * - `code`: Required machine-readable failure category.
 * - `context`: Optional structured metadata (`{ line }`, `{ limit, line }`, or
 *   `{ key?, reason, known? }` for `'OPTION'`).
 * - `cause`: Optional underlying caught failure attached natively as `Error.cause`.
 *
 * @example
 * ```ts
 * import type { NDJSONErrorOptions } from '@orkestrel/ndjson'
 *
 * const options: NDJSONErrorOptions = { code: 'SYNTAX', context: { line: 1 } }
 * ```
 */
export interface NDJSONErrorOptions {
	readonly code: NDJSONErrorCode
	readonly context?: Readonly<Record<string, unknown>>
	readonly cause?: unknown
}
