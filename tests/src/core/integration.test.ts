import {
	appendMatrixConflict,
	buildMatrixSubjects,
	dropMatrixRow,
	executeScenarios,
	filterMatrixDistinct,
	renderMatrixFindings,
	replaceMatrixRow,
	replaceMatrixWhy,
	scanMatrix,
	scanMatrixCases,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	buildNDJSONPlantedFault,
	buildNDJSONScenarios,
	collectNDJSONCases,
	createNDJSONScenarioContext,
	NDJSON_PARSER_EVENTS,
	NDJSON_PARSER_MODES,
	NDJSON_PARSER_STATES,
	NDJSON_SPOKEN,
	readNDJSONMatrix,
} from '../../setupServer.js'

describe('NDJSONParser state-transition matrix proofs', () => {
	it('passes structural validation and has zero pairwise conflicts across ruled and today', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrix(matrix)

		expect(renderMatrixFindings(findings)).toBe('')
		expect(findings).toEqual([])
	})

	it('proves state-event completeness, determinism, reachability, and sink freedom', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrixTransitions(matrix, {
			states: [...NDJSON_PARSER_STATES],
			events: [...NDJSON_PARSER_EVENTS],
			initial: ['empty'],
			terminal: [],
			guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
			time: 'today',
		})

		expect(renderMatrixFindings(findings)).toBe('')
		expect(findings).toEqual([])
	})

	it('covers every declared state, event, and mode in condition columns', () => {
		const matrix = readNDJSONMatrix()
		const findings = [
			...scanMatrixUnlisted(matrix, 'from', [...NDJSON_PARSER_STATES]),
			...scanMatrixUnlisted(matrix, 'event', [...NDJSON_PARSER_EVENTS]),
			...scanMatrixUnlisted(matrix, 'mode', [...NDJSON_PARSER_MODES]),
		]

		expect(renderMatrixFindings(findings)).toBe('')
		expect(findings).toEqual([])
	})

	it('grounds every prose rationale in matching condition checks', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrixSpoken(matrix, NDJSON_SPOKEN)

		expect(renderMatrixFindings(findings)).toBe('')
		expect(findings).toEqual([])
	})

	it('reaches every rule row and verifies all 40 observed real-parser cases', () => {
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

	it('drives all 40 StateScenario transitions sequentially through executeScenarios', async () => {
		const scenarios = buildNDJSONScenarios()

		await executeScenarios(scenarios, (scenario) => {
			const mode = scenario.transition.name.startsWith('lenient:') ? 'lenient' : 'strict'
			return createNDJSONScenarioContext(mode)
		})

		expect(scenarios).toHaveLength(40)
	})
})

describe('NDJSON matrix planted negative controls', () => {
	it('catches a missing transition cell through scanMatrixTransitions', () => {
		const matrix = dropMatrixRow(readNDJSONMatrix(), 'ndjson-13')
		const findings = scanMatrixTransitions(matrix, {
			states: [...NDJSON_PARSER_STATES],
			events: [...NDJSON_PARSER_EVENTS],
			initial: ['empty'],
			terminal: [],
			guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
			time: 'today',
		})

		expect(findings.some((finding) => finding.detail.includes('missing transition cell'))).toBe(
			true,
		)
	})

	it('catches a planted nondeterministic transition conflict through scanMatrix and scanMatrixTransitions', () => {
		const matrix = appendMatrixConflict(readNDJSONMatrix(), 'ndjson-1', 'to', 'buffering')
		const staticFindings = scanMatrix(matrix)
		const transitionFindings = scanMatrixTransitions(matrix, {
			states: [...NDJSON_PARSER_STATES],
			events: [...NDJSON_PARSER_EVENTS],
			initial: ['empty'],
			terminal: [],
			guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
			time: 'today',
		})

		expect(staticFindings.some((finding) => finding.rule === 'conflict')).toBe(true)
		expect(
			transitionFindings.some((finding) => finding.detail.includes('conflicting transitions')),
		).toBe(true)
	})

	it('catches an unreachable state through scanMatrixTransitions', () => {
		const matrix = buildNDJSONPlantedFault('unreachable_state')
		const findings = scanMatrixTransitions(matrix, {
			states: [...NDJSON_PARSER_STATES, 'orphan'],
			events: [...NDJSON_PARSER_EVENTS],
			initial: ['empty'],
			terminal: [],
			guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
			time: 'today',
		})

		expect(
			findings.some((finding) => finding.detail.includes('state is unreachable from initial')),
		).toBe(true)
	})

	it('catches a reachable non-terminal sink state through scanMatrixTransitions', () => {
		const matrix = buildNDJSONPlantedFault('unintended_sink')
		const findings = scanMatrixTransitions(matrix, {
			states: [...NDJSON_PARSER_STATES, 'sink'],
			events: [...NDJSON_PARSER_EVENTS],
			initial: ['empty'],
			terminal: [],
			guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
			time: 'today',
		})

		expect(
			findings.some((finding) =>
				finding.detail.includes('reachable non-terminal state has no outgoing exit'),
			),
		).toBe(true)
	})

	it('catches an illegal exit from a declared terminal state through scanMatrixTransitions', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrixTransitions(matrix, {
			states: [...NDJSON_PARSER_STATES],
			events: [...NDJSON_PARSER_EVENTS],
			initial: ['empty'],
			terminal: ['buffering'],
			guards: NDJSON_PARSER_MODES.map((mode) => ({ mode })),
			time: 'today',
		})

		expect(
			findings.some((finding) => finding.detail.includes('terminal state transitions to')),
		).toBe(true)
	})

	it('catches a missing catalog entry through scanMatrixUnlisted', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrixUnlisted(matrix, 'event', [...NDJSON_PARSER_EVENTS, 'flush'])

		expect(findings).toEqual([
			{ id: 'flush', rule: 'column', detail: 'no row names it as a event' },
		])
	})

	it('catches ungrounded prose concepts through scanMatrixSpoken', () => {
		const matrix = replaceMatrixWhy(
			replaceMatrixRow(readNDJSONMatrix(), 'ndjson-13', (row) => ({
				...row,
				checks: row.checks.filter((check) => check.field !== 'mode'),
			})),
			'ndjson-13',
			'Mentions mode without checking mode.',
		)
		const findings = scanMatrixSpoken(matrix, NDJSON_SPOKEN)

		expect(
			findings.some((finding) => finding.id === 'ndjson-13' && finding.rule === 'condition'),
		).toBe(true)
	})
})
