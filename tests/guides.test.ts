// The consumer-side guides-parity drop-in: runs `@orkestrel/guide`'s checks against
// this repo's own `guides/README.md` manifest. The constants that follow are this
// package's own, as is the executed section that closes the file.

import type { NDJSONParserInterface } from '@src/core'
import { GuideCommand } from '@orkestrel/guide/server'
import { readInventory } from '@orkestrel/test/server'
import { createVitest } from 'vitest/node'

/** Every fence language this package's guides are allowed to use. */
const FENCE_LANGUAGES = Object.freeze(['ts'])
/** The fence language whose blocks count as worked examples. */
const EXAMPLE_LANGUAGE = 'ts'
/** The one guide this package sources, whose tagline the README pitch equals. */
const GUIDE_SPEC = 'guides/ndjson.md'
/** The package identity the guide manifest and package manifest must share. */
const PACKAGE_MODULE = '@orkestrel/ndjson'
/** Each import specifier this package's own guides may resolve against. */
const MODULES = Object.freeze({ [PACKAGE_MODULE]: 'src/core', '@src/core': 'src/core' })
/**
 * Declarations deliberately kept out of the barrel, as `computeSymbolKey` strings.
 *
 * A class that one-class-per-file evicted from its single consumer cannot become a
 * local, so it stays exported without being public. Naming it here is what makes that
 * intentional rather than forgotten — and the assertion that follows it fails when a name
 * here stops being stranded, so the list cannot rot.
 */
const INTERNAL: readonly string[] = Object.freeze([])

/**
 * The Types fence of `guides/ndjson.md`, transcribed so its case can call it. The fence spells
 * the return type `readonly Record<string, unknown>[]`, which `typescript(array-type)` forbids in
 * source for a non-simple element type; `ReadonlyArray<Record<string, unknown>>` is the same type,
 * and the presence guard beside the case still binds the fence's own spelling.
 */
function feed(
	parser: NDJSONParserInterface,
	chunk: string,
): ReadonlyArray<Record<string, unknown>> {
	return parser.parse(chunk)
}

await new GuideCommand({
	root: new URL('../', import.meta.url),
	patterns: ['src/**/*.ts', 'tests/**/*.ts', 'guides/*.md', '*.md', 'package.json'],
	modules: MODULES,
	languages: FENCE_LANGUAGES,
	language: EXAMPLE_LANGUAGE,
	reader: readInventory,
	runner: createVitest,
}).execute(async ({ files, report, rows }) => {
	const { isRecord, parseJSON } = await import('@orkestrel/contract')
	const { computeSymbolKey, findMissingSymbols } = await import('@orkestrel/guide')
	const { captureError, requireValue } = await import('@orkestrel/test')
	const {
		NDJSONParser,
		createNDJSONParser,
		extractNDJSONLines,
		isNDJSONError,
		isNDJSONErrorCode,
		matchesNDJSON,
		parseNDJSON,
		renderNDJSON,
	} = await import('@src/core')
	const { describe, expect, it } = await import('vitest')

	it('lists at least one guide in the manifest', () => {
		expect(report.input).toEqual([])
		expect(rows.length).toBeGreaterThan(0)
		expect(rows.map((row) => row.entry.spec)).toContain(GUIDE_SPEC)
	})

	// The example half of the equality case is silent over an empty population: with no
	// title on both sides `findDrift` compares no pair and the case passes on the summaries
	// alone. This pins the population this repository's own guide contributes, so removing
	// every `@example` title reddens the suite instead of quietly retiring half the gate.
	// The failure names both title sets, because a pin reporting only its own emptiness
	// leaves the reader to work out which side dropped the title.
	it('pairs at least one example title across the guide and the source', () => {
		expect(report.examples.titles.filter((finding) => finding.spec === GUIDE_SPEC)).toEqual([])
	})

	// The README's pitch and the guide's tagline are one text, each read as the blockquote
	// under its file's H1. `README.md` is outside the concept index, so the reader is
	// applied to it directly rather than through a manifest row. Each side is guarded
	// against `undefined` first, so a file that lost its blockquote reports that rather
	// than reporting two absences as agreement.
	it('opens the README with the guide tagline', () => {
		const manifest = parseJSON(requireValue(files['package.json'], 'Missing file: package.json'))
		expect(isRecord(manifest) ? manifest.name : undefined).toBe(PACKAGE_MODULE)
		expect(report.pitch).toEqual([])
	})

	describe.for(rows.map((row) => ({ ...row, concept: row.entry.concept })))(
		'guide $concept',
		({ entry, guide, source }) => {
			it('uses only listed fence languages', () => {
				expect(report.fences.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('extracts a non-empty documented surface', () => {
				expect(guide.surface().length).toBeGreaterThan(0)
			})
			it('re-exports every direct declaration that is not named internal', () => {
				const stranded = findMissingSymbols(source.exports(), source.surface())
				expect(stranded.filter((key) => !INTERNAL.includes(key))).toEqual([])
			})
			it('names no symbol internal that the barrel already exports', () => {
				const stranded = findMissingSymbols(source.exports(), source.surface())
				expect(INTERNAL.filter((key) => !stranded.includes(key))).toEqual([])
			})
			it('re-exports only direct declarations', () => {
				expect(findMissingSymbols(source.surface(), source.exports())).toEqual([])
			})
			it('documents every barrel export', () => {
				expect(findMissingSymbols(source.surface(), guide.surface())).toEqual([])
			})
			it('documents only barrel exports', () => {
				expect(findMissingSymbols(guide.surface(), source.surface())).toEqual([])
			})

			it('exposes no hidden module-scope declarations', () => {
				expect(source.hidden().map(computeSymbolKey)).toEqual([])
			})

			it('carries every required populated section', () => {
				expect(report.sections.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('keeps behavioral interfaces and implementing classes in parity', () => {
				expect(report.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('documents every behavioral declaration', () => {
				expect(report.declarations.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			// The equality gate: a `Summary` cell against its export's description paragraph, a
			// titled fence against the `@example` of that title. `findDrift` owns the comparison
			// and names both sides; converge the two sides through the native entry, never by
			// weakening this assertion. `findDrift` pairs an example only where a title is
			// present on both sides, so an untitled `@example` block is outside this case. Each
			// collected line is the spec, the key, and each side's text or `absent` — the same
			// worklist the native entry prints, so a failure here is read the way that command's
			// output is. Select source authority with `--to guide`, or guide authority with
			// `--to source`.
			it('keeps every compared summary and example equal to its source', () => {
				expect(report.drift.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('keeps the executable example population non-empty', () => {
				expect(report.examples.fences.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('documents an example for every Surface function', () => {
				expect(report.examples.functions.filter((finding) => finding.spec === entry.spec)).toEqual(
					[],
				)
			})

			it('documents an example for every method', () => {
				expect(report.examples.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('imports only real exports in every ```ts fence', () => {
				expect(report.imports.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('resolves every relative link', () => {
				expect(report.links.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})
			it('links only to test files that exist', () => {
				expect(report.tests.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})
		},
	)

	// The EXECUTED half of this file. Every check up to here reads a name — from the guide text
	// or from the barrel — and a name that resolves proves nothing about the sentence beside it,
	// so a fence whose comment claims a value the code contradicts passes all of them. The cases
	// here run each flagship fence and assert the values its comments claim, each paired with a
	// presence guard binding that fence's whole body, so a line one fence shares with another
	// cannot stand in for it. Change a fence, change the transcription beside it.
	describe('flagship fences', () => {
		const guideText = requireValue(files['guides/ndjson.md'], 'Missing file: guides/ndjson.md')
		const readmeText = requireValue(files['README.md'], 'Missing file: README.md')

		it('returns the Surface fence values and clears back to a fresh stream', () => {
			const parser = createNDJSONParser()

			expect(parser.parse('{"a":1}\n{"b"')).toEqual([{ a: 1 }])
			expect(parser.parse(':2}\n')).toEqual([{ b: 2 }])
			parser.clear()

			expect(parser.parse('{"z":9}\n')).toEqual([{ z: 9 }])
		})

		it('carries the Surface fence lines the transcription copies', () => {
			expect(guideText).toContain(
				'const parser = createNDJSONParser()\nparser.parse(\'{"a":1}\\n{"b"\') // [{ a: 1 }] - the second line is still partial\nparser.parse(\':2}\\n\') // [{ b: 2 }] - the split line reassembled\nparser.clear() // drop any buffered partial - ready for a fresh stream',
			)
		})

		it('returns the Types fence value through the documented signature', () => {
			expect(feed(createNDJSONParser(), '{"a":1}\n')).toEqual([{ a: 1 }])
		})

		it('carries the Types fence lines the transcription copies', () => {
			expect(guideText).toContain(
				'function feed(parser: NDJSONParserInterface, chunk: string): readonly Record<string, unknown>[] {\n\treturn parser.parse(chunk)\n}',
			)
		})

		it('returns the Factories fence values, holding the unterminated line for its newline', () => {
			const parser = createNDJSONParser()

			expect(parser.parse('{"a":1}\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }])
			expect(parser.parse('{"c":3}')).toEqual([])
			expect(parser.parse('\n')).toEqual([{ c: 3 }])
		})

		it('carries the Factories fence lines the transcription copies', () => {
			expect(guideText).toContain(
				'const parser = createNDJSONParser()\nparser.parse(\'{"a":1}\\n{"b":2}\\n\') // [{ a: 1 }, { b: 2 }]\nparser.parse(\'{"c":3}\') // [] — buffered until its trailing newline arrives\nparser.parse(\'\\n\') // [{ c: 3 }]',
			)
		})

		it('returns the Methods fence values from a directly constructed parser', () => {
			const parser = new NDJSONParser()

			expect(parser.parse('{"a":1}\n{"b"')).toEqual([{ a: 1 }])
			expect(parser.parse(':2}\n')).toEqual([{ b: 2 }])
			parser.clear()

			expect(parser.parse('{"c":3}\n')).toEqual([{ c: 3 }])
		})

		it('carries the Methods fence lines the transcription copies', () => {
			expect(guideText).toContain(
				'const parser = new NDJSONParser()\nparser.parse(\'{"a":1}\\n{"b"\') // [{ a: 1 }] - the second line is still partial\nparser.parse(\':2}\\n\') // [{ b: 2 }] - the split line reassembled\nparser.clear() // drop any buffered partial - ready for a fresh stream\nparser.parse(\'{"c":3}\\n\') // [{ c: 3 }]',
			)
		})

		it('returns the Errors fence code for a truncated line', () => {
			const parser = createNDJSONParser()

			const error = captureError(() => parser.parse('{"a":\n'))
			expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
		})

		it('carries the Errors fence lines the transcription copies', () => {
			expect(guideText).toContain(
				"import { createNDJSONParser, isNDJSONError } from '@orkestrel/ndjson'\n\nconst parser = createNDJSONParser()\ntry {\n\tparser.parse('{\"a\":\\n')\n} catch (error) {\n\tif (isNDJSONError(error)) error.code // 'SYNTAX'\n}",
			)
		})

		it('returns the refusal fence values, dropping the partial line the refusal carried', () => {
			const parser = createNDJSONParser()

			expect(parser.parse('{"a":1}\n\n')).toEqual([{ a: 1 }])
			const error = captureError(() => parser.parse('[1,2]\n{"b"'))
			expect(isNDJSONError(error) && error.code).toBe('RECORD')
			expect(parser.parse('\n')).toEqual([])
			expect(parser.parse('{"b":2}\n')).toEqual([{ b: 2 }])
		})

		it('returns the lenient fence value, skipping what the default refuses', () => {
			const parser = createNDJSONParser({ strict: false })

			expect(parser.parse('not json\n\n{"a":1}\n[1,2]\n')).toEqual([{ a: 1 }])
		})

		it('carries the lenient fence lines the transcription copies', () => {
			expect(guideText).toContain(
				'const parser = createNDJSONParser({ strict: false })\nparser.parse(\'not json\\n\\n{"a":1}\\n[1,2]\\n\') // [{ a: 1 }] - malformed, blank, and non-record lines skipped',
			)
		})

		it('carries the refusal fence lines the transcription copies', () => {
			expect(guideText).toContain(
				"import { createNDJSONParser, isNDJSONError } from '@orkestrel/ndjson'\n\nconst parser = createNDJSONParser()\nparser.parse('{\"a\":1}\\n\\n') // [{ a: 1 }] - a blank line is skipped\ntry {\n\tparser.parse('[1,2]\\n{\"b\"')\n} catch (error) {\n\tif (isNDJSONError(error)) error.code // 'RECORD'\n}\nparser.parse('\\n') // [] - the refusal dropped the partial line\nparser.parse('{\"b\":2}\\n') // [{ b: 2 }]",
			)
		})

		it('returns the README usage fence values, default and lenient', () => {
			const parser = createNDJSONParser()

			expect(parser.parse('{"a":1}\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }])
			expect(parser.parse('{"c":3}')).toEqual([])
			expect(parser.parse('\n')).toEqual([{ c: 3 }])
			expect(parser.parse('\n\n{"d":4}\n')).toEqual([{ d: 4 }])
			const error = captureError(() => parser.parse('not json\n'))
			expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
			parser.clear()

			const lenient = createNDJSONParser({ strict: false })
			expect(lenient.parse('not json\n\n{"e":5}\n')).toEqual([{ e: 5 }])
		})

		it('carries the README usage fence lines the transcription copies', () => {
			expect(readmeText).toContain(
				"import { createNDJSONParser, isNDJSONError } from '@orkestrel/ndjson'\n\nconst parser = createNDJSONParser()\nparser.parse('{\"a\":1}\\n{\"b\":2}\\n') // [{ a: 1 }, { b: 2 }]\nparser.parse('{\"c\":3}') // [] - buffered until its trailing newline arrives\nparser.parse('\\n') // [{ c: 3 }]\n\nparser.parse('\\n\\n{\"d\":4}\\n') // [{ d: 4 }] - blank lines skipped\ntry {\n\tparser.parse('not json\\n')\n} catch (error) {\n\tif (isNDJSONError(error)) error.code // 'SYNTAX'\n}\n\nparser.clear() // drop buffered partial line - reuse for a fresh stream\n\nconst lenient = createNDJSONParser({ strict: false })\nlenient.parse('not json\\n\\n{\"e\":5}\\n') // [{ e: 5 }] - malformed and blank lines skipped",
			)
		})

		it('returns the Validators fence results and matches the guide snippet', () => {
			expect(isNDJSONErrorCode('LIMIT')).toBe(true)
			expect(isNDJSONErrorCode('UNKNOWN')).toBe(false)
			expect(guideText).toContain(
				"isNDJSONErrorCode('LIMIT') // true\nisNDJSONErrorCode('UNKNOWN') // false",
			)
		})

		it('returns the Parsers fence values and matches the guide snippet', () => {
			expect(parseNDJSON('{"a":1}\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }])
			expect(parseNDJSON('{"a":1}')).toEqual([{ a: 1 }])
			expect(parseNDJSON('not json')).toBeUndefined()
			expect(guideText).toContain(
				'parseNDJSON(\'{"a":1}\\n{"b":2}\\n\') // [{ a: 1 }, { b: 2 }]\nparseNDJSON(\'{"a":1}\') // [{ a: 1 }]\nparseNDJSON(\'not json\') // undefined',
			)
		})

		it('returns the Helpers fences values and matches the guide snippets', () => {
			expect(extractNDJSONLines('  {"a":1}\n\n{"b":2}\r\n')).toEqual(['{"a":1}', '{"b":2}'])
			expect(extractNDJSONLines('   \n  ')).toEqual([])
			expect(matchesNDJSON('{"a":1}\n{"b":2}\n')).toBe(true)
			expect(matchesNDJSON('{"a":1}')).toBe(false)
			expect(matchesNDJSON('[1]\n[2]')).toBe(false)
			expect(renderNDJSON([{ a: 1 }, { b: 2 }])).toBe('{"a":1}\n{"b":2}\n')
			expect(renderNDJSON([])).toBe('')
			expect(guideText).toContain(
				'extractNDJSONLines(\'  {"a":1}\\n\\n{"b":2}\\r\\n\') // [\'{"a":1}\', \'{"b":2}\']\nextractNDJSONLines(\'   \\n  \') // []',
			)
			expect(guideText).toContain(
				'matchesNDJSON(\'{"a":1}\\n{"b":2}\\n\') // true\nmatchesNDJSON(\'{"a":1}\') // false — single record requires at least two lines\nmatchesNDJSON(\'[1]\\n[2]\') // false — lines are arrays, not records',
			)
			expect(guideText).toContain(
				'renderNDJSON([{ a: 1 }, { b: 2 }]) // \'{"a":1}\\n{"b":2}\\n\'\nrenderNDJSON([]) // \'\'',
			)
		})

		it('returns the Methods bounded lenient fence values and matches the guide snippet', () => {
			const buffered = new NDJSONParser({ strict: false, limit: 32 })

			expect(buffered.parse('bad\n{"tail":1}')).toEqual([])
			expect(buffered.skipped).toBe(1)
			expect(buffered.flush()).toEqual([{ tail: 1 }])
			expect(guideText).toContain(
				'const buffered = new NDJSONParser({ strict: false, limit: 32 })\nbuffered.parse(\'bad\\n{"tail":1}\') // []\nbuffered.skipped // 1\nbuffered.flush() // [{ tail: 1 }]',
			)
		})
	})
})
