// Keep a case on one terminal line even when a label or recorded ID contains controls.
export const printable = value => value.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,
  char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))

export function callPath(ids) {
  if (!ids.length) return '(none)'
  const display = ids.length <= 8 ? ids : [...ids.slice(0, 4), null, ...ids.slice(-3)]
  return display.map(id => id === null ? `…(${ids.length - 7} more)…` : `#${id}`).join(' ')
}

function describe(row) {
  const decisions = [`expected ${JSON.stringify(row.expect)}`]
  if (row.baseline && row.baselineExpect !== undefined) decisions.push(`baseline expected ${JSON.stringify(row.baselineExpect)}`)
  const replay = [row.trace]
  if (row.error) decisions.push(row.error)
  for (const side of ['baseline', 'candidate']) {
    const run = row[side]
    if (!run) continue
    decisions.push(`${side} ${run.error ?? JSON.stringify(run.decision)}`)
    replay.push(`${side} calls ${callPath(run.callIds)}`)
  }
  return { decisions: printable(decisions.join(' · ')), replay: printable(replay.join(' · ')) }
}

export function suiteText({ summary, cases }) {
  const lines = []
  for (const row of cases) {
    const { decisions, replay } = describe(row)
    lines.push(`${row.status.toUpperCase().padEnd(10)}${printable(row.name)} · ${decisions}`, `          ${replay}`)
  }
  const { total, passed, regressed, fixed, failed, error } = summary
  lines.push(`${total} case${total === 1 ? '' : 's'} · ${passed} passed · ${regressed} regressed · ${fixed} fixed · ${failed} failed · ${error} error${error === 1 ? '' : 's'}`)
  return lines.join('\n')
}

function xml(value) {
  return printable(value).toWellFormed().replace(/[\ufffe\uffff]/g, '\ufffd')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

/** A failing assertion and an incomplete replay have distinct JUnit outcomes. */
export function suiteJUnit({ summary, cases }) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="Spool decisions" tests="${summary.total}" failures="${summary.regressed + summary.failed}" errors="${summary.error}">`]
  for (const row of cases) {
    const { decisions, replay } = describe(row)
    lines.push(`  <testcase classname="spool.decisions" name="${xml(row.name)}" file="${xml(row.trace)}">`)
    if (row.status === 'passed' || row.status === 'fixed') {
      lines.push(`    <system-out>${xml(decisions)}\n${xml(replay)}</system-out>`)
    } else {
      const tag = row.status === 'error' ? 'error' : 'failure'
      lines.push(`    <${tag} type="${row.status}" message="${xml(decisions)}">${xml(replay)}</${tag}>`)
    }
    lines.push('  </testcase>')
  }
  return [...lines, '</testsuite>'].join('\n')
}
