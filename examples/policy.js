import fixture from './release.spool.json' with { type: 'json' }
import { evaluateRelease } from './release-logic.js'

export { releaseScenarios } from './release-logic.js'

// Bind the CLI example to trusted fixture requests. A report supplies only
// recorded answers. The browser can run the same logic entirely in memory.
const plan = fixture.calls.map(({ name, args }) => ({ name, args }))
export const releaseDecision = callTool => evaluateRelease(callTool, plan)
