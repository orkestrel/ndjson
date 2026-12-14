import {
	buildMatrixSubjects,
	executeScenarios,
	filterMatrixDistinct,
	renderMatrixFindings,
	scanMatrixCases,
	scanMatrixIdle,
	scanMatrixSilent,
} from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	buildNDJSONScenarios,
	collectNDJSONCases,
	createNDJSONScenarioContext,
	NDJSON_PARSER_EVENTS,
	NDJSON_PARSER_MODES,
	NDJSON_PARSER_STATES,
	readNDJSONMatrix,
} from '../../setupServer.js'

describe('NDJSONParser state-transition runtime parity', () => {
	it('reaches every rule row and verifies all 90 observed real-parser cases', () => {
		const matrix = readNDJSONMatrix()
		const subjects = buildMatrixSubjects({
			mode: NDJSON_PARSER_MODES,
			from: NDJSON_PARSER_STATES,
			event: NDJSON_PARSER_EVENTS,
		})
		const cases = filterMatrixDistinct(collectNDJSONCases())

		expect(renderMatrixFindings(scanMatrixIdle(matrix, subjects, 'today'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'to', 'today'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'output', 'today'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'code', 'today'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(matrix, cases, 'today'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(matrix, cases, 'ruled'))).toBe('')
	})

	it('drives all 90 StateScenario transitions sequentially through executeScenarios', async () => {
		const expectedNames = buildNDJSONScenarios().map((scenario) => scenario.transition.name)
		const batches = NDJSON_PARSER_MODES.map((mode) => ({
			mode,
			scenarios: buildNDJSONScenarios(mode),
		}))

		for (const batch of batches) {
			await executeScenarios(batch.scenarios, () => createNDJSONScenarioContext(batch.mode))
		}

		const runNames = batches.flatMap((batch) =>
			batch.scenarios.map((scenario) => scenario.transition.name),
		)
		expect(runNames).toEqual(expectedNames)
		expect(runNames).toHaveLength(90)
	})
})
