import { attempt, isArray, isRecord, isSafeInteger, isString, parseJSON } from '@orkestrel/contract'
import { NDJSONError } from './errors.js'

/**
 * Splits complete NDJSON text on `\n`, trims whitespace on each line, and drops blank
 * lines.
 *
 * @remarks
 * Returns an empty array when `text` is not a string, without validating or parsing line
 * contents.
 *
 * @param text - Complete text to split into trimmed non-blank lines
 * @returns Trimmed non-blank lines in stream order, or `[]` when `text` is not a string
 *
 * @example Extract trimmed non-blank lines
 * ```ts
 * import { extractNDJSONLines } from '@orkestrel/ndjson'
 *
 * extractNDJSONLines('  {"a":1}\n\n{"b":2}\r\n') // ['{"a":1}', '{"b":2}']
 * extractNDJSONLines('   \n  ') // []
 * ```
 */
export function extractNDJSONLines(text: string): readonly string[] {
	if (!isString(text)) return []
	return text
		.split('\n')
		.map((raw) => raw.trim())
		.filter((line) => line.length > 0)
}

/**
 * Checks whether a complete string holds at least two valid NDJSON (newline-delimited JSON)
 * record lines and zero non-blank invalid lines.
 *
 * @remarks
 * Splits on `\n`, trims each line, and requires every non-blank line to decode to a plain
 * JSON object and at least two record lines so single-line JSON stays outside the match.
 *
 * @param text - Complete text to test
 * @returns True if `text` parses as two or more valid NDJSON record lines; false otherwise
 *
 * @example Match multi-line NDJSON text
 * ```ts
 * import { matchesNDJSON } from '@orkestrel/ndjson'
 *
 * matchesNDJSON('{"a":1}\n{"b":2}\n') // true
 * matchesNDJSON('{"a":1}') // false — single record requires at least two lines
 * matchesNDJSON('[1]\n[2]') // false — lines are arrays, not records
 * ```
 */
export function matchesNDJSON(text: string): boolean {
	const lines = extractNDJSONLines(text)
	return lines.length >= 2 && lines.every((line) => isRecord(parseJSON(line)))
}

/**
 * Serializes an array of plain records to `\n`-delimited NDJSON text.
 *
 * @remarks
 * Emits one `JSON.stringify` line terminated by `\n` per record, returning `''` when
 * `records` is empty. Refuses non-array inputs, sparse entries, non-record values, cycles,
 * `bigint` members, throwing accessors, and `toJSON` values that do not serialize to a
 * JSON object by throwing an {@link NDJSONError} with code `'RECORD'`.
 *
 * @param records - Ordered plain records to serialize as NDJSON
 * @returns Serialized NDJSON text ending in `\n`, or `''` when empty
 * @throws {NDJSONError} Thrown with code `'RECORD'` when `records` is not a dense array of
 *   serializable plain objects.
 *
 * @example Serialize records to NDJSON
 * ```ts
 * import { renderNDJSON } from '@orkestrel/ndjson'
 *
 * renderNDJSON([{ a: 1 }, { b: 2 }]) // '{"a":1}\n{"b":2}\n'
 * renderNDJSON([]) // ''
 * ```
 */
export function renderNDJSON(records: ReadonlyArray<Readonly<Record<string, unknown>>>): string {
	const lengthOutcome = attempt(() => (isArray(records) ? records.length : undefined))
	if (
		!lengthOutcome.success ||
		!isSafeInteger(lengthOutcome.value) ||
		lengthOutcome.value < 0 ||
		lengthOutcome.value >= 2 ** 32
	) {
		throw new NDJSONError('NDJSON records must be an array of plain objects', {
			code: 'RECORD',
			...(lengthOutcome.success ? {} : { cause: lengthOutcome.error }),
		})
	}
	const lines = Array.from({ length: lengthOutcome.value }, (_, index) => {
		const outcome = attempt(() => {
			if (!Object.hasOwn(records, index)) return undefined
			const record = records[index]
			if (!isRecord(record)) return undefined
			const json = JSON.stringify(record)
			return isString(json) && json.startsWith('{') ? json : undefined
		})
		if (!outcome.success || outcome.value === undefined) {
			throw new NDJSONError('NDJSON record must serialize to a JSON object', {
				code: 'RECORD',
				context: { line: index + 1 },
				...(outcome.success ? {} : { cause: outcome.error }),
			})
		}
		return outcome.value
	})
	return lines.length === 0 ? '' : `${lines.join('\n')}\n`
}
