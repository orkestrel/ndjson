import { NDJSONParser, isNDJSONError } from '@src/core'
import { attempt, seededRandom } from '@orkestrel/contract'
import { buildChunkSequences, captureError, feedChunks, partitionChunks } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	BACKSLASH,
	CR,
	FF,
	LF,
	tabulation,
	VT,
	drainStream,
	drainByByte,
	CLEAN_CORPUS,
	CLEAN_RECORDS,
	MALFORMED_LINES,
	MIXED_CORPUS,
	MIXED_RECORDS,
	NON_RECORD_LINES,
	NON_STRING_CHUNKS,
	STRICT_OPTIONS,
	TRIMMED_SPACES,
} from '../../setup.js'

// The NDJSON stream parser — the load-bearing behavior is partial-line buffering:
// split the buffer on `\n`, emit every COMPLETE (`\n`-terminated) line parsed to a
// record, and retain the trailing partial line for the next call. Records only: the
// default parser refuses a malformed or non-record line, and the blocks that build a
// `strict: false` parser pin the opt-out that skips it. A never-terminated line stays
// buffered forever, unless a refusal in the same call clears the buffer. Driven
// entirely with plain strings — no network, no provider, no fakes.

describe('NDJSONParser — complete lines', () => {
	it('parses a single complete line to one record', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}\n')).toEqual([{ a: 1 }])
	})

	it('parses multiple complete lines in one chunk, in order', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}\n{"b":2}\n{"c":3}\n')).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }])
	})

	it('preserves nested structure and value types in a parsed record', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"n":1,"s":"x","b":true,"z":null,"o":{"k":[1,2]}}\n')).toEqual([
			{ n: 1, s: 'x', b: true, z: null, o: { k: [1, 2] } },
		])
	})
})

describe('NDJSONParser — partial-line buffering', () => {
	it('buffers a line split across two parse calls (the headline)', () => {
		const parser = new NDJSONParser()

		// The first chunk has no newline — the whole line is incomplete.
		expect(parser.parse('{"a":1,"b')).toEqual([])
		// The closing `\n` arrives — the reassembled line emits one record.
		expect(parser.parse('":2}\n')).toEqual([{ a: 1, b: 2 }])
	})

	it('emits the complete line and buffers a trailing partial in one chunk', () => {
		const parser = new NDJSONParser()

		// One complete line + a trailing partial — only the complete one emits.
		expect(parser.parse('{"x":1}\n{"y"')).toEqual([{ x: 1 }])
		// The buffer holds `{"y"`; it completes once the rest + a `\n` arrive.
		expect(parser.parse(':2}\n')).toEqual([{ y: 2 }])
	})

	it('reassembles a line split across three chunks', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"deep"')).toEqual([])
		expect(parser.parse(':{"nested":')).toEqual([])
		expect(parser.parse('true}}\n')).toEqual([{ deep: { nested: true } }])
	})

	it('keeps a final newline-less fragment buffered until a newline arrives', () => {
		const parser = new NDJSONParser()

		// A complete line emits; the trailing fragment (no `\n`) stays buffered.
		expect(parser.parse('{"done":false}\n{"done"')).toEqual([{ done: false }])
		// Still no terminating `\n` — nothing new emits, the fragment grows.
		expect(parser.parse(':tru')).toEqual([])
		// The `\n` finally arrives — the buffered fragment emits.
		expect(parser.parse('e}\n')).toEqual([{ done: true }])
	})
})

describe('NDJSONParser — Ollama-style stream at arbitrary chunk boundaries', () => {
	// A realistic Ollama /api/chat NDJSON stream: a run of content deltas, then a
	// terminal `done` frame. Reassembly must be independent of WHERE the bytes were
	// chunked — so we feed the exact same stream split three different ways and
	// assert the same records come back.
	const stream =
		'{"message":{"content":"The"},"done":false}\n' +
		'{"message":{"content":" quick"},"done":false}\n' +
		'{"message":{"content":" fox"},"done":false}\n' +
		'{"message":{"content":""},"done":true,"eval_count":2}\n'

	const expected = [
		{ message: { content: 'The' }, done: false },
		{ message: { content: ' quick' }, done: false },
		{ message: { content: ' fox' }, done: false },
		{ message: { content: '' }, done: true, eval_count: 2 },
	]

	it('reassembles when fed as one whole chunk', () => {
		expect(drainStream(stream, stream.length)).toEqual(expected)
	})

	it('reassembles when split mid-content / mid-key (3-char slices)', () => {
		expect(drainStream(stream, 3)).toEqual(expected)
	})

	it('reassembles when split one character at a time', () => {
		expect(drainStream(stream, 1)).toEqual(expected)
	})

	it('reassembles across every possible split point', () => {
		// Exhaustive: a two-chunk split at every index reassembles identically.
		for (const cut of Array.from({ length: stream.length + 1 }).keys()) {
			const parser = new NDJSONParser()
			const records = [...parser.parse(stream.slice(0, cut)), ...parser.parse(stream.slice(cut))]
			expect(records).toEqual(expected)
		}
	})

	it('streams the content deltas in order regardless of chunking', () => {
		const contents = drainStream(stream, 2).map((record) => {
			const message = record['message']
			return typeof message === 'object' && message !== null
				? Reflect.get(message, 'content')
				: undefined
		})

		expect(contents).toEqual(['The', ' quick', ' fox', ''])
	})
})

describe('NDJSONParser — default refusals', () => {
	it('refuses a malformed line as SYNTAX with no options', () => {
		const error = captureError(() => new NDJSONParser().parse('nope' + LF))

		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})

	it('refuses a non-record line as RECORD with no options', () => {
		const error = captureError(() => new NDJSONParser().parse('[1,2]' + LF))

		expect(isNDJSONError(error) && error.code).toBe('RECORD')
	})

	it('refuses under every option value but false', () => {
		const misses = STRICT_OPTIONS.filter((options) => {
			const error = captureError(() =>
				Reflect.apply(NDJSONParser.prototype.parse, Reflect.construct(NDJSONParser, [options]), [
					'nope' + LF,
				]),
			)
			return !(isNDJSONError(error) && error.code === 'SYNTAX')
		})

		expect(misses).toEqual([])
	})

	it('matches an explicit strict parser over a stream that ends in a refusal', () => {
		const stream = '{"a":1}' + LF + '{"b":' + LF + '{"c":3}' + LF
		const outcomes = [new NDJSONParser(), new NDJSONParser({ strict: true })].map((parser) => {
			const error = captureError(() => parser.parse(stream))
			return isNDJSONError(error) ? [error.code, error.message] : undefined
		})

		expect(outcomes[0]).toEqual(outcomes[1])
		expect(outcomes[0]).toEqual([
			'SYNTAX',
			'NDJSON line is not valid JSON; each line must hold one JSON object',
		])
	})

	it('refuses a CR-framed stream as one malformed line when its newline arrives', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}' + CR + '{"b":2}' + CR)).toEqual([])
		const error = captureError(() => parser.parse(LF))
		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})

	it('ends a stream with a half record refused by the closing newline', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}' + LF + '{"cut":')).toEqual([{ a: 1 }])
		const error = captureError(() => parser.parse(LF))
		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})
})

describe('NDJSONParser — non-string chunks', () => {
	it('refuses each non-string chunk as SYNTAX in either mode', () => {
		const misses = NON_STRING_CHUNKS.flatMap(([title, chunk]) =>
			[new NDJSONParser(), new NDJSONParser({ strict: false })].flatMap((parser) => {
				const error = captureError(() => Reflect.apply(parser.parse, parser, [chunk]))
				return isNDJSONError(error) && error.code === 'SYNTAX' ? [] : [title]
			}),
		)

		expect(misses).toEqual([])
	})

	it('names the remedy and quotes nothing from the chunk', () => {
		const parser = new NDJSONParser()
		const error = captureError(() => Reflect.apply(parser.parse, parser, [{ TOKEN_VALUE: 1 }]))

		expect(isNDJSONError(error) && error.message).toBe(
			'NDJSON chunk is not a string; decode bytes to text before parse, for example with a streaming TextDecoder',
		)
	})

	it('leaves the parser cleared, as a refused line does', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1')).toEqual([])
		captureError(() => Reflect.apply(parser.parse, parser, [undefined]))
		expect(parser.parse('{"b":2}' + LF)).toEqual([{ b: 2 }])
	})
})

describe('NDJSONParser — lenient opt-out: malformed and non-record lines', () => {
	it('skips a malformed JSON line without throwing, later valid lines still parse', () => {
		const parser = new NDJSONParser({ strict: false })

		expect(parser.parse('{"a":1}\nnot json at all\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }])
	})

	it('drops a non-record line and keeps the records around it', () => {
		const parser = new NDJSONParser({ strict: false })

		// 42 / "str" / [1,2] / null / true are valid JSON but not records — dropped.
		expect(parser.parse('42\n"str"\n[1,2]\nnull\ntrue\n{"ok":true}\n')).toEqual([{ ok: true }])
	})

	it('drops every non-record value when no record is present', () => {
		const parser = new NDJSONParser({ strict: false })

		expect(parser.parse('1\n2\n[]\nnull\n')).toEqual([])
	})

	it('never throws on a truncated-JSON fragment left in the buffer', () => {
		const parser = new NDJSONParser({ strict: false })

		// A `\n`-terminated truncated object IS a complete (malformed) line → skipped.
		expect(parser.parse('{"oops":\n{"ok":1}\n')).toEqual([{ ok: 1 }])
	})
})

describe('NDJSONParser — empty and whitespace lines', () => {
	it('skips empty lines between records', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}\n\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }])
	})

	it('skips a run of consecutive newlines', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('\n\n\n{"a":1}\n\n\n')).toEqual([{ a: 1 }])
	})

	it('skips whitespace-only lines', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('   \n\t\n{"a":1}\n')).toEqual([{ a: 1 }])
	})

	it('returns nothing for a chunk with no newline (all buffered)', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}')).toEqual([])
		// Proof it was buffered, not lost: the terminator emits it.
		expect(parser.parse('\n')).toEqual([{ a: 1 }])
	})

	it('returns nothing for an empty chunk', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('')).toEqual([])
	})
})

describe('NDJSONParser — never-terminated line', () => {
	it('never emits a line that never receives a trailing newline', () => {
		const parser = new NDJSONParser()

		// Fed across several calls, but no `\n` ever — correctly never emitted.
		expect(parser.parse('{"a"')).toEqual([])
		expect(parser.parse(':1,')).toEqual([])
		expect(parser.parse('"b":2}')).toEqual([])
		// Even a syntactically-complete object is incomplete as a LINE without `\n`.
		expect(parser.parse('')).toEqual([])
	})
})

describe('NDJSONParser — clear', () => {
	it('discards a buffered partial line so a later parse starts fresh', () => {
		const parser = new NDJSONParser({ strict: false })

		// Buffer a partial line, then clear before it completes.
		expect(parser.parse('{"a":1,"b')).toEqual([])
		parser.clear()

		// The old fragment is gone — the previously-completing tail is now its own
		// (malformed) line and is dropped, while a fresh valid line parses normally.
		expect(parser.parse('":2}\n{"fresh":true}\n')).toEqual([{ fresh: true }])
	})

	it('is a safe no-op with an empty buffer', () => {
		const parser = new NDJSONParser()

		parser.clear()
		parser.clear()

		expect(parser.parse('{"a":1}\n')).toEqual([{ a: 1 }])
	})

	it('keeps parsing normally across many clear calls (interleaved with parse)', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}\n{"b"')).toEqual([{ a: 1 }])
		parser.clear() // drop the buffered `{"b"`
		expect(parser.parse('{"c":3}\n')).toEqual([{ c: 3 }])
		parser.clear()
		parser.clear() // back-to-back clears stay harmless
		expect(parser.parse('{"d":4}\n')).toEqual([{ d: 4 }])
	})
})

describe('NDJSONParser — CRLF and carriage-return handling', () => {
	// Windows-origin wires terminate lines with CRLF. The parser splits on `\n`
	// only, leaving a trailing `\r` on each line — which `trim()` then strips, so
	// the emitted record is clean. These pin that the `\r` never leaks into output.
	it('parses a single CRLF-terminated line to a clean record (no trailing \\r)', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}' + CR + LF)).toEqual([{ a: 1 }])
	})

	it('parses multiple CRLF-terminated lines, every record clean', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1}' + CR + LF + '{"b":2}' + CR + LF)).toEqual([{ a: 1 }, { b: 2 }])
	})

	it('reassembles a CRLF split BETWEEN the \\r and the \\n across two chunks', () => {
		const parser = new NDJSONParser()

		// First chunk ends on the bare `\r` — no `\n` yet, so nothing is complete.
		expect(parser.parse('{"a":1}' + CR)).toEqual([])
		// The `\n` arrives in the next chunk; the line completes and emits clean.
		expect(parser.parse(LF)).toEqual([{ a: 1 }])
	})

	it('strips a trailing \\r even on a partial line reassembled across chunks', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a"')).toEqual([])
		expect(parser.parse(':1}' + CR + LF)).toEqual([{ a: 1 }])
	})

	it('preserves an ESCAPED \\r (two chars) inside a string value', () => {
		const parser = new NDJSONParser()

		// `"x\ry"` in the JSON source is a value whose middle char is a real CR after
		// JSON.parse — that escaped CR must survive, distinct from a line-ending CR.
		const out = parser.parse('{"a":"x' + BACKSLASH + 'ry"}' + LF)

		expect(out).toEqual([{ a: 'x' + CR + 'y' }])
	})

	it('never splits on a lone \\r — CR-only line endings buffer entirely (limitation)', () => {
		const parser = new NDJSONParser({ strict: false })

		// Old-Mac CR-only framing is NOT NDJSON: the parser splits on `\n` alone, so a
		// `\r`-separated stream is one never-terminated line and emits nothing.
		expect(parser.parse('{"a":1}' + CR + '{"b":2}' + CR)).toEqual([])
		// A real `\n` would be needed to flush; proving the buffer held it all.
		expect(parser.parse(LF)).toEqual([])
	})
})

describe('NDJSONParser — escaped vs. raw newlines inside string values', () => {
	// THE wire-realism case: Ollama content deltas carry newlines encoded as the
	// two-character escape `\n` (valid JSON). The parser splits the RAW text on the
	// `\n` byte BEFORE parsing, so an escaped `\n` (backslash + n, no real newline
	// byte) must pass through untouched and decode to a real newline in the value.
	it('preserves an escaped \\n (two chars) inside a value — splits only on real newlines', () => {
		const parser = new NDJSONParser()

		const out = parser.parse('{"content":"line1' + BACKSLASH + 'nline2"}' + LF)

		expect(out).toEqual([{ content: 'line1' + LF + 'line2' }])
	})

	it('reassembles an escaped \\n split across chunks AT the backslash', () => {
		const parser = new NDJSONParser()

		// Chunk boundary falls between the backslash and the `n` of the escape.
		expect(parser.parse('{"content":"x' + BACKSLASH)).toEqual([])
		expect(parser.parse('ny"}' + LF)).toEqual([{ content: 'x' + LF + 'y' }])
	})

	it('preserves an escaped \\t (two chars) inside a value', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"content":"a' + BACKSLASH + 'tb"}' + LF)).toEqual([
			{ content: 'a' + tabulation + 'b' },
		])
	})

	it('preserves an escaped \\r\\n sequence inside a value (does not line-break on it)', () => {
		const parser = new NDJSONParser()

		const out = parser.parse('{"content":"a' + BACKSLASH + 'r' + BACKSLASH + 'nb"}' + LF)

		expect(out).toEqual([{ content: 'a' + CR + LF + 'b' }])
	})

	it('drops a line with a RAW literal newline inside a value, surrounding records survive (limitation)', () => {
		const parser = new NDJSONParser({ strict: false })

		// A raw `\n` byte inside a string is invalid JSON per spec AND splits the line
		// in two before parsing — so the record is dropped. NDJSON forbids this and
		// Ollama escapes such newlines; this documents the boundary. The valid records
		// on either side are unaffected.
		const out = parser.parse('{"ok":1}' + LF + '{"bad":"x' + LF + 'y"}' + LF + '{"ok":2}' + LF)

		expect(out).toEqual([{ ok: 1 }, { ok: 2 }])
	})
})

describe('NDJSONParser — whitespace-only line variety', () => {
	// `trim()` treats every ASCII whitespace byte as blank, so a line of tabs, form
	// feeds, vertical tabs, or a stray `\r` (a stripped CRLF blank line) is skipped.
	it('skips tab-only, form-feed-only, vertical-tab-only, and \\r-only lines between records', () => {
		const parser = new NDJSONParser()

		const out = parser.parse(
			'{"a":1}' + LF + tabulation + LF + FF + LF + VT + LF + CR + LF + '{"b":2}' + LF,
		)

		expect(out).toEqual([{ a: 1 }, { b: 2 }])
	})

	it('skips a mixed run of spaces and tabs on a line', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('  ' + tabulation + ' ' + LF + '{"a":1}' + LF)).toEqual([{ a: 1 }])
	})

	it('emits nothing for a chunk that is exactly a single newline', () => {
		const parser = new NDJSONParser()

		expect(parser.parse(LF)).toEqual([])
	})

	it('emits nothing across many empty and newline-only chunks, then flushes the buffered record', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('')).toEqual([])
		expect(parser.parse('{"a":1}')).toEqual([]) // buffered, no terminator yet
		expect(parser.parse('')).toEqual([])
		expect(parser.parse('')).toEqual([])
		expect(parser.parse(LF)).toEqual([{ a: 1 }]) // terminator finally flushes it
	})
})

describe('NDJSONParser — value shapes and JSON semantics', () => {
	it('parses an empty object line to an empty record', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{}' + LF)).toEqual([{}])
	})

	it('drops an empty-array line (a non-record value)', () => {
		const parser = new NDJSONParser({ strict: false })

		expect(parser.parse('[]' + LF + '{"ok":1}' + LF)).toEqual([{ ok: 1 }])
	})

	it('applies JSON last-wins semantics for duplicate keys on a line', () => {
		const parser = new NDJSONParser()

		expect(parser.parse('{"a":1,"a":2}' + LF)).toEqual([{ a: 2 }])
	})

	it('drops a number with a trailing-newline that looks complete but is not an object', () => {
		const parser = new NDJSONParser({ strict: false })

		// `0`, `-0`, and `1e3` are valid JSON numbers but not records — all dropped.
		expect(parser.parse('0' + LF + '-0' + LF + '1e3' + LF + '{"keep":true}' + LF)).toEqual([
			{ keep: true },
		])
	})

	it('keeps a JSON record carrying a literal __proto__ KEY without polluting the prototype', () => {
		const parser = new NDJSONParser()

		// JSON.parse turns `"__proto__"` into an own data property (not a setter), so
		// the value is a normal record and the global Object prototype is untouched.
		const out = parser.parse('{"__proto__":{"polluted":true},"a":1}' + LF)

		// Mapping (rather than indexing) keeps the element non-optional, so the key /
		// value assertions need no `if` guard. The `__proto__` survives as a real key.
		expect(out.map((record) => Object.keys(record))).toEqual([['__proto__', 'a']])
		expect(out.map((record) => record['a'])).toEqual([1])
		// The smoking gun: no plain object anywhere gained a `polluted` property.
		expect(Reflect.get({}, 'polluted')).toBeUndefined()
	})

	it('parses multibyte unicode (emoji, CJK, combining marks) inside a complete line', () => {
		const parser = new NDJSONParser()

		const out = parser.parse('{"emoji":"\u{1F600}","cjk":"你好","combo":"é"}' + LF)

		expect(out).toEqual([{ emoji: '\u{1F600}', cjk: '你好', combo: 'é' }])
	})

	it('parses a large, deeply-nested record buffered across many small chunks', () => {
		const parser = new NDJSONParser()

		const big = {
			level: 0,
			items: Array.from({ length: 100 }, (_, index) => ({ index, value: 'item-' + String(index) })),
			child: { child: { child: { leaf: 'deep' } } },
		}
		const text = JSON.stringify(big) + LF

		const records: Array<Record<string, unknown>> = []
		for (const index of Array.from({ length: Math.ceil(text.length / 7) }, (_, step) => step * 7)) {
			records.push(...parser.parse(text.slice(index, index + 7)))
		}

		expect(records).toEqual([big])
	})
})

describe('NDJSONParser — buffer accumulation integrity over long streams', () => {
	// Build a stream of `count` records, feed it to a fresh parser one byte at a
	// time, and collect everything. Pins: no record lost, none duplicated, exact
	// stream order — that is, the append-split-retain buffering has no off-by-one or
	// quadratic corruption no matter how granular the chunking.
	it('emits exactly N records in order for N lines fed one byte at a time', () => {
		const records = drainByByte(250)

		expect(records).toHaveLength(250)
		expect(records.every((record, index) => record['index'] === index)).toBe(true)
	})

	it('emits exactly one record per line across a many-line single chunk', () => {
		const parser = new NDJSONParser()
		const stream = Array.from({ length: 500 }, (_, index) => JSON.stringify({ index }) + LF).join(
			'',
		)

		const records = parser.parse(stream)

		expect(records).toHaveLength(500)
		expect(records[0]).toEqual({ index: 0 })
		expect(records[499]).toEqual({ index: 499 })
	})

	it('returns a fresh array each call — no shared accumulator across parses', () => {
		const parser = new NDJSONParser()

		// The return type is `readonly Record<string, unknown>[]`, so the compiler
		// already forbids a caller from mutating it. The runtime guarantee tested here
		// is that each `parse` hands back a DISTINCT array — never one shared, growing
		// accumulator — so an earlier result can never gain later records.
		const first = parser.parse('{"a":1}' + LF)
		const second = parser.parse('{"b":2}' + LF)

		expect(first).not.toBe(second)
		expect(first).toEqual([{ a: 1 }]) // still its own record
		expect(second).toEqual([{ b: 2 }])
	})

	it('returns an empty array (not the same reference) for empty chunks', () => {
		const parser = new NDJSONParser()

		const first = parser.parse('')
		const second = parser.parse('')

		expect(first).toEqual([])
		expect(second).toEqual([])
		expect(first).not.toBe(second)
	})
})

describe('NDJSONParser — property / invariant suite (chunking invariance)', () => {
	// A realistic Ollama-style multi-line NDJSON corpus — the fixed target for
	// partition-invariance testing. Whatever chunking a wire delivers this stream
	// under, the decoded records must come back identical: no loss, no
	// duplication, no reordering.
	const CORPUS =
		'{"message":{"role":"assistant","content":"The"},"done":false}' +
		LF +
		'{"message":{"role":"assistant","content":" quick"},"done":false}' +
		LF +
		'{"message":{"role":"assistant","content":" brown"},"done":false}' +
		LF +
		'{"message":{"role":"assistant","content":" fox"},"done":false}' +
		LF +
		'not valid json at all' +
		LF +
		'{"message":{"role":"assistant","content":" jumps"},"done":false}' +
		LF +
		'{"message":{"role":"assistant","content":""},"done":true,"eval_count":5}' +
		LF

	const EXPECTED = new NDJSONParser({ strict: false }).parse(CORPUS)

	it('decodes the corpus records, so a chunking has something to lose', () => {
		expect(EXPECTED.length).toBe(6)
	})

	it('matches the whole-string parse across fixed-size and two-way-split chunkings', () => {
		for (const chunks of buildChunkSequences(CORPUS)) {
			const parser = new NDJSONParser({ strict: false })
			expect(feedChunks(parser, chunks)).toEqual(EXPECTED)
		}
	})

	it('matches the whole-string parse across 25 seeded-fuzz random partitions', () => {
		const rng = seededRandom(0xc0ffee)

		Array.from({ length: 25 }, () => {
			const chunks = partitionChunks(CORPUS, rng)
			const parser = new NDJSONParser({ strict: false })
			expect(feedChunks(parser, chunks)).toEqual(EXPECTED)
		})
	})

	it('reassembles identically at every cut of an exhaustive two-chunk split', () => {
		const small = '{"a":1}' + LF + '{"b":2}' + LF + '{"c":3}' + LF
		const expected = new NDJSONParser().parse(small)

		for (const cut of Array.from({ length: small.length + 1 }).keys()) {
			const parser = new NDJSONParser()
			const records = feedChunks(parser, [small.slice(0, cut), small.slice(cut)])
			expect(records).toEqual(expected)
		}
	})

	it('matches the whole-string parse when feeding the corpus byte at a time', () => {
		const parser = new NDJSONParser({ strict: false })
		const records: Array<Record<string, unknown>> = []
		for (const character of CORPUS) records.push(...parser.parse(character))

		expect(records).toEqual(EXPECTED)
	})
})

describe('NDJSONParser — unicode chunk-boundary splits (astral / combining marks / CJK)', () => {
	// A JSON string value carrying an astral-plane emoji pair (UTF-16 surrogate
	// pairs — two code units each), a combining-mark sequence (a base character
	// plus a DISTINCT combining-diacritic code point, not a precomposed glyph),
	// and CJK ideographs. `parse()` does `buffer += chunk` BEFORE ever calling
	// `JSON.parse`, so the raw UTF-16 code units are reassembled first — even a
	// split that lands INSIDE a surrogate pair must still decode identically
	// once both halves have arrived.
	const astral = '\u{1F600}\u{1F601}' // 2 astral emoji = 4 UTF-16 code units (2 surrogate pairs)
	const combining = 'éà' // base 'e' + combining acute, base 'a' + combining grave
	const cjk = '你好世界'
	const value = astral + combining + cjk
	const line = JSON.stringify({ v: value }) + LF
	const expected = [{ v: value }]

	it('decodes the value byte-identically at every two-chunk split index (including mid-surrogate-pair cuts)', () => {
		for (const cut of Array.from({ length: line.length + 1 }).keys()) {
			const parser = new NDJSONParser()
			const records = feedChunks(parser, [line.slice(0, cut), line.slice(cut)])
			expect(records).toEqual(expected)
		}
	})

	it('decodes the value byte-identically fed one UTF-16 code unit at a time', () => {
		const parser = new NDJSONParser()
		const records: Array<Record<string, unknown>> = []
		for (const unit of line.split('')) records.push(...parser.parse(unit))

		expect(records).toEqual(expected)
	})
})

describe('NDJSONParser — never-throws on adversarial nesting depth', () => {
	// `parse()` decodes each line with `parseJSON` from `@orkestrel/contract`,
	// which catches whatever `JSON.parse` throws and returns `undefined` — so under
	// `strict: false` a pathological input (a stack-exhausting depth) is swallowed
	// like any other malformed line, never fatal. Whether the RUNNING engine's
	// `JSON.parse` actually throws a stack `RangeError` at this depth or parses it
	// without limit is engine-dependent (the parser's contract holds either way) —
	// the pin here is that a lenient `parse()` never throws, and the parser is not
	// derailed for whatever comes next.
	it('never throws on an extremely deeply nested single line, and a following line still parses', () => {
		const depth = 100_000
		const line = '{"a":'.repeat(depth) + '1' + '}'.repeat(depth) + LF

		const parser = new NDJSONParser({ strict: false })

		expect(() => parser.parse(line)).not.toThrow()
		expect(parser.parse('{"ok":true}' + LF)).toEqual([{ ok: true }])
	})
})

describe('NDJSONParser — volume / adversarial battery (CI-fast, deterministic)', () => {
	it('reassembles one very long single line (tens of KB) fed byte-at-a-time', () => {
		const payload = 'x'.repeat(50_000)
		const line = JSON.stringify({ payload }) + LF

		const parser = new NDJSONParser()
		const records: Array<Record<string, unknown>> = []
		for (const character of line) records.push(...parser.parse(character))

		expect(records).toHaveLength(1)
		const [record] = records
		expect(record).toEqual({ payload })
	})

	it('thousands of small records fed in varied chunk sizes: no loss, no duplication, no reorder', () => {
		const count = 3000
		const stream = Array.from({ length: count }, (_, index) => JSON.stringify({ index }) + LF).join(
			'',
		)

		for (const size of [1, 4, 17, 64, 512]) {
			const parser = new NDJSONParser()
			const records: Array<Record<string, unknown>> = []
			for (const position of Array.from(
				{ length: Math.ceil(stream.length / size) },
				(_, step) => step * size,
			)) {
				records.push(...parser.parse(stream.slice(position, position + size)))
			}

			expect(records).toHaveLength(count)
			expect(records.every((record, index) => record['index'] === index)).toBe(true)
		}
	})

	it('skips interleaved malformed lines within a large volume without derailing subsequent records', () => {
		const count = 1000
		const stream = Array.from({ length: count }, (_, index) =>
			[
				JSON.stringify({ index }) + LF,
				index % 7 === 0 ? 'not json ' + String(index) + LF : '',
				index % 11 === 0 ? '[' + String(index) + ']' + LF : '',
			].join(''),
		).join('')

		const parser = new NDJSONParser({ strict: false })
		const records: Array<Record<string, unknown>> = []
		for (const position of Array.from(
			{ length: Math.ceil(stream.length / 3) },
			(_, step) => step * 3,
		)) {
			records.push(...parser.parse(stream.slice(position, position + 3)))
		}

		expect(records).toHaveLength(count)
		expect(records.every((record, index) => record['index'] === index)).toBe(true)
	})
})

describe('NDJSONParser — SSE-benchmark-scale volume battery (CI-fast, deterministic)', () => {
	it('parses 10,000 records fed at varied chunk sizes with no loss, duplication, or reorder', () => {
		const count = 10_000
		const stream = Array.from({ length: count }, (_, index) => JSON.stringify({ index }) + LF).join(
			'',
		)

		for (const size of [1, 8, 64, 256, 1024, 4096]) {
			const parser = new NDJSONParser()
			const records: Array<Record<string, unknown>> = []
			for (const position of Array.from(
				{ length: Math.ceil(stream.length / size) },
				(_, step) => step * size,
			)) {
				records.push(...parser.parse(stream.slice(position, position + size)))
			}

			expect(records).toHaveLength(count)
			expect(records.every((record, index) => record['index'] === index)).toBe(true)
		}
	})

	it('reassembles one ~1MB single-line record fed in 1KB chunks', () => {
		const payload = 'x'.repeat(1_000_000)
		const line = JSON.stringify({ payload }) + LF

		const parser = new NDJSONParser()
		const records: Array<Record<string, unknown>> = []
		for (const position of Array.from(
			{ length: Math.ceil(line.length / 1024) },
			(_, step) => step * 1024,
		)) {
			records.push(...parser.parse(line.slice(position, position + 1024)))
		}

		expect(records).toHaveLength(1)
		const [record] = records
		expect(record).toEqual({ payload })
	})
})

describe('NDJSONParser — strict mode', () => {
	it('refuses each malformed line as SYNTAX', () => {
		const misses = MALFORMED_LINES.filter(([, line]) => {
			const error = captureError(() => new NDJSONParser({ strict: true }).parse(line + LF))
			return !(isNDJSONError(error) && error.code === 'SYNTAX')
		}).map(([title]) => title)

		expect(misses).toEqual([])
	})

	it('refuses each non-record line as RECORD', () => {
		const misses = NON_RECORD_LINES.filter(([, line]) => {
			const error = captureError(() => new NDJSONParser({ strict: true }).parse(line + LF))
			return !(isNDJSONError(error) && error.code === 'RECORD')
		}).map(([title]) => title)

		expect(misses).toEqual([])
	})

	it('refuses a raw newline inside a string', () => {
		const parser = new NDJSONParser({ strict: true })
		const error = captureError(() => parser.parse('{"bad":"x' + LF + 'y"}' + LF))

		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})

	it('throws on a line only after its newline', () => {
		const parser = new NDJSONParser({ strict: true })

		expect(parser.parse('{"a":')).toEqual([])
		const error = captureError(() => parser.parse(LF))
		expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
	})

	it('returns nothing and clears on a refusal', () => {
		const parser = new NDJSONParser({ strict: true })

		expect(parser.parse('{"a":1')).toEqual([])
		// The refused `[]` sits between a completed record and a complete valid line, with a
		// partial line behind them: the call returns none of them and keeps nothing.
		const error = captureError(() => parser.parse('}' + LF + '[]' + LF + '{"c":3}' + LF + '{"b"'))
		expect(isNDJSONError(error) && error.code).toBe('RECORD')
		expect(parser.parse(LF)).toEqual([])
		expect(parser.parse('{"d":4}' + LF)).toEqual([{ d: 4 }])
	})

	it('keeps wire text out of the message', () => {
		const errors = ['{"TOKEN_VALUE":', '["TOKEN_VALUE"]'].map((line) =>
			captureError(() => new NDJSONParser({ strict: true }).parse(line + LF)),
		)
		const messages = errors.map((error) => (isNDJSONError(error) ? error.message : undefined))

		expect(messages).toEqual([
			'NDJSON line is not valid JSON; each line must hold one JSON object',
			'NDJSON line is valid JSON but not an object; each line must hold one JSON object',
		])
		expect(messages.filter((message) => message?.includes('TOKEN_VALUE'))).toEqual([])
	})

	it('skips blank lines in strict mode', () => {
		const parser = new NDJSONParser({ strict: true })

		const chunk = LF + '   ' + LF + tabulation + LF + CR + LF + '{"a":1}' + CR + LF

		expect(parser.parse(chunk)).toEqual([{ a: 1 }])
	})

	it('keeps strict records across chunkings', () => {
		for (const chunks of buildChunkSequences(CLEAN_CORPUS)) {
			expect(feedChunks(new NDJSONParser({ strict: true }), chunks)).toEqual(CLEAN_RECORDS)
		}

		const rng = seededRandom(0x5eed)
		for (const chunks of Array.from({ length: 50 }, () => partitionChunks(CLEAN_CORPUS, rng))) {
			expect(feedChunks(new NDJSONParser({ strict: true }), chunks)).toEqual(CLEAN_RECORDS)
		}
	})

	it('skips what the default refuses when not strict', () => {
		for (const chunks of buildChunkSequences(MIXED_CORPUS)) {
			expect(feedChunks(new NDJSONParser({ strict: false }), chunks)).toEqual(MIXED_RECORDS)
			const error = captureError(() => feedChunks(new NDJSONParser(), chunks))
			expect(isNDJSONError(error) && error.code).toBe('SYNTAX')
		}
	})

	it('trims Unicode space around a line', () => {
		const misses = TRIMMED_SPACES.filter(([, space]) => {
			const parser = new NDJSONParser({ strict: true })
			const outcome = attempt(() => parser.parse(space + '{"a":1}' + space + LF))
			return !outcome.success || JSON.stringify(outcome.value) !== '[{"a":1}]'
		}).map(([title]) => title)

		expect(misses).toEqual([])
	})

	it('maps a deep line to a record or SYNTAX', () => {
		const depth = 100_000
		const line = '{"a":'.repeat(depth) + '1' + '}'.repeat(depth)
		const parser = new NDJSONParser({ strict: true })

		// The engine decides whether this depth parses; the parser follows it, and a refusal
		// is the parser's own `'SYNTAX'`, never the engine's error.
		const probe = captureError(() => JSON.parse(line))
		const outcome = attempt(() => parser.parse(line + LF))
		const observed = outcome.success
			? outcome.value.length
			: isNDJSONError(outcome.error) && outcome.error.code

		expect(observed).toBe(probe === undefined ? 1 : 'SYNTAX')
		expect(parser.parse('{"ok":true}' + LF)).toEqual([{ ok: true }])
	})
})
