import { modal } from './export.js'
import { $, button, el, quantity } from './ui.js'

const outcomes = { baseline: 'Baseline', target: 'Target', other: 'Other' }

/** Show the saved decision trials and provide links to their winning calls. */
export function evidenceDialog(trace, select) {
  const evidence = trace.decisionEvidence
  const sufficient = evidence.trials.at(-1).indices
  const winners = el('div', 'evidence-winners')

  for (const index of sufficient) {
    const call = trace.calls[index]
    const inspect = button(`Inspect #${call.id}`, 'evidence-call', () => {
      $('modal').close()
      select(index)
    })
    inspect.title = call.name
    winners.append(inspect)
  }

  const rows = el('tbody', '')
  for (const [index, trial] of evidence.trials.entries()) {
    const calls = el('td', 'evidence-indices')
    for (const callIndex of trial.indices) {
      const call = trace.calls[callIndex]
      const line = el('div', 'evidence-call-name',
        el('span', 'evidence-id', `#${call.id}`),
        el('span', 'evidence-tool', call.name))
      calls.append(line)
    }
    const row = el('tr', index === evidence.trials.length - 1 ? 'winner' : '',
      el('th', '', String(index + 1)), calls,
      el('td', 'evidence-count', String(trial.calls)),
      el('td', 'evidence-outcome', outcomes[trial.outcome] ?? 'Other'))
    row.firstElementChild.scope = 'row'
    rows.append(row)
  }

  const table = el('table', 'evidence-trials',
    el('thead', '', el('tr', '',
      el('th', '', 'Trial'), el('th', '', 'Substituted responses'),
      el('th', '', 'Calls'), el('th', '', 'Outcome'))),
    rows)
  modal('Saved decision trials',
    el('p', 'evidence-note', 'The author saved these results. The viewer shows which trials matched the baseline or target without running the policy or revealing its decision labels.'),
    el('section', 'evidence-minimal',
      el('h3', '', 'Smallest sufficient change'),
      el('p', '', `Changing ${sufficient.length} of ${quantity(evidence.changed.length, 'response')} was enough to reach the target.`),
      winners),
    table,
    el('p', 'evidence-total', `${quantity(evidence.trials.length, 'saved trial')} · ${evidence.trials.length + 5} total runs`))
  $('modal').classList.add('evidence')
}
