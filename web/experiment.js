import { releaseScenarios, simulateRelease } from '../examples/release-logic.js'
import { forkTrace } from '../src/fork.js'
import { $, el, button, icon, notify, quantity } from './ui.js'

function verdict({ decision }) {
  return el('span', `verdict ${decision}`, decision.toUpperCase())
}

export async function experiment(trace, original, actions) {
  const scenarios = releaseScenarios(trace)
  const fork = trace !== original
  const panel = $('experiment')
  panel.hidden = !fork && scenarios.length === 0
  panel.replaceChildren()
  if (panel.hidden) return

  const title = scenarios.length ? 'Release policy' : 'Local fork'
  const state = el('div', 'state', icon('fork'), el('strong', '', title))
  const controls = el('div', 'sim-controls')
  panel.append(state, controls)
  if (fork) {
    controls.append(button('View diff', 'small', actions.diff, 'compare'), button('Reset', 'subtle', actions.reset, 'rewind'))
  } else {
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
    if (fork) state.append(el('span', 'coverage', `${current.count}/${trace.calls.length} calls used`))
  } else {
    const changed = trace.calls.filter((call, i) => call !== original.calls[i]).length
    state.append(el('span', 'reason', `${quantity(changed, 'edited call')} · Timings are from the recording.`))
  }
}

export function forkEditor(trace, call, onFork) {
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
  const demo = releaseScenarios(trace).find(item => item.id === call.id)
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
