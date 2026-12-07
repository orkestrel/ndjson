import { parseNDJSON } from './parsers.js'

/**
 * Checks whether a complete string holds at least two valid NDJSON (newline-delimited JSON)
 * record lines.
 *
 * @remarks
 * Calls {@link parseNDJSON} and requires at least two decoded records so single-line JSON
 * objects remain outside the NDJSON match and route as single JSON instead.
 *
 * @param text - Complete text to test
 * @returns True if `text` parses as two or more NDJSON records; false otherwise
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
	const records = parseNDJSON(text)
	return records !== undefined && records.length >= 2
}
