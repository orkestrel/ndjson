import type { NDJSONParserInterface, NDJSONParserOptions } from './types.js'
import {
	andOf,
	boundsOf,
	defaultOption,
	isBoolean,
	isRecord,
	isSafeInteger,
	isString,
	optionalOption,
	optionFaultToError,
	parseJSON,
	pickDefined,
	resolveOptions,
} from '@orkestrel/contract'
import { NDJSONError } from './errors.js'

/**
 * Decodes an NDJSON (newline-delimited JSON) stream statefully, implementing
 * {@link NDJSONParserInterface} with linear `indexOf('\n')` chunk scanning — each
 * `parse` call returns complete records decoded so far and reassembles split partial
 * lines after their closing `\n` arrives.
 *
 * @remarks
 * - **Linear buffering.** Incomplete line fragments accumulate in private storage without
 *   re-scanning earlier text across chunks and join once at line feed.
 * - **Bounded lines.** When `limit` is provided, each single line's buffered UTF-16 code
 *   units stay within `limit`; exceeding it throws `'LIMIT'` in both strict and lenient
 *   modes. Only an unterminated line exceeding `limit` enters discard state, dropping
 *   remainder text through the next `\n`, `flush()`, or `clear()`.
 * - **Refusal state and stream end.** Every `parse` refusal returns no records from that
 *   call, drops any unread remainder of the chunk while keeping the line counter accurate,
 *   resets partial fragments and discard state (except unterminated `'LIMIT'`, which
 *   enters discard state), and preserves `skipped` and line numbers. `flush()` parses any
 *   trailing unterminated line, resets buffer and discard state, and preserves `skipped`;
 *   `clear()` resets buffer, discard state, line counter, and `skipped`.
 *
 * @example
 * ```ts
 * import { NDJSONParser } from '@orkestrel/ndjson'
 *
 * const parser = new NDJSONParser()
 * parser.parse('{"a":1}\n{"b"') // [{ a: 1 }]
 * parser.parse(':2}\n{"tail":3}') // [{ b: 2 }]
 * parser.flush() // [{ tail: 3 }]
 * ```
 */
export class NDJSONParser implements NDJSONParserInterface {
	readonly #strict: boolean
	readonly #limit: number | undefined
	#fragments: string[] = []
	#length = 0
	#line = 1
	#skipped = 0
	#discarding = false

	/**
	 * Creates a parser with empty buffer state and validated options.
	 *
	 * @param options - Parser options configuring `strict` mode and optional line `limit`
	 * @throws {NDJSONError} Thrown with code `'OPTION'` when `options`, `strict`, or `limit`
	 *   fails validation.
	 */
	constructor(options?: NDJSONParserOptions) {
		const resolved = resolveOptions(
			options,
			{
				strict: defaultOption(isBoolean, true),
				limit: optionalOption(andOf(isSafeInteger, boundsOf(1))),
			},
			{
				door: 'NDJSONParser',
				refuse: (fault) =>
					new NDJSONError(optionFaultToError(fault, 'NDJSONParser').message, {
						code: 'OPTION',
						context: pickDefined({ key: fault.key, reason: fault.reason, known: fault.known }),
						...(fault.cause === undefined ? {} : { cause: fault.cause }),
					}),
			},
		)
		this.#strict = resolved.strict
		this.#limit = resolved.limit
	}

	/** Counts invalid lines skipped in lenient mode since construction or `clear()`. */
	get skipped(): number {
		return this.#skipped
	}

	parse(chunk: string): ReadonlyArray<Record<string, unknown>> {
		if (!isString(chunk)) {
			this.#reset()
			throw new NDJSONError(
				'NDJSON chunk is not a string; decode bytes to text before parse, for example with a streaming TextDecoder',
				{ code: 'SYNTAX', context: { line: this.#line } },
			)
		}
		if (chunk.length === 0) return []
		const records: Array<Record<string, unknown>> = []
		for (
			let cursor = 0, newline = chunk.indexOf('\n');
			cursor <= chunk.length;
			cursor = newline === -1 ? chunk.length + 1 : newline + 1,
				newline = newline === -1 ? -1 : chunk.indexOf('\n', cursor)
		) {
			if (newline === -1) {
				const tail = chunk.slice(cursor)
				if (tail.length === 0 || this.#discarding) continue
				if (this.#limit !== undefined && this.#length + tail.length > this.#limit) {
					const line = this.#line
					this.#reset()
					this.#discarding = true
					throw new NDJSONError('NDJSON line exceeds configured length limit', {
						code: 'LIMIT',
						context: { limit: this.#limit, line },
					})
				}
				this.#fragments.push(tail)
				this.#length += tail.length
				continue
			}
			if (this.#discarding) {
				this.#reset()
				this.#line += 1
				continue
			}
			const segment = chunk.slice(cursor, newline)
			if (this.#limit !== undefined && this.#length + segment.length > this.#limit) {
				const line = this.#line
				this.#reset()
				this.#line += 1
				this.#advanceDroppedLines(chunk, newline + 1)
				throw new NDJSONError('NDJSON line exceeds configured length limit', {
					code: 'LIMIT',
					context: { limit: this.#limit, line },
				})
			}
			const raw = this.#fragments.length === 0 ? segment : `${this.#fragments.join('')}${segment}`
			this.#reset()
			const line = this.#line
			this.#line += 1
			const record = this.#decodeLine(raw, line, chunk, newline + 1)
			if (record !== undefined) records.push(record)
		}
		return records
	}

	flush(): ReadonlyArray<Record<string, unknown>> {
		if (this.#discarding) {
			this.#reset()
			this.#line += 1
			return []
		}
		if (this.#fragments.length === 0) return []
		const raw = this.#fragments.join('')
		this.#reset()
		const line = this.#line
		this.#line += 1
		const record = this.#decodeLine(raw, line, '', 0)
		return record === undefined ? [] : [record]
	}

	clear(): void {
		this.#reset()
		this.#line = 1
		this.#skipped = 0
	}

	#reset(): void {
		this.#fragments = []
		this.#length = 0
		this.#discarding = false
	}

	#advanceDroppedLines(chunk: string, from: number): void {
		if (from >= chunk.length) return
		this.#line += chunk.slice(from).split('\n').length - 1
	}

	#decodeLine(
		text: string,
		line: number,
		chunk: string,
		droppedFrom: number,
	): Record<string, unknown> | undefined {
		const trimmed = text.trim()
		if (trimmed.length === 0) return undefined
		const value = parseJSON(trimmed)
		if (isRecord(value)) return value
		if (!this.#strict) {
			this.#skipped += 1
			return undefined
		}
		this.#advanceDroppedLines(chunk, droppedFrom)
		if (value === undefined) {
			throw new NDJSONError('NDJSON line is not valid JSON; each line must hold one JSON object', {
				code: 'SYNTAX',
				context: { line },
			})
		}
		throw new NDJSONError(
			'NDJSON line is valid JSON but not an object; each line must hold one JSON object',
			{ code: 'RECORD', context: { line } },
		)
	}
}
