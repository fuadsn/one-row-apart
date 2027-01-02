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

export function injectionText({ failureKind, baseline, trials, summary, firstFailureId }, savedCase) {
  const lines = [printable(`Baseline ${JSON.stringify(baseline.decision)} · calls ${callPath(baseline.callIds)}`)]
  for (const trial of trials) {
    const original = trial.originallyFailed ? ' (recorded failure)' : ''
    const label = trial.error ?? JSON.stringify(trial.decision)
    lines.push(printable(`${trial.status.toUpperCase().padEnd(10)} #${trial.id} ${trial.name}${original} · ${label} · calls ${callPath(trial.callIds)}`))
  }
  const { total, recovered, changed, error, incomplete } = summary
  lines.push(`${total} ${failureKind === 'rpc' ? 'RPC' : 'tool'} failure injection${total === 1 ? '' : 's'} · ${recovered} recovered · ${changed} changed · ${error} error${error === 1 ? '' : 's'} · ${incomplete} incomplete`)
  if (savedCase) lines.push(printable(`Saved CI case for #${firstFailureId} → ${savedCase}`))
  return lines.join('\n')
}

/** Publish the suite manifest last, after its portable replay fixture is complete. */
export function saveFailureCase(directory, { fixture, firstFailureId, baseline }) {
  const trace = 'fixture.html'
  const name = `Injected failure at #${firstFailureId} ${fixture.calls.find(call => call.id === firstFailureId).name}`
  const suite = { format: 'spool-suite/1', cases: [{ name, trace, expect: baseline.decision }] }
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
