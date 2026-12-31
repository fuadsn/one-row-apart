import { forkTrace } from '../src/fork.js'
import { explainDecision } from '../src/explain.js'
import { pinpointDecision } from '../src/pinpoint.js'
import { evaluateRelease, releaseScenarios } from './release-logic.js'

const result = (text, structuredContent) => ({
  content: [{ type: 'text', text }],
  structuredContent,
})

/**
 * Build a hypothetical healthy release run from the complete synthetic demo.
 * @param {import('../src/index.js').Recording} trace
 * @returns {import('../src/index.js').Recording}
 */
export function passingReference(trace) {
  const scenarios = releaseScenarios(trace)
  if (!scenarios.length) return trace

  const response = index => trace.calls[index - 1]
  const buildId = response(2).args.build_id
  const region = response(3).args.region
  const logs = response(6).args
  const pin = scenarios.find(({ key }) => key === 'pin')

  let passing = forkTrace(trace, response(2).id, {
    result: result(`${buildId}: 436 tests passed with no failures.`, {
      build_id: buildId, status: 'passed', tests: 436, failures: 0,
    }),
  })
  passing = forkTrace(passing, response(3).id, {
    result: result(`${region}: healthy with 81% available capacity.`, {
      region, status: 'healthy', capacity_percent: 81,
    }),
  })
  passing = forkTrace(passing, response(4).id, {
    result: response(5).result,
  })
  passing = forkTrace(passing, response(6).id, {
    result: result(`${logs.build_id}: ${logs.limit} lines checked; no errors or cache warnings.`, {
      build_id: logs.build_id, lines: logs.limit, errors: 0, warnings: [],
    }),
  })
  return forkTrace(passing, pin.id, pin.replacement)
}

/** Only called for a verified copy of the public incident. */
export async function explainRelease(trace, { reference = passingReference(trace), ...options } = {}) {
  const decide = async call => (await evaluateRelease(call, trace.calls)).decision
  return explainDecision(trace, reference, decide, options)
}

/** Compare the incident with the synthetic target-pin fix used in the debugger. */
export async function pinpointRelease(trace, { reference, maxTrials } = {}) {
  if (!reference) {
    const pin = releaseScenarios(trace).find(scenario => scenario.key === 'pin')
    reference = forkTrace(trace, pin.id, pin.replacement)
  }
  const decide = async call => (await evaluateRelease(call, trace.calls)).decision
  return pinpointDecision(trace, reference, decide, { maxTrials })
}
