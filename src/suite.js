import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDecisionLabel, observeDecision } from './decision.js'
import { readText, readTrace } from './files.js'
import { MAX_BYTES } from './trace.js'

function readCases(file) {
  const text = readText(file, MAX_BYTES)
  let suite
  try {
    suite = JSON.parse(text.trim())
  } catch {
    throw new Error('Could not read suite JSON.')
  }
  if (suite?.format !== 'spool-suite/1' || !Array.isArray(suite.cases) || !suite.cases.length) {
    throw new Error('Expected a spool-suite/1 manifest with a nonempty cases array.')
  }

  const names = new Set()
  for (const [index, entry] of suite.cases.entries()) {
    const at = `Suite case ${index + 1}`
    if (typeof entry?.name !== 'string' || !entry.name.trim() || names.has(entry.name)) {
      throw new Error(`${at} needs a unique, nonblank name.`)
    }
    if (typeof entry.trace !== 'string' || !entry.trace.trim() || entry.trace.includes('\0')) {
      throw new Error(`${at} needs a local trace path.`)
    }
    if (!isDecisionLabel(entry.expect)) {
      throw new Error(`${at} needs an expect label (a nonblank string up to 128 characters, finite number or boolean).`)
    }
    if (Object.hasOwn(entry, 'baselineExpect') && !isDecisionLabel(entry.baselineExpect)) {
      throw new Error(`${at} has an invalid baselineExpect decision label.`)
    }
    names.add(entry.name)
  }
  return suite.cases
}

async function evaluate(trace, policy) {
  // Suite reports carry the verdict on the case and only the outcome and IDs on each policy.
  const { status, ...run } = await observeDecision(trace, policy)
  return run
}

function verdict({ expect, baselineExpect = expect, candidate, baseline }) {
  if (candidate.error || baseline?.error) return 'error'
  if (candidate.decision === expect) {
    return baseline && baseline.decision !== baselineExpect ? 'fixed' : 'passed'
  }
  return baseline && baseline.decision === baselineExpect ? 'regressed' : 'failed'
}

/** Run each selected policy on the same fixture with independent replay queues. */
export async function runDecisionSuite(path, policy, { baseline } = {}) {
  if (typeof policy !== 'function' || (baseline !== undefined && typeof baseline !== 'function')) {
    throw new TypeError('Supply a decision function for each selected policy.')
  }
  const file = path instanceof URL ? fileURLToPath(path) : resolve(path)
  const directory = dirname(file)
  const entries = readCases(file)
  const cases = []
  const summary = { total: entries.length, passed: 0, regressed: 0, fixed: 0, failed: 0, error: 0 }
  for (const { name, trace: fixture, expect, baselineExpect } of entries) {
    const row = { name, trace: fixture, expect }
    if (baselineExpect !== undefined) row.baselineExpect = baselineExpect
    let trace
    try {
      trace = readTrace(resolve(directory, fixture))
    } catch (error) {
      row.status = 'error'
      row.error = error.code ? `Cannot read recording (${error.code}).` : error.message
    }
    if (trace) {
      if (baseline) row.baseline = await evaluate(trace, baseline)
      row.candidate = await evaluate(trace, policy)
      row.status = verdict(row)
    }
    cases.push(row)
    summary[row.status]++
  }
  return { format: 'spool-suite-report/1', ok: summary.passed + summary.fixed === summary.total, summary, cases }
}
