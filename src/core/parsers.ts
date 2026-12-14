import { isRecord, parseJSON } from '@orkestrel/contract'
import { extractNDJSONLines } from './helpers.js'

/**
 * Parses a complete NDJSON (newline-delimited JSON) string into an array of plain records,
 * returning `undefined` when the input is empty or any non-blank line is not a JSON object.
 *
 * @remarks
 * Splits on `\n` and trims each line with `String.prototype.trim`, skipping blank or
 * whitespace-only lines. Every non-blank line must decode through `parseJSON` to a plain
 * record passing {@link isRecord}; returns `undefined` instead of throwing when the input
 * is not a string, holds no records, or contains any malformed or non-record line.
 *
 * @param text - Complete NDJSON text to decode
 * @returns An array of parsed plain records, or `undefined` when invalid or empty
 *
 * @example Parse whole NDJSON text
 * ```ts
 * import { parseNDJSON } from '@orkestrel/ndjson'
 *
 * parseNDJSON('{"a":1}\n{"b":2}\n') // [{ a: 1 }, { b: 2 }]
 * parseNDJSON('{"a":1}') // [{ a: 1 }]
 * parseNDJSON('not json') // undefined
 * ```
 */
export function parseNDJSON(text: string): ReadonlyArray<Record<string, unknown>> | undefined {
	const lines = extractNDJSONLines(text)
	if (lines.length === 0) return undefined
	const values = lines.map((line) => parseJSON(line))
	return values.every(isRecord) ? values : undefined
}
