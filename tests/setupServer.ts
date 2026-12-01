import type {
	Matrix,
	MatrixCase,
	MatrixSubject,
	StateScenario,
	StateTransition,
} from '@orkestrel/test'
import type { NDJSONParserInterface } from '@src/core'
import { attempt } from '@orkestrel/contract'
import { captureError, parseMatrix, resolveMatrix } from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { createNDJSONParser, isNDJSONError, NDJSONParser } from '@src/core'
import { readFileSync } from 'node:fs'
import { CR, LF } from './setup.js'

const MATRIX_DIRECTORY = new URL('./fixtures/matrices', import.meta.url)
const MATRIX_FILE = new URL('./fixtures/matrices/ndjson.md', import.meta.url)

/** Lists the observable buffer states of `NDJSONParser`. */
export const NDJSON_PARSER_STATES = Object.freeze(['empty', 'buffering'] as const)

/** Lists the framing and lifecycle events modeled for `NDJSONParser`. */
export const NDJSON_PARSER_EVENTS = Object.freeze([
	'emptyChunk',
	'partial',
	'completeLF',
	'completeCRLF',
	'completePartial',
	'blankLines',
	'invalidJSON',
	'nonRecord',
	'nonString',
	'clear',
] as const)

/** Lists the strictness modes of `NDJSONParser`. */
export const NDJSON_PARSER_MODES = Object.freeze(['strict', 'lenient'] as const)

/** Lists prose-grounding pairs checked against the NDJSON transition matrix. */
export const NDJSON_SPOKEN: ReadonlyArray<readonly [pattern: RegExp, fields: readonly string[]]> =
	Object.freeze([
		[/\bstate\b|\bempty\b|\bbuffering\b/iu, ['from']],
		[/\bevent\b|\bchunk\b|\bline\b|\bpartial\b|\bclear\b/iu, ['event']],
		[/\bmode\b|\bstrict\b|\blenient\b/iu, ['mode']],
	])

/** Names an observable parser buffer state. */
export type NDJSONParserState = (typeof NDJSON_PARSER_STATES)[number]

/** Names a framing or lifecycle event applied to `NDJSONParser`. */
export type NDJSONParserEvent = (typeof NDJSON_PARSER_EVENTS)[number]

/** Names a strictness mode configured on `NDJSONParser`. */
export type NDJSONParserMode = (typeof NDJSON_PARSER_MODES)[number]

/** Holds the live parser instance and recorded outcome for one statechart scenario run. */
export class NDJSONScenarioContext {
	readonly #parser: NDJSONParserInterface
	readonly #mode: NDJSONParserMode
	#from: NDJSONParserState = 'empty'
	#event: NDJSONParserEvent = 'emptyChunk'
	#output: 'records' | 'nothing' | 'throws' = 'nothing'
	#code: 'absent' | 'syntax' | 'record' = 'absent'

	constructor(mode: NDJSONParserMode, parser: NDJSONParserInterface) {
		this.#mode = mode
		this.#parser = parser
	}

	/** Reads the configured strictness mode. */
	get mode(): NDJSONParserMode {
		return this.#mode
	}

	/** Reads the observed output class from the scenario action. */
	get output(): 'records' | 'nothing' | 'throws' {
		return this.#output
	}

	/** Reads the observed lowercase error code from the scenario action. */
	get code(): 'absent' | 'syntax' | 'record' {
		return this.#code
	}

	/** Prepares the parser into the requested `from` buffer state before the event fires. */
	arrange(from: NDJSONParserState, event: NDJSONParserEvent): void {
		this.#from = from
		this.#event = event
		if (from !== 'buffering') return
		const seed = selectArrangeSeed(event)
		const initial = this.#parser.parse(seed)
		if (initial.length !== 0) {
			throw new Error(`Arranging ${from} for ${event} unexpectedly emitted records`)
		}
	}

	/** Executes one framing or control event on the parser and records its outcome. */
	act(event: NDJSONParserEvent): void {
		this.#event = event
		if (event === 'clear') {
			this.#parser.clear()
			this.#output = 'nothing'
			this.#code = 'absent'
			return
		}
		if (event === 'nonString') {
			const thrown = captureError(() => Reflect.apply(this.#parser.parse, this.#parser, [42]))
			if (!isNDJSONError(thrown)) {
				throw new Error('Expected NDJSONError for non-string chunk')
			}
			this.#output = 'throws'
			this.#code = thrown.code === 'SYNTAX' ? 'syntax' : 'record'
			return
		}
		const chunk = selectEventChunk(this.#from, event)
		const outcome = captureParse(this.#parser, chunk)
		this.#output = outcome.output
		this.#code = outcome.code
	}

	/** Verifies both the recorded outcome and the post-transition buffer state through public `parse`. */
	assert(to: NDJSONParserState, matrix: Matrix): void {
		const expected = resolveMatrix(
			matrix,
			{ from: this.#from, event: this.#event, mode: this.#mode },
			'today',
		)
		if (expected.to !== to || expected.output !== this.#output || expected.code !== this.#code) {
			throw new Error(
				`Matrix mismatch for (${this.#from}, ${this.#event}, ${this.#mode}): expected ${JSON.stringify(expected)}, got to=${to}, output=${this.#output}, code=${this.#code}`,
			)
		}
		const probe = selectPostProbe(this.#from, this.#event, to)
		const emitted = this.#parser.parse(probe.chunk)
		if (JSON.stringify(emitted) !== JSON.stringify(probe.expected)) {
			throw new Error(
				`State probe mismatch for (${this.#from}, ${this.#event}, ${this.#mode} -> ${to}): expected ${JSON.stringify(probe.expected)}, got ${JSON.stringify(emitted)}`,
			)
		}
	}
}

function selectArrangeSeed(event: NDJSONParserEvent): string {
	switch (event) {
		case 'blankLines':
			return '   '
		case 'completeLF':
		case 'completeCRLF':
		case 'completePartial':
			return '{"prefix":'
		case 'invalidJSON':
			return '{"broken":'
		case 'nonRecord':
			return '[1,'
		case 'emptyChunk':
		case 'partial':
		case 'nonString':
		case 'clear':
			return '{"buffered":'
	}
}

function selectEventChunk(from: NDJSONParserState, event: NDJSONParserEvent): string {
	switch (event) {
		case 'emptyChunk':
			return ''
		case 'partial':
			return from === 'buffering' ? '{"nested":' : '{"part":'
		case 'completeLF':
			return from === 'buffering' ? `1}${LF}` : `{"a":1}${LF}`
		case 'completeCRLF':
			return from === 'buffering' ? `2}${CR}${LF}` : `{"b":2}${CR}${LF}`
		case 'completePartial':
			return from === 'buffering' ? `3}${LF}{"tail":` : `{"c":3}${LF}{"tail":`
		case 'blankLines':
			return from === 'buffering' ? LF : `   ${LF}${CR}${LF}`
		case 'invalidJSON':
			return from === 'buffering' ? LF : `not json${LF}`
		case 'nonRecord':
			return from === 'buffering' ? `2]${LF}` : `[1,2]${LF}`
		case 'nonString':
		case 'clear':
			return ''
	}
}

function selectPostProbe(
	from: NDJSONParserState,
	event: NDJSONParserEvent,
	to: NDJSONParserState,
): { readonly chunk: string; readonly expected: ReadonlyArray<Record<string, unknown>> } {
	if (to === 'empty') {
		return { chunk: `{"probe":1}${LF}`, expected: [{ probe: 1 }] }
	}
	if (event === 'emptyChunk') {
		return { chunk: `1}${LF}`, expected: [{ buffered: 1 }] }
	}
	if (event === 'completePartial') {
		return { chunk: `2}${LF}`, expected: [{ tail: 2 }] }
	}
	return from === 'buffering'
		? { chunk: `1}}${LF}`, expected: [{ buffered: { nested: 1 } }] }
		: { chunk: `1}${LF}`, expected: [{ part: 1 }] }
}

function captureParse(
	parser: NDJSONParserInterface,
	chunk: string,
): {
	readonly output: 'records' | 'nothing' | 'throws'
	readonly code: 'absent' | 'syntax' | 'record'
} {
	const result = attempt(() => parser.parse(chunk))
	if (result.success) {
		return {
			output: result.value.length > 0 ? 'records' : 'nothing',
			code: 'absent',
		}
	}
	if (!isNDJSONError(result.error)) {
		throw result.error
	}
	return {
		output: 'throws',
		code: result.error.code === 'SYNTAX' ? 'syntax' : 'record',
	}
}

/** Reads the NDJSON transition matrix fixture from disk. */
export function readNDJSONMatrix(): Matrix {
	return readMatrix(MATRIX_DIRECTORY, 'ndjson')
}

/** Reads the raw Markdown text of the NDJSON transition matrix fixture. */
export function readNDJSONMatrixText(): string {
	return readFileSync(MATRIX_FILE, 'utf8')
}

/** Builds typed `StateTransition` records for every `(state × event × mode)` cell. */
export function buildNDJSONTransitions(): ReadonlyArray<
	StateTransition<NDJSONParserState, NDJSONParserEvent> & { readonly mode: NDJSONParserMode }
> {
	const matrix = readNDJSONMatrix()
	return NDJSON_PARSER_MODES.flatMap((mode) =>
		NDJSON_PARSER_STATES.flatMap((from) =>
			NDJSON_PARSER_EVENTS.map((event) => {
				const resolved = resolveMatrix(matrix, { from, event, mode }, 'today')
				const to = resolved.to === 'buffering' ? 'buffering' : 'empty'
				return {
					name: `${mode}: ${from} --(${event})--> ${to}`,
					from,
					event,
					to,
					mode,
				}
			}),
		),
	)
}

/** Builds executable `StateScenario` records covering all 40 `(state × event × mode)` transitions. */
export function buildNDJSONScenarios(): ReadonlyArray<
	StateScenario<NDJSONParserState, NDJSONParserEvent, NDJSONScenarioContext>
> {
	const matrix = readNDJSONMatrix()
	return buildNDJSONTransitions().map((transition) => ({
		transition,
		arrange(context, state) {
			context.arrange(state, transition.event)
		},
		act(context, event) {
			context.act(event)
		},
		assert(context, state) {
			context.assert(state, matrix)
		},
	}))
}

/** Creates a fresh `NDJSONScenarioContext` using either `NDJSONParser` or `createNDJSONParser`. */
export function createNDJSONScenarioContext(
	mode: NDJSONParserMode,
	index = 0,
): NDJSONScenarioContext {
	const options = mode === 'strict' ? { strict: true } : { strict: false }
	const parser = index % 2 === 0 ? new NDJSONParser(options) : createNDJSONParser(options)
	return new NDJSONScenarioContext(mode, parser)
}

/** Runs every `(from × event × mode)` transition against real parsers and returns `MatrixCase` rows. */
export function collectNDJSONCases(): readonly MatrixCase[] {
	const matrix = readNDJSONMatrix()
	return buildNDJSONTransitions().map((transition, index) => {
		const context = createNDJSONScenarioContext(transition.mode, index)
		context.arrange(transition.from, transition.event)
		context.act(transition.event)
		context.assert(transition.to, matrix)
		return {
			label: transition.name,
			subject: {
				from: transition.from,
				event: transition.event,
				mode: transition.mode,
			},
			observed: {
				to: transition.to,
				output: context.output,
				code: context.code,
			},
		}
	})
}

/** Builds all 40 `(from × event × mode)` matrix subjects. */
export function buildNDJSONSubjects(): readonly MatrixSubject[] {
	return NDJSON_PARSER_MODES.flatMap((mode) =>
		NDJSON_PARSER_STATES.flatMap((from) =>
			NDJSON_PARSER_EVENTS.map((event) => ({ from, event, mode })),
		),
	)
}

/** Builds a mutated matrix copy for planted-fault transition and rule negative controls. */
export function buildNDJSONPlantedFault(
	fault:
		| 'missing_cell'
		| 'conflict'
		| 'unreachable_state'
		| 'unintended_sink'
		| 'terminal_exit'
		| 'ungrounded_prose',
): Matrix {
	const text = readNDJSONMatrixText()
	const base = text.trimEnd()
	if (fault === 'missing_cell') {
		return parseMatrix(
			'ndjson',
			base
				.split(/\r?\n/u)
				.filter((line) => !line.startsWith('| ndjson-13 '))
				.join('\n'),
		)
	}
	if (fault === 'conflict') {
		return parseMatrix(
			'ndjson',
			`${base}\n| ndjson-99 | empty | partial | strict | empty | nothing | absent | Conflicting partial transition. | holds | |\n`,
		)
	}
	if (fault === 'unreachable_state') {
		return parseMatrix(
			'ndjson',
			`${base}\n| ndjson-99 | orphan | emptyChunk | strict | orphan | nothing | absent | Self-loop on orphan state. | holds | |\n`,
		)
	}
	if (fault === 'unintended_sink') {
		const withoutClear = base
			.split(/\r?\n/u)
			.filter((line) => !line.startsWith('| ndjson-13 '))
			.join('\n')
		const events = NDJSON_PARSER_EVENTS.join(' \\| ')
		return parseMatrix(
			'ndjson',
			`${withoutClear}\n| ndjson-13 | buffering | clear | strict \\| lenient | empty | nothing | absent | Clears buffering back to empty. | holds | |\n| ndjson-14 | empty | clear | strict \\| lenient | sink | nothing | absent | Enters an unintended sink state from empty. | holds | |\n| ndjson-15 | sink | ${events} | strict \\| lenient | sink | nothing | absent | Loops forever inside sink. | holds | |\n`,
		)
	}
	if (fault === 'terminal_exit') {
		return parseMatrix('ndjson', base)
	}
	return parseMatrix(
		'ndjson',
		`${base}\n| ndjson-99 | empty | clear | | empty | nothing | absent | Mentions mode without checking mode. | holds | |\n`,
	)
}
