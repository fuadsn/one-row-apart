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

function fieldValue(call, path) {
  let value = call.error ? { error: call.error } : { result: call.result }
  if (path) {
    for (const part of path.slice(1).split('/')) value = value[part.replaceAll('~1', '/').replaceAll('~0', '~')]
  }
  const text = JSON.stringify(value)
  return text.length > 300 ? text.slice(0, 300) + '…' : text
}

/** The original is available during a live investigation. Reopened proofs only contain the fork. */
export function fieldDialog(trace, select, original, decision) {
  const { edits, candidates, trials } = trace.fieldEvidence
  const body = [el('p', 'evidence-note', original
    ? `${decision.before.toUpperCase()} → ${decision.after.toUpperCase()} on replay with ${edits.length} of ${quantity(candidates, 'field edit')}. Spool tested ${quantity(trials, 'combination')}.`
    : `The author reached the target with ${edits.length} of ${quantity(candidates, 'field edit')} in ${quantity(trials, 'trial')}.`)]
  for (const id of new Set(edits.map(edit => edit.id))) {
    const index = trace.calls.findIndex(call => call.id === id)
    const section = el('section', 'field-result', el('h3', '', `#${id} · ${trace.calls[index].name}`))
    for (const { path, op } of edits.filter(edit => edit.id === id)) {
      const row = el('div', 'change', el('code', 'change-path', `${op}  ${path || '(whole outcome)'}`))
      if (original && op !== 'add') row.append(el('pre', 'removed', '− ' + fieldValue(original.calls[index], path)))
      if (op !== 'remove') row.append(el('pre', 'added', '+ ' + fieldValue(trace.calls[index], path)))
      section.append(row)
    }
    section.append(button(original ? 'Open field fork' : `Inspect #${id}`, 'small', () => {
      $('modal').close()
      select(index)
    }, 'fork'))
    body.push(section)
  }
  modal('Smallest sufficient field edits', ...body)
  $('modal').classList.add('evidence')
}
