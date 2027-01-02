import { observeDecision } from './decision.js'
import { forkTrace } from './fork.js'
import { failed, validateOutcome, validateTrace } from './trace.js'

const defaultFailure = {
  result: { isError: true, content: [{ type: 'text', text: 'Injected tool failure.' }] },
}

function failureKind(failure) {
  const message = 'Supply a tool result with isError: true or a JSON-RPC error.'
  const keys = failure && typeof failure === 'object' && !Array.isArray(failure) ? Object.keys(failure) : []
  if (keys.length !== 1 || !(keys[0] === 'error' || (keys[0] === 'result' && failure.result?.isError === true))) {
    throw new Error(message)
  }
  validateOutcome(failure, message)
  return failure.error ? 'rpc' : 'tool'
}

function confirm(first, repeat) {
  if (first.decision !== repeat.decision || first.error !== repeat.error ||
      first.callIds.length !== repeat.callIds.length || first.callIds.some((id, i) => id !== repeat.callIds[i])) {
    throw new Error('Repeated replays disagreed. Supply a deterministic policy.')
  }
}

async function controlReplay(trace, policy, label) {
  const run = await observeDecision(trace, policy)
  if (run.error) throw new Error(`${label} replay failed. ${run.error}.`)
  confirm(run, await observeDecision(trace, policy))
  return run
}

async function replayFailure(fork, id, policy, control) {
  const run = await observeDecision(fork, policy)
  const target = control.callIds.indexOf(id)
  if (target < 0) {
    // Only the other policy consumed this attempt. This one must follow its clean path.
    confirm(control, run)
    return { ...run, status: 'unaffected' }
  }
  for (let i = 0; i <= target; i++) {
    if (control.callIds[i] !== run.callIds[i]) {
      throw new Error('The policy changed its path before the injected failure. Supply a deterministic policy.')
    }
  }
  return { ...run, status: run.status ?? (run.decision === control.decision ? 'recovered' : 'changed') }
}

/** Replace one baseline-consumed FIFO attempt per trial and confirm the first failing case. */
export async function injectFailures(trace, policy, { failure = defaultFailure, callId } = {}) {
  validateTrace(trace)
  if (typeof policy !== 'function') throw new TypeError('Supply a decision function.')
  const kind = failureKind(failure)
  const baseline = await controlReplay(trace, policy, 'Baseline')
  if (callId !== undefined && !baseline.callIds.includes(callId)) {
    throw new Error('The baseline policy did not consume the selected call ID.')
  }

  const calls = new Map(trace.calls.map(call => [call.id, call]))
  const trials = []
  const summary = { total: 0, recovered: 0, changed: 0, error: 0, incomplete: 0 }
  let fixture = null
  let firstFailureId = null
  for (const id of baseline.callIds) {
    if (callId !== undefined && callId !== id) continue
    const fork = forkTrace(trace, id, failure)
    const run = await replayFailure(fork, id, policy, baseline)
    const call = calls.get(id)
    trials.push({ id, name: call.name, originallyFailed: failed(call), ...run })
    summary.total++
    summary[run.status]++
    if (!fixture && (run.status === 'changed' || run.status === 'error')) {
      confirm(run, await observeDecision(fork, policy))
      fixture = fork
      firstFailureId = id
    }
  }
  return {
    format: 'spool-injection/1', failureKind: kind, ok: summary.total === summary.recovered,
    baseline, summary, trials, firstFailureId, fixture,
  }
}

function compareRecovery(before, after) {
  if (before === 'incomplete' || after === 'incomplete') return 'incomplete'
  const keptBefore = before === 'recovered' || before === 'unaffected'
  const keptAfter = after === 'recovered' || after === 'unaffected'
  if (keptBefore) return keptAfter ? 'preserved' : 'regressed'
  return keptAfter ? 'improved' : 'persistent'
}

/** Replay both policies on each identical faulted fixture, in recorded attempt order. */
export async function compareFailureRecovery(trace, baselinePolicy, candidatePolicy, { failure = defaultFailure, callId } = {}) {
  validateTrace(trace)
  if (typeof baselinePolicy !== 'function' || typeof candidatePolicy !== 'function') {
    throw new TypeError('Supply a decision function for each policy.')
  }
  const kind = failureKind(failure)
  const baseline = await controlReplay(trace, baselinePolicy, 'Baseline')
  const candidate = await controlReplay(trace, candidatePolicy, 'Candidate')
  const consumed = new Set([...baseline.callIds, ...candidate.callIds])
  if (callId !== undefined && !consumed.has(callId)) {
    throw new Error('Neither policy consumed the selected call ID.')
  }

  const trials = []
  const summary = { total: 0, preserved: 0, regressed: 0, improved: 0, persistent: 0, incomplete: 0 }
  let firstRegressionId = null
  let fixture = null
  for (const call of trace.calls) {
    const { id, name } = call
    if (!consumed.has(id) || (callId !== undefined && callId !== id)) continue
    const fork = forkTrace(trace, id, failure)
    const before = await replayFailure(fork, id, baselinePolicy, baseline)
    const after = await replayFailure(fork, id, candidatePolicy, candidate)
    const status = compareRecovery(before.status, after.status)
    trials.push({ id, name, originallyFailed: failed(call), status, baseline: before, candidate: after })
    summary.total++
    summary[status]++
    if (status === 'regressed' && !fixture) {
      confirm(before, await observeDecision(fork, baselinePolicy))
      confirm(after, await observeDecision(fork, candidatePolicy))
      firstRegressionId = id
      fixture = fork
    }
  }
  return {
    format: 'spool-recovery-comparison/1', failureKind: kind, ok: summary.regressed === 0 && summary.incomplete === 0,
    controlChanged: baseline.decision !== candidate.decision, baseline, candidate, summary, trials, firstRegressionId, fixture,
  }
}
