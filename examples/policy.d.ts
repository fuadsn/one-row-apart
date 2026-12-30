import type { CallTool, Outcome, Recording } from '../src/index.js'

export interface ReleaseDecision {
  decision: 'hold' | 'ready'
  reason: string
}

export interface ReleaseScenario {
  key: 'pin' | 'ci' | 'timeout'
  label: string
  id: string
  replacement: Outcome
}

export function releaseDecision(callTool: CallTool): Promise<ReleaseDecision>
export function releaseScenarios(trace: Recording): ReleaseScenario[]
export function isReleaseBaseline(trace: Recording): boolean
