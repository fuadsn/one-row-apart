import { explainRelease, passingReference, pinpointRelease } from '../examples/passing.js'
import { compareDialog } from './compare.js'
import { fieldDialog } from './evidence.js'
import { verdict } from './experiment.js'
import { modal } from './export.js'
import { $, button, el, icon, notify, quantity } from './ui.js'

function describeChange(original, replacement) {
  const before = original.result.structuredContent
  const after = replacement.result.structuredContent
  if ('tests' in after) return `${before.tests} → ${after.tests} tests`
  if ('capacity_percent' in after) return `${before.capacity_percent}% → ${after.capacity_percent}% capacity`
  if ('warnings' in after) return `${before.warnings.length} → ${after.warnings.length} warnings`
  if ('pinned' in after) return `Pin ${before.pinned} → ${after.pinned}`
  return `${original.result.isError ? 'Timeout' : before.status} → ${after.status}`
}

/** Show the actual runs, including any early exit or skipped retry. */
export async function explainDialog(trace, apply) {
  const reference = passingReference(trace)
  const report = await explainRelease(trace, { reference })
  if (!report.proof) throw new Error('Could not reproduce the reference decision.')
  const ids = report.sufficientIds.map(id => `#${id}`).join(' + ')
  const rows = el('tbody', '')
  const table = el('table', 'trials',
    el('thead', '', el('tr', '', ...['Tool call', 'Response change', 'Calls', 'Decision'].map(title => el('th', '', title)))),
    rows)
  for (const trial of report.trials) {
    const changes = trial.ids.map(id => {
      const i = trace.calls.findIndex(call => call.id === id)
      return { call: trace.calls[i], description: describeChange(trace.calls[i], reference.calls[i]) }
    })
    const name = el('th', '')
    name.scope = 'row'
    const description = el('td', 'trial-description')
    for (const { call, description: text } of changes) {
      name.append(el('div', '', el('span', '', `#${call.id}`), call.name))
      description.append(el('div', '', text))
    }
    rows.append(el('tr', trial.decision === report.after ? 'winner' : '',
      name, description, el('td', 'trial-count', String(trial.calls)), el('td', '', verdict(trial))))
  }
  const summary = el('div', 'explain-summary',
    verdict({ decision: report.before }), icon('arrow'), verdict({ decision: report.after }),
    el('span', '', `${quantity(report.changedIds.length, 'changed response')} · ${report.runs} local runs`))
  const showAll = button('Compare all changes', '', () => {
    compareDialog(trace, reference, 'Simulated passing release')
    $('close').focus()
  }, 'compare')
  const open = button('Open minimal fork', 'accent', () => {
    $('modal').close()
    apply(report.proof, report.sufficientIds[0])
  }, 'fork')
  const fields = button('Pinpoint fields', '', () => {
    pinpointDialog(trace, apply, report.proof).catch(error => notify(error.message))
  }, 'search')
  modal('What blocked the release?', summary,
    el('p', '', 'Spool compared this incident with a simulated passing run, then replayed the policy with each response changed in isolation.'),
    table,
    el('div', 'finding', icon('check'), el('div', '',
      el('strong', '', `Changing ${ids} alone was enough.`),
      el('p', '', 'A fresh replay confirmed the decision with every other response left intact.'))),
    el('div', 'buttons', showAll, fields, open))
  $('modal').classList.add('explanation')
}

export async function pinpointDialog(trace, apply, reference) {
  const report = await pinpointRelease(trace, { reference })
  if (!report.proof) throw new Error('The field search did not reach the target.')
  fieldDialog(report.proof, index => apply(report.proof, report.proof.calls[index].id), trace, report)
  $('close').focus()
}
