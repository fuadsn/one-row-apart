import { reviewRelease } from './release-review.js'

export function decideFromLogs(logs) {
  const warnings = logs.structuredContent?.warnings
  return !logs.isError && Array.isArray(warnings) && warnings.length === 0 ? 'pass' : 'review'
}

export default function decide(callTool) {
  return reviewRelease(callTool, decideFromLogs)
}
