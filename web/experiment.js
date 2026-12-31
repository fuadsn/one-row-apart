import { releaseKey, releaseScenarios, simulateRelease } from '../examples/release-logic.js'
import { forkTrace } from '../src/fork.js'
import { $, el, button, icon, notify, quantity } from './ui.js'

// The digest identifies our built-in example without bundling its payloads
// in single-call reports. Other recordings get the general debugger only.
export async function releaseProfile(trace) {
  if (!crypto.subtle || !releaseScenarios(trace).length) return null
  async function fingerprint(full) {
    const bytes = new TextEncoder().encode(releaseKey(trace, full))
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  }
  if (await fingerprint(false) !== SPOOL_DEMO_PLAN) return null
  return await fingerprint(true) === SPOOL_DEMO_BASELINE ? 'baseline' : 'variant'
}

export function verdict({ decision }) {
  return el('span', `verdict ${decision}`, decision.toUpperCase())
}

export async function experiment(trace, original, profile, actions) {
  const scenarios = profile ? releaseScenarios(trace) : []
  const fork = trace !== original
  const evidence = trace.decisionEvidence ?? trace.fieldEvidence
  const panel = $('experiment')
  panel.hidden = !fork && !evidence && scenarios.length === 0
  panel.replaceChildren()
  if (panel.hidden) return

  const title = scenarios.length ? 'Release policy' : evidence ? 'Saved decision' : 'Local fork'
  const state = el('div', 'state', icon('fork'), el('strong', '', title))
  const controls = el('div', 'sim-controls')
  panel.append(state, controls)
  if (evidence) {
    controls.append(button(trace.fieldEvidence ? 'View field edits' : 'View trials', 'small simulate', actions.evidence, 'search'))
  }
  if (fork) {
    controls.append(button('View diff', 'small', actions.diff, 'compare'), button('Reset', 'subtle', actions.reset, 'rewind'))
  } else if (scenarios.length) {
    const select = el('select', 'scenario')
    select.setAttribute('aria-label', 'Simulation scenario')
    for (const label of ['Update target pin', 'Fail the build', 'Repeat timeout']) select.append(el('option', '', label))
    const run = button('Simulate', 'small simulate', () => {
      const { id, replacement } = scenarios[select.selectedIndex]
      try {
        actions.apply(forkTrace(trace, id, replacement), id)
      } catch (error) {
        notify(error.message)
      }
    }, 'play')
    run.title = 'Change one result and rerun the release policy offline'
    controls.append(select, run)
  }
  if (scenarios.length) {
    const current = await simulateRelease(trace)
    if (fork) state.append(verdict(await simulateRelease(original)), icon('arrow'))
    state.append(verdict(current), el('span', 'reason', current.reason))
    if (profile === 'baseline' && !fork) {
      const explain = button('Find blocker', 'subtle explain', actions.explain, 'search')
      explain.title = 'Test five changes from a simulated passing run'
      state.append(explain)
    }
    if (fork) state.append(el('span', 'coverage', `${current.count}/${trace.calls.length} calls used`))
  } else if (trace.fieldEvidence) {
    const { edits, trials } = trace.fieldEvidence
    state.append(el('span', 'reason', `${quantity(trials, 'trial')} · Target reached with ${quantity(edits.length, 'field edit')}`))
  } else if (evidence) {
    const n = evidence.trials.at(-1).indices.length
    state.append(el('span', 'reason', `${quantity(evidence.trials.length, 'trial')} · Target reached with ${quantity(n, 'substitution')}`))
  } else {
    const changed = trace.calls.filter((call, i) => call !== original.calls[i]).length
    state.append(el('span', 'reason', `${quantity(changed, 'edited call')} · Timings are from the recording.`))
  }
}

export function forkEditor(trace, call, onFork, profile) {
  const initial = call.error ? { error: call.error } : { result: call.result }
  const input = el('textarea', 'probe-input')
  input.setAttribute('aria-label', 'Replacement outcome')
  input.spellcheck = false
  input.rows = 11
  const error = el('p', 'failure')
  error.setAttribute('role', 'alert')
  const fill = data => {
    input.value = JSON.stringify(data, null, 2)
    error.textContent = ''
  }
  fill(initial)
  const presets = el('div', 'presets')
  const demo = profile && releaseScenarios(trace).find(item => item.id === call.id)
  if (demo) presets.append(button(demo.label, '', () => fill(demo.replacement)))
  presets.append(
    button('Success', '', () => fill({ result: { content: [{ type: 'text', text: 'OK' }] } })),
    button('Timeout', '', () => fill({ error: { code: -32001, message: 'Request timed out' } })),
  )
  const apply = () => {
    try {
      const changed = forkTrace(trace, call.id, JSON.parse(input.value))
      onFork(changed, call.id)
    } catch (err) {
      error.textContent = err instanceof SyntaxError ? 'Enter valid JSON containing a result or an error.' : err.message
    }
  }
  return el('div', 'probe',
    el('p', 'description', 'Replace this response in a local copy. The original stays intact. Export the fork to test your own agent.'),
    presets, input, error,
    el('div', 'buttons', button('Apply fork', 'accent', apply, 'fork'), button('Reset editor', 'subtle', () => fill(initial), 'rewind')),
  )
}
