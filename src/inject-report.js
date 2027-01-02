import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createWriter } from './files.js'
import { callPath, printable } from './suite-report.js'

// A full sweep can contain 2,000 paths of 2,000 IDs each. Stream one trial at a time.
export function* injectionJson({ trials, ...report }, savedCase) {
  yield '{\n'
  for (const [key, value] of Object.entries({ ...report, savedCase })) {
    yield `  ${JSON.stringify(key)}: ${JSON.stringify(value)},\n`
  }
  yield '  "trials": ['
  for (const [index, row] of trials.entries()) {
    yield (index ? ',\n    ' : '\n    ') + JSON.stringify(row)
  }
  yield '\n  ]\n}\n'
}

function describeRun(run) {
  return `${run.error ?? JSON.stringify(run.decision)} · calls ${callPath(run.callIds)}`
}

function describeCall(trial) {
  return `#${trial.id} ${trial.name}${trial.originallyFailed ? ' (recorded failure)' : ''}`
}

export function injectionText({ failureKind, baseline, trials, summary, firstFailureId }, savedCase) {
  const lines = [printable(`Baseline ${describeRun(baseline)}`)]
  for (const trial of trials) {
    lines.push(printable(`${trial.status.toUpperCase().padEnd(10)} ${describeCall(trial)} · ${describeRun(trial)}`))
  }
  const { total, recovered, changed, error, incomplete } = summary
  lines.push(`${total} ${failureKind === 'rpc' ? 'RPC' : 'tool'} failure injection${total === 1 ? '' : 's'} · ${recovered} recovered · ${changed} changed · ${error} error${error === 1 ? '' : 's'} · ${incomplete} incomplete`)
  if (savedCase) lines.push(printable(`Saved CI case for #${firstFailureId} → ${savedCase}`))
  return lines.join('\n')
}

export function recoveryComparisonText({ controlChanged, baseline, candidate, failureKind, trials, summary, firstRegressionId }, savedCase) {
  const lines = [
    printable(`Baseline control  ${describeRun(baseline)}`),
    printable(`Candidate control ${describeRun(candidate)}`),
  ]
  if (controlChanged) lines.push('Control decisions differ. Recovery is measured against each policy’s own control.')
  for (const trial of trials) {
    lines.push(printable(`${trial.status.toUpperCase().padEnd(10)} ${describeCall(trial)}`))
    for (const side of ['baseline', 'candidate']) {
      const run = trial[side]
      lines.push(printable(`           ${side} ${run.status} ${describeRun(run)}`))
    }
  }
  const { total, preserved, regressed, improved, persistent, incomplete } = summary
  lines.push(`${total} ${failureKind === 'rpc' ? 'RPC' : 'tool'} failure injection${total === 1 ? '' : 's'} · ${preserved} preserved · ${regressed} regressed · ${improved} improved · ${persistent} persistent · ${incomplete} incomplete`)
  if (savedCase) lines.push(printable(`Saved CI case for regression at #${firstRegressionId} → ${savedCase}`))
  return lines.join('\n')
}

/** Publish the suite manifest last, after its portable replay fixture is complete. */
export function saveFailureCase(directory, { fixture, firstFailureId, firstRegressionId, baseline, candidate }) {
  const callId = firstRegressionId ?? firstFailureId
  const trace = 'fixture.html'
  const name = `Injected failure at #${callId} ${fixture.calls.find(call => call.id === callId).name}`
  const entry = { name, trace, expect: candidate?.decision ?? baseline.decision }
  if (baseline.decision !== entry.expect) entry.baselineExpect = baseline.decision
  const suite = { format: 'spool-suite/1', cases: [entry] }
  const manifest = join(directory, 'suite.json')
  const pending = join(directory, '.suite.tmp')
  mkdirSync(directory, { mode: 0o700 })
  try {
    const writer = createWriter(join(directory, trace))
    try {
      writer.save(fixture)
    } finally {
      writer.close()
    }
    writeFileSync(pending, JSON.stringify(suite, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(pending, manifest)
    return manifest
  } catch (error) {
    // mkdirSync exclusively reserved this case directory for this export.
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}
