import {
  trial, explainDecision, pinpointDecision, runDecisionSuite, readTrace, parseTrace, validateTrace, isolate, forkTrace,
  createReplay, diagnoseReplay, extendFixture, injectFailures, compareFailureRecovery, compareTraces, toOtlp,
  type Recording, type ToolResult,
} from 'spool-mcp'
import { releaseDecision, releaseScenarios } from 'spool-mcp/policy'

async function consumer(path: string): Promise<void> {
  const recording: Recording = readTrace(path)
  const parsed = parseTrace(JSON.stringify(recording))
  const checked = validateTrace(parsed)
  const call = checked.calls[0]
  if (!call) return
  const result: ToolResult = { content: [{ type: 'text', text: 'ok' }] }
  const fork = forkTrace(checked, call.id, { result })
  const replay = createReplay(fork)
  const outcome = replay.call(call.name, call.args, miss => console.log(miss.requestNumber, miss.closest?.remainingIds))
  if (outcome.error) console.log(outcome.error.message)
  const diagnosis = diagnoseReplay(checked, [{ name: call.name, arguments: call.args }])
  if (diagnosis.firstMismatch) console.log(diagnosis.firstMismatch.reason, diagnosis.firstMismatch.closest?.differences)
  console.log(diagnoseReplay(checked, fork).matchedIds)
  const extension = extendFixture(checked, fork)
  if (extension.status === 'conflict') console.log(extension.conflicts.map(conflict => conflict.path))
  else console.log(extension.fixture.calls.length, extension.added.map(call => call.fixtureId))
  const diff = compareTraces(isolate(checked, call), fork)
  console.log(diff.summary.changed, toOtlp(fork).resourceSpans, releaseScenarios(fork))
  const run = await trial(path, releaseDecision)
  const decision: 'hold' | 'ready' = run.decision.decision
  const evidence = await explainDecision(checked, fork, async call => (await releaseDecision(call)).decision)
  const target: 'hold' | 'ready' = evidence.after
  if (evidence.status === 'found') {
    const saved: 'baseline' | 'target' | 'other' = evidence.proof.decisionEvidence.trials[0].outcome
    console.log(evidence.proof.calls, target, saved)
  }
  const fields = await pinpointDecision(checked, fork, async call => (await releaseDecision(call)).decision)
  if (fields.status === 'found') {
    const edit = fields.proof.fieldEvidence.edits[0]
    const label: 'hold' | 'ready' = fields.trials[0].decision
    console.log(edit.path, edit.op, label)
  }
  const suite = await runDecisionSuite('cases.json', async call => (await releaseDecision(call)).decision)
  for (const row of suite.cases) {
    if (row.status === 'regressed') console.log(row.expect, row.baseline.decision, row.candidate.decision, row.candidate.callIds)
  }
  const injection = await injectFailures(checked, async call => (await releaseDecision(call)).decision, {
    failure: { error: { code: -32001, message: 'Timeout' } }, callId: '2',
  })
  for (const row of injection.trials) {
    if (row.status === 'changed') console.log(injection.baseline.decision, row.decision, row.callIds)
  }
  if (injection.firstFailureId !== null) console.log(injection.fixture.calls)
  const comparison = await compareFailureRecovery(checked, () => false, async call => (await call('gate')).isError === true)
  for (const row of comparison.trials) {
    if (row.candidate.status === 'unaffected') console.log(row.candidate.decision)
    if (row.baseline.status === 'incomplete') console.log(row.baseline.error)
  }
  if (comparison.firstRegressionId !== null) console.log(comparison.fixture.calls, comparison.summary.regressed)
  // @ts-expect-error The injected result must carry the tool failure flag.
  await injectFailures(checked, () => 0, { failure: { result: { content: [] } } })
  // @ts-expect-error Suite expectations and decisions are scalar labels.
  await runDecisionSuite('cases.json', releaseDecision)
  // @ts-expect-error A decision label must be a scalar.
  await explainDecision(checked, fork, releaseDecision)
  const custom = await trial(path, async callTool => {
    await callTool('lookup', { id: 1 })
    return 42
  })
  const value: number = custom.decision
  console.log(decision, value, replay.remaining())
  // @ts-expect-error Replacement must contain exactly one outcome.
  forkTrace(checked, call.id, { result, error: { code: 1, message: 'bad' } })
}

void consumer
