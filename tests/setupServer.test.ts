import { NDJSONParser } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildNDJSONPlantedFault,
	buildNDJSONScenarios,
	buildNDJSONTransitions,
	captureScenarioOutcome,
	collectNDJSONCases,
	createNDJSONScenarioContext,
	NDJSON_PARSER_EVENTS,
	NDJSON_PARSER_MODES,
	NDJSON_PARSER_STATES,
	NDJSON_SPOKEN,
	NDJSON_TRANSITION_OPTIONS,
	readNDJSONMatrix,
	readNDJSONMatrixText,
	selectArrangeSeed,
	selectEventChunk,
	selectPostProbe,
} from './setupServer.js'

describe('NDJSON matrix loader and catalogs', () => {
	it('reads every declared matrix row with zero parse findings', () => {
		const matrix = readNDJSONMatrix()
		const expectedIds = Array.from({ length: 33 }, (_, index) => `ndjson-${index + 1}`)

		expect(matrix.scope).toBe('ndjson')
		expect(matrix.findings).toEqual([])
		expect(matrix.rows.map((row) => row.id)).toEqual(expectedIds)
		expect(readNDJSONMatrixText()).toContain('# NDJSON')
	})

	it('declares parser states, events, modes, transition options, and spoken pairs', () => {
		expect(NDJSON_PARSER_STATES).toEqual(['empty', 'buffering', 'discarding'])
		expect(NDJSON_PARSER_EVENTS).toEqual([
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
		])
		expect(NDJSON_PARSER_MODES).toEqual(['strict', 'lenient'])
		expect(NDJSON_TRANSITION_OPTIONS.states).toEqual(['empty', 'buffering', 'discarding'])
		expect(NDJSON_TRANSITION_OPTIONS.initial).toEqual(['empty'])
		expect(
			NDJSON_SPOKEN.map(([pattern, fields]) => [pattern.source, pattern.flags, fields]),
		).toEqual([
			['\\bstate\\b|\\bempty\\b|\\bbuffering\\b|\\bdiscarding\\b|\\bdiscard\\b', 'iu', ['from']],
			[
				'\\bevent\\b|\\bchunk\\b|\\bline\\b|\\bpartial\\b|\\bflush\\b|\\bclear\\b|\\blimit\\b',
				'iu',
				['event'],
			],
			['\\bmode\\b|\\bstrict\\b|\\blenient\\b', 'iu', ['mode']],
		])
	})

	it('enumerates all 90 state-event-mode combinations and transitions', () => {
		const transitions = buildNDJSONTransitions()
		const scenarios = buildNDJSONScenarios()
		const cases = collectNDJSONCases()

		expect(transitions).toHaveLength(90)
		expect(new Set(transitions.map((item) => item.name)).size).toBe(90)
		expect(buildNDJSONScenarios('strict').map((scenario) => scenario.transition.name)).toEqual(
			transitions.filter((item) => item.mode === 'strict').map((item) => item.name),
		)
		expect(buildNDJSONScenarios('lenient').map((scenario) => scenario.transition.name)).toEqual(
			transitions.filter((item) => item.mode === 'lenient').map((item) => item.name),
		)
		expect(scenarios.map((scenario) => scenario.transition.name)).toEqual(
			transitions.map((item) => item.name),
		)
		expect(cases.map((entry) => entry.label)).toEqual(transitions.map((item) => item.name))
	})
})

describe('NDJSON scenario helpers', () => {
	it('selects arrange seeds, event chunks, post probes, and outcomes accurately', () => {
		expect(selectArrangeSeed('discarding', 'partial')).toContain('oversized')
		expect(selectArrangeSeed('buffering', 'nonRecord')).toBe('[1,')
		expect(selectArrangeSeed('buffering', 'flushRecord')).toBe('[1]')
		expect(selectArrangeSeed('buffering', 'flushSyntax')).toBe('{"broken":')
		expect(selectEventChunk('buffering', 'completeLF')).toBe('1}\n')
		expect(selectEventChunk('empty', 'overLimitPartial').length).toBeGreaterThan(24)
		const discardProbe = selectPostProbe('empty', 'overLimitPartial', 'discarding')
		expect(discardProbe.expected).toEqual([])
		expect(discardProbe.chunk.length).toBeGreaterThan(24)
		expect(discardProbe.chunk).not.toContain('\n')
		expect(selectPostProbe('buffering', 'completePartial', 'buffering').expected).toEqual([
			{ tail: 2 },
		])

		const strictParser = new NDJSONParser({ limit: 8 })
		expect(captureScenarioOutcome(() => strictParser.parse('{"a":1}\n'))).toEqual({
			output: 'records',
			code: 'absent',
		})
		expect(captureScenarioOutcome(() => strictParser.parse('not-json\n'))).toEqual({
			output: 'throws',
			code: 'syntax',
		})
		expect(captureScenarioOutcome(() => strictParser.parse('[1]\n'))).toEqual({
			output: 'throws',
			code: 'record',
		})
		expect(captureScenarioOutcome(() => strictParser.parse('{"oversized":1}\n'))).toEqual({
			output: 'throws',
			code: 'limit',
		})
		expect(() => captureScenarioOutcome(() => new NDJSONParser({ limit: 0 }).parse(''))).toThrow(
			/Unexpected OPTION error/,
		)
		expect(() =>
			captureScenarioOutcome(() => {
				throw new TypeError('host fault')
			}),
		).toThrow(TypeError)
	})

	it('arranges buffering and discarding state and verifies post-state probes', () => {
		const matrix = readNDJSONMatrix()
		const context = createNDJSONScenarioContext('strict', 0)

		context.arrange('buffering', 'completeLF')
		context.act('completeLF')
		context.assert('empty', matrix)

		expect(context.mode).toBe('strict')
		expect(context.output).toBe('records')
		expect(context.code).toBe('absent')

		const discardContext = createNDJSONScenarioContext('lenient', 1)
		discardContext.arrange('discarding', 'flushValid')
		discardContext.act('flushValid')
		discardContext.assert('empty', matrix)
		expect(discardContext.output).toBe('nothing')
		expect(discardContext.code).toBe('absent')
	})

	it('builds distinct planted fault copies containing orphan or sink rows', () => {
		const unreachable = buildNDJSONPlantedFault('unreachable_state')
		const sink = buildNDJSONPlantedFault('unintended_sink')

		expect(unreachable.rows.some((row) => row.id === 'ndjson-99')).toBe(true)
		expect(sink.rows.some((row) => row.id === 'ndjson-97')).toBe(true)
		expect(sink.rows.some((row) => row.id === 'ndjson-98')).toBe(true)
	})
})
