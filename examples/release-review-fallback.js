import buildGate from './build-gate.js'
import { decideFromLogs } from './release-review-fixed.js'
import { reviewRelease } from './release-review.js'

// This version checks unreadable logs, but trusts a green build if the dependency retry fails.
export default function decide(callTool) {
  return reviewRelease(callTool, decideFromLogs, buildGate)
}
