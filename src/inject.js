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

/** Replace one baseline-consumed FIFO attempt per trial and confirm the first failing case. */
export async function injectFailures(trace, policy, { failure = defaultFailure, callId } = {}) {
  validateTrace(trace)
  if (typeof policy !== 'function') throw new TypeError('Supply a decision function.')
  const kind = failureKind(failure)
  const baseline = await observeDecision(trace, policy)
  if (baseline.error) throw new Error(`Baseline replay failed. ${baseline.error}.`)
  confirm(baseline, await observeDecision(trace, policy))
  if (callId !== undefined && !baseline.callIds.includes(callId)) {
    throw new Error('The baseline policy did not consume the selected call ID.')
  }

  const calls = new Map(trace.calls.map(call => [call.id, call]))
  const trials = []
  const summary = { total: 0, recovered: 0, changed: 0, error: 0, incomplete: 0 }
  let fixture = null
  let firstFailureId = null
  for (const [i, id] of baseline.callIds.entries()) {
    if (callId !== undefined && callId !== id) continue
    const fork = forkTrace(trace, id, failure)
    const run = await observeDecision(fork, policy)
    // The policy cannot react to a response before consuming it.
    if (baseline.callIds.slice(0, i + 1).some((expected, j) => run.callIds[j] !== expected)) {
      throw new Error('The policy changed its path before the injected failure. Supply a deterministic policy.')
    }
    const status = run.status ?? (run.decision === baseline.decision ? 'recovered' : 'changed')
    const call = calls.get(id)
    trials.push({ id, name: call.name, originallyFailed: failed(call), ...run, status })
    summary.total++
    summary[status]++
    if (!fixture && (status === 'changed' || status === 'error')) {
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
