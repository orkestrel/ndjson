import type { Matrix, MatrixCase, StateScenario, StateTransition } from '@orkestrel/test'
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
export const NDJSON_PARSER_STATES = Object.freeze(['empty', 'buffering', 'discarding'] as const)

/** Lists the framing, limit, and lifecycle events modeled for `NDJSONParser`. */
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
	'overLimitPartial',
	'overLimitComplete',
	'flushValid',
	'flushSyntax',
	'flushRecord',
	'clear',
] as const)

/** Lists the strictness modes of `NDJSONParser`. */
export const NDJSON_PARSER_MODES = Object.freeze(['strict', 'lenient'] as const)

/** Lists prose-grounding pairs checked against the NDJSON transition matrix. */
export const NDJSON_SPOKEN: ReadonlyArray<readonly [pattern: RegExp, fields: readonly string[]]> =
	Object.freeze([
		[/\bstate\b|\bempty\b|\bbuffering\b|\bdiscarding\b|\bdiscard\b/iu, ['from']],
		[/\bevent\b|\bchunk\b|\bline\b|\bpartial\b|\bflush\b|\bclear\b|\blimit\b/iu, ['event']],
		[/\bmode\b|\bstrict\b|\blenient\b/iu, ['mode']],
	])

/** Holds shared options passed to `scanMatrixTransitions` across tree proofs and negative controls. */
export const NDJSON_TRANSITION_OPTIONS: {
	readonly states: readonly string[]
	readonly events: readonly string[]
	readonly initial: readonly string[]
	readonly terminal: readonly string[]
	readonly guards: ReadonlyArray<{ readonly mode: string }>
	readonly time: 'today'
} = Object.freeze({
	states: [...NDJSON_PARSER_STATES],
	events: [...NDJSON_PARSER_EVENTS],
	initial: ['empty'],
	terminal: [],
	guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
	time: 'today',
})

/** Names an observable parser buffer state. */
export type NDJSONParserState = (typeof NDJSON_PARSER_STATES)[number]

/** Names a framing or lifecycle event applied to `NDJSONParser`. */
export type NDJSONParserEvent = (typeof NDJSON_PARSER_EVENTS)[number]

/** Names a strictness mode configured on `NDJSONParser`. */
export type NDJSONParserMode = (typeof NDJSON_PARSER_MODES)[number]

/** Names the observable output class for one matrix scenario step. */
export type NDJSONScenarioOutput = 'records' | 'nothing' | 'throws'

/** Names the lowercase error classification recorded for one matrix scenario step. */
export type NDJSONScenarioCode = 'absent' | 'syntax' | 'record' | 'limit'

/** Configures an {@link NDJSONScenarioContext} instance. */
export interface NDJSONScenarioOptions {
	readonly mode: NDJSONParserMode
}

/** Represents one typed transition row enriched with its strictness mode guard. */
export type NDJSONMatrixTransition = StateTransition<NDJSONParserState, NDJSONParserEvent> & {
	readonly mode: NDJSONParserMode
}

/** Picks the arrange seed chunk used to put the parser into a requested pre-state. */
export function selectArrangeSeed(state: NDJSONParserState, event: NDJSONParserEvent): string {
	if (state === 'discarding') return '{"oversized_seed_for_discard":'
	switch (event) {
		case 'blankLines':
			return '   '
		case 'completeLF':
		case 'completeCRLF':
		case 'completePartial':
			return '{"prefix":'
		case 'invalidJSON':
		case 'flushSyntax':
			return '{"broken":'
		case 'nonRecord':
			return '[1,'
		case 'flushRecord':
			return '[1]'
		case 'flushValid':
			return '{"flushed":1}'
		case 'emptyChunk':
		case 'partial':
		case 'nonString':
		case 'overLimitPartial':
		case 'overLimitComplete':
		case 'clear':
			return '{"buffered":'
	}
}

/** Picks the event chunk fed to the parser for `(from, event)`. */
export function selectEventChunk(from: NDJSONParserState, event: NDJSONParserEvent): string {
	switch (event) {
		case 'emptyChunk':
			return ''
		case 'partial':
			return from === 'buffering' ? '{"n":' : '{"part":'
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
		case 'overLimitPartial':
			return 'excessive_unterminated_line_padding_past_limit'
		case 'overLimitComplete':
			return `excessive_terminated_line_padding_past_limit${LF}`
		case 'nonString':
		case 'flushValid':
		case 'flushSyntax':
		case 'flushRecord':
		case 'clear':
			return ''
	}
}

/** Picks the follow-up chunk and expected records verifying the post-transition buffer state. */
export function selectPostProbe(
	from: NDJSONParserState,
	event: NDJSONParserEvent,
	to: NDJSONParserState,
): { readonly chunk: string; readonly expected: ReadonlyArray<Record<string, unknown>> } {
	if (to === 'empty') {
		return { chunk: `{"probe":1}${LF}`, expected: [{ probe: 1 }] }
	}
	if (to === 'discarding') {
		return { chunk: 'still-discarding-past-limit-without-lf', expected: [] }
	}
	if (event === 'emptyChunk') {
		return { chunk: `1}${LF}`, expected: [{ buffered: 1 }] }
	}
	if (event === 'completePartial') {
		return { chunk: `2}${LF}`, expected: [{ tail: 2 }] }
	}
	return from === 'buffering'
		? { chunk: `1}}${LF}`, expected: [{ buffered: { n: 1 } }] }
		: { chunk: `1}${LF}`, expected: [{ part: 1 }] }
}

/** Executes one parser action and maps returned records or `NDJSONError` codes 1:1. */
export function captureScenarioOutcome(action: () => ReadonlyArray<Record<string, unknown>>): {
	readonly output: NDJSONScenarioOutput
	readonly code: NDJSONScenarioCode
} {
	const result = attempt(action)
	if (result.success) {
		return {
			output: result.value.length > 0 ? 'records' : 'nothing',
			code: 'absent',
		}
	}
	if (!isNDJSONError(result.error)) {
		throw result.error
	}
	switch (result.error.code) {
		case 'SYNTAX':
			return { output: 'throws', code: 'syntax' }
		case 'RECORD':
			return { output: 'throws', code: 'record' }
		case 'LIMIT':
			return { output: 'throws', code: 'limit' }
		case 'OPTION':
			throw new Error(
				`Unexpected OPTION error in parser transition scenario: ${result.error.message}`,
			)
	}
}

/** Holds the live parser instance and recorded outcome for one statechart scenario run. */
export class NDJSONScenarioContext {
	readonly #parser: NDJSONParserInterface
	readonly #mode: NDJSONParserMode
	#from: NDJSONParserState = 'empty'
	#event: NDJSONParserEvent = 'emptyChunk'
	#output: NDJSONScenarioOutput = 'nothing'
	#code: NDJSONScenarioCode = 'absent'

	constructor(parser: NDJSONParserInterface, options: NDJSONScenarioOptions) {
		this.#parser = parser
		this.#mode = options.mode
	}

	/** Reads the configured strictness mode. */
	get mode(): NDJSONParserMode {
		return this.#mode
	}

	/** Reads the observed output class from the scenario action. */
	get output(): NDJSONScenarioOutput {
		return this.#output
	}

	/** Reads the observed lowercase error code from the scenario action. */
	get code(): NDJSONScenarioCode {
		return this.#code
	}

	/** Prepares the parser into the requested `from` buffer state before the event fires. */
	arrange(from: NDJSONParserState, event: NDJSONParserEvent): void {
		this.#from = from
		this.#event = event
		if (from === 'empty') return
		const seed = selectArrangeSeed(from, event)
		if (from === 'discarding') {
			const error = captureError(() => this.#parser.parse(seed))
			if (!isNDJSONError(error) || error.code !== 'LIMIT') {
				throw new Error(`Arranging ${from} for ${event} did not enter discard state`)
			}
			return
		}
		const initial = this.#parser.parse(seed)
		if (initial.length !== 0) {
			throw new Error(`Arranging ${from} for ${event} unexpectedly emitted records`)
		}
	}

	/** Executes one framing or control event on the parser and records its outcome. */
	act(event: NDJSONParserEvent): void {
		this.#event = event
		if (event === 'flushValid' || event === 'flushSyntax' || event === 'flushRecord') {
			const outcome = captureScenarioOutcome(() => this.#parser.flush())
			this.#output = outcome.output
			this.#code = outcome.code
			return
		}
		if (event === 'clear') {
			this.#parser.clear()
			this.#output = 'nothing'
			this.#code = 'absent'
			return
		}
		if (event === 'nonString') {
			const outcome = captureScenarioOutcome(() =>
				Reflect.apply(this.#parser.parse, this.#parser, [42]),
			)
			this.#output = outcome.output
			this.#code = outcome.code
			return
		}
		const chunk = selectEventChunk(this.#from, event)
		const outcome = captureScenarioOutcome(() => this.#parser.parse(chunk))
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

/** Reads the NDJSON transition matrix fixture from disk. */
export function readNDJSONMatrix(): Matrix {
	return readMatrix(MATRIX_DIRECTORY, 'ndjson')
}

/** Reads the raw Markdown text of the NDJSON transition matrix fixture. */
export function readNDJSONMatrixText(): string {
	return readFileSync(MATRIX_FILE, 'utf8')
}

/** Builds typed `NDJSONMatrixTransition` records for every `(state × event × mode)` cell. */
export function buildNDJSONTransitions(): readonly NDJSONMatrixTransition[] {
	const matrix = readNDJSONMatrix()
	return NDJSON_PARSER_MODES.flatMap((mode) =>
		NDJSON_PARSER_STATES.flatMap((from) =>
			NDJSON_PARSER_EVENTS.map((event) => {
				const resolved = resolveMatrix(matrix, { from, event, mode }, 'today')
				const to =
					resolved.to === 'buffering'
						? 'buffering'
						: resolved.to === 'discarding'
							? 'discarding'
							: 'empty'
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

/** Builds executable `StateScenario` records covering `(state × event)` transitions for all or one mode. */
export function buildNDJSONScenarios(mode?: NDJSONParserMode): ReadonlyArray<
	StateScenario<NDJSONParserState, NDJSONParserEvent, NDJSONScenarioContext> & {
		readonly transition: NDJSONMatrixTransition
	}
> {
	const matrix = readNDJSONMatrix()
	const transitions =
		mode === undefined
			? buildNDJSONTransitions()
			: buildNDJSONTransitions().filter((transition) => transition.mode === mode)
	return transitions.map((transition) => ({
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
	const options = mode === 'strict' ? { strict: true, limit: 24 } : { strict: false, limit: 24 }
	const parser = index % 2 === 0 ? new NDJSONParser(options) : createNDJSONParser(options)
	return new NDJSONScenarioContext(parser, { mode })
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

/** Builds a mutated matrix copy for planted-fault transition graph negative controls. */
export function buildNDJSONPlantedFault(fault: 'unreachable_state' | 'unintended_sink'): Matrix {
	const base = readNDJSONMatrixText().trimEnd()
	if (fault === 'unreachable_state') {
		return parseMatrix(
			'ndjson',
			`${base}\n| ndjson-99 | orphan | emptyChunk | strict \\| lenient | orphan | nothing | absent | Self-loop on orphan state. | holds | |\n`,
		)
	}
	const withoutClear = base
		.split(/\r?\n/u)
		.filter((line) => !line.startsWith('| ndjson-33 '))
		.join('\n')
	const events = NDJSON_PARSER_EVENTS.join(' \\| ')
	return parseMatrix(
		'ndjson',
		`${withoutClear}\n| ndjson-33 | buffering \\| discarding | clear | strict \\| lenient | empty | nothing | absent | Calling clear from buffering or discarding leaves empty in both modes. | holds | |\n| ndjson-97 | empty | clear | strict \\| lenient | sink | nothing | absent | Calling clear from empty enters an unintended sink state. | holds | |\n| ndjson-98 | sink | ${events} | strict \\| lenient | sink | nothing | absent | Any event inside sink stays in sink forever. | holds | |\n`,
	)
}
