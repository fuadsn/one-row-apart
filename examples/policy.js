import fixture from './release.spool.json' with { type: 'json' }
import { evaluateRelease, releaseKey, releaseScenarios as presets } from './release-logic.js'

// Bind the CLI example to trusted fixture requests. A report supplies only
// recorded answers. The browser can run the same logic entirely in memory.
const plan = fixture.calls.map(({ name, args }) => ({ name, args }))
const requestKey = releaseKey(fixture)
const baselineKey = releaseKey(fixture, true)
export const releaseScenarios = trace => releaseKey(trace) === requestKey ? presets(trace) : []
export const isReleaseBaseline = trace => releaseKey(trace, true) === baselineKey
export const releaseDecision = callTool => evaluateRelease(callTool, plan)
