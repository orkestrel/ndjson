import {
	appendMatrixConflict,
	dropMatrixRow,
	renderMatrixFindings,
	replaceMatrixRow,
	replaceMatrixWhy,
	scanMatrix,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	buildNDJSONPlantedFault,
	NDJSON_PARSER_EVENTS,
	NDJSON_PARSER_MODES,
	NDJSON_PARSER_STATES,
	NDJSON_SPOKEN,
	NDJSON_TRANSITION_OPTIONS,
	readNDJSONMatrix,
} from './setupServer.js'

describe('NDJSONParser state-transition matrix tree proofs', () => {
	it('passes structural validation and has zero pairwise conflicts across ruled and today', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrix(matrix)

		expect(renderMatrixFindings(findings)).toBe('')
		expect(findings).toEqual([])
	})

	it('proves state-event completeness, determinism, reachability, and sink freedom', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrixTransitions(matrix, NDJSON_TRANSITION_OPTIONS)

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
})

describe('NDJSON matrix planted negative controls', () => {
	it('catches a missing transition cell through scanMatrixTransitions', () => {
		const matrix = dropMatrixRow(readNDJSONMatrix(), 'ndjson-33')
		const findings = scanMatrixTransitions(matrix, NDJSON_TRANSITION_OPTIONS)

		expect(findings.some((finding) => finding.detail.includes('missing transition cell'))).toBe(
			true,
		)
	})

	it('catches a planted nondeterministic transition conflict through scanMatrix and scanMatrixTransitions', () => {
		const matrix = appendMatrixConflict(readNDJSONMatrix(), 'ndjson-1', 'to', 'buffering')
		const staticFindings = scanMatrix(matrix)
		const transitionFindings = scanMatrixTransitions(matrix, NDJSON_TRANSITION_OPTIONS)

		expect(staticFindings.some((finding) => finding.rule === 'conflict')).toBe(true)
		expect(
			transitionFindings.some((finding) => finding.detail.includes('conflicting transitions')),
		).toBe(true)
	})

	it('catches an unreachable state through scanMatrixTransitions', () => {
		const matrix = buildNDJSONPlantedFault('unreachable_state')
		const findings = scanMatrixTransitions(matrix, {
			...NDJSON_TRANSITION_OPTIONS,
			states: [...NDJSON_PARSER_STATES, 'orphan'],
		})

		expect(
			findings.some((finding) => finding.detail.includes('state is unreachable from initial')),
		).toBe(true)
	})

	it('catches a reachable non-terminal sink state through scanMatrixTransitions', () => {
		const matrix = buildNDJSONPlantedFault('unintended_sink')
		const findings = scanMatrixTransitions(matrix, {
			...NDJSON_TRANSITION_OPTIONS,
			states: [...NDJSON_PARSER_STATES, 'sink'],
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
			...NDJSON_TRANSITION_OPTIONS,
			terminal: ['buffering'],
		})

		expect(
			findings.some((finding) => finding.detail.includes('terminal state transitions to')),
		).toBe(true)
	})

	it('catches a missing catalog entry through scanMatrixUnlisted', () => {
		const matrix = readNDJSONMatrix()
		const findings = scanMatrixUnlisted(matrix, 'event', [...NDJSON_PARSER_EVENTS, 'unlistedEvent'])

		expect(findings).toEqual([
			{ id: 'unlistedEvent', rule: 'column', detail: 'no row names it as a event' },
		])
	})

	it('catches ungrounded prose concepts through scanMatrixSpoken', () => {
		const matrix = replaceMatrixWhy(
			replaceMatrixRow(readNDJSONMatrix(), 'ndjson-33', (row) => ({
				...row,
				checks: row.checks.filter((check) => check.field !== 'mode'),
			})),
			'ndjson-33',
			'Mentions mode without checking mode.',
		)
		const findings = scanMatrixSpoken(matrix, NDJSON_SPOKEN)

		expect(
			findings.some((finding) => finding.id === 'ndjson-33' && finding.rule === 'condition'),
		).toBe(true)
	})
})
