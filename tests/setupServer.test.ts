import { describe, expect, it } from 'vitest'
import {
	buildNDJSONPlantedFault,
	buildNDJSONScenarios,
	buildNDJSONSubjects,
	buildNDJSONTransitions,
	collectNDJSONCases,
	createNDJSONScenarioContext,
	NDJSON_PARSER_EVENTS,
	NDJSON_PARSER_MODES,
	NDJSON_PARSER_STATES,
	NDJSON_SPOKEN,
	readNDJSONMatrix,
	readNDJSONMatrixText,
} from './setupServer.js'

describe('NDJSON matrix loader and catalogs', () => {
	it('reads the ndjson matrix fixture with all 13 rows and zero parse findings', () => {
		const matrix = readNDJSONMatrix()

		expect(matrix.scope).toBe('ndjson')
		expect(matrix.findings).toEqual([])
		expect(matrix.rows).toHaveLength(13)
		expect(readNDJSONMatrixText()).toContain('# NDJSON')
	})

	it('declares parser states, events, modes, and spoken grounding pairs', () => {
		expect(NDJSON_PARSER_STATES).toEqual(['empty', 'buffering'])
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
			'clear',
		])
		expect(NDJSON_PARSER_MODES).toEqual(['strict', 'lenient'])
		expect(NDJSON_SPOKEN).toHaveLength(3)
	})

	it('enumerates all 40 state-event-mode combinations and transitions', () => {
		expect(buildNDJSONSubjects()).toHaveLength(40)
		expect(buildNDJSONTransitions()).toHaveLength(40)
		expect(buildNDJSONScenarios()).toHaveLength(40)
		expect(collectNDJSONCases()).toHaveLength(40)
	})
})

describe('NDJSONScenarioContext and planted faults', () => {
	it('arranges buffering state, executes an event, and verifies post-state behavior', () => {
		const matrix = readNDJSONMatrix()
		const context = createNDJSONScenarioContext('strict', 0)

		context.arrange('buffering', 'completeLF')
		context.act('completeLF')
		context.assert('empty', matrix)

		expect(context.mode).toBe('strict')
		expect(context.output).toBe('records')
		expect(context.code).toBe('absent')
	})

	it('builds distinct planted fault copies for negative controls', () => {
		expect(buildNDJSONPlantedFault('missing_cell').rows).toHaveLength(12)
		expect(buildNDJSONPlantedFault('conflict').rows).toHaveLength(14)
		expect(buildNDJSONPlantedFault('unreachable_state').rows).toHaveLength(14)
		expect(buildNDJSONPlantedFault('unintended_sink').rows).toHaveLength(15)
		expect(buildNDJSONPlantedFault('ungrounded_prose').rows).toHaveLength(14)
	})
})
