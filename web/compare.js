import { compareTraces } from '../src/diff.js'
import { extendFixture } from '../src/extend.js'
import { failed } from '../src/trace.js'
import { $, button, codeBlock, duration, el, icon, quantity } from './ui.js'
import { download, modal } from './export.js'

const delta = ms => `${ms > 0 ? '+' : ''}${ms} ms`
const outcome = call => call.error ? { error: call.error } : { result: call.result }
const label = call => call ? `#${call.id} · ${failed(call) ? 'Error' : 'OK'} · ${duration(call.durationMs)}` : 'No call'

function changes(before, after) {
  const list = el('div', 'changes')
  const object = value => value && typeof value === 'object'
  const short = value => {
    const text = JSON.stringify(value)
    return text.length > 600 ? `${text.slice(0, 600)}…` : text
  }
  // JSON Pointer paths distinguish dots, slashes, arrays and missing properties.
  const walk = (left, right, path) => {
    if (left === right || list.childElementCount >= 40) return
    if (object(left) && object(right) && Array.isArray(left) === Array.isArray(right)) {
      const keys = new Set([...Object.keys(left), ...Object.keys(right)])
      for (const key of keys) {
        if (list.childElementCount >= 40) break
        const next = key.replaceAll('~', '~0').replaceAll('/', '~1')
        walk(Object.hasOwn(left, key) ? left[key] : undefined,
          Object.hasOwn(right, key) ? right[key] : undefined, `${path}/${next}`)
      }
      return
    }
    const field = el('div', 'change', el('code', 'change-path', path.slice(0, 250)))
    if (left !== undefined) field.append(el('pre', 'removed', `− ${short(left)}`))
    if (right !== undefined) field.append(el('pre', 'added', `+ ${short(right)}`))
    list.append(field)
  }
  walk({ args: before.args, ...outcome(before) }, { args: after.args, ...outcome(after) }, '')
  if (list.childElementCount === 40) list.append(el('p', 'description', 'Showing up to 40 changed fields.'))
  return list
}

function extensionDialog(base, incoming, target) {
  const back = button('Back to comparison', 'subtle', () => compareDialog(base, incoming, target, true))
  let report
  try {
    report = extendFixture(base, incoming)
  } catch (error) {
    modal('Extend fixture', el('p', '', error.message), el('div', 'buttons', back))
    back.focus()
    return
  }
  const { reused, added, addedTools, conflicts, fixture } = report
  const body = el('div', 'extension-preview')
  const mapping = row => `Run #${row.sourceId} → fixture #${row.fixtureId}`
  const item = (title, detail) => el('li', '', el('strong', '', title), el('span', '', detail))
  const changes = el('ul', 'extension-list')
  for (const row of added) changes.append(item(`Add ${row.name}`, mapping(row)))
  for (const name of addedTools) changes.append(item(`List ${name}`, 'Add recorded tool definition'))
  for (const row of conflicts) {
    const where = row.kind === 'outcome' ? mapping(row) : 'Tool definition'
    changes.append(item(`Conflict in ${row.name}`, `${where} · ${row.path || '(root)'}`))
  }
  body.append(el('p', 'description', `Incoming recording · ${target}`))
  if (changes.childElementCount) body.append(changes)
  if (reused.length) {
    const list = el('ul', 'extension-list')
    for (const row of reused) list.append(item(row.name, mapping(row)))
    body.append(el('details', '', el('summary', '', `Reused calls (${reused.length})`), list))
  }
  const actions = el('div', 'buttons', back)
  if (fixture) {
    body.append(el('p', '', `Replayed both paths from fresh queues. The fixture contains ${quantity(fixture.calls.length, 'call')}.`))
    actions.append(button('Save fixture HTML', 'accent', () => download(fixture, true, 'extended'), 'download'))
  } else {
    body.append(el('p', '', 'A single fixture cannot reproduce both recordings. Review the conflicting calls or tool definitions.'))
  }
  modal('Extend fixture', body, actions)
  actions.lastChild.focus()
}

export function compareDialog(before, after, target, allowExtension = false) {
  const { rows, summary } = compareTraces(before, after)
  const bulk = rows.length - summary.same
  const intro = el('div', 'diff-summary',
    el('strong', '', quantity(bulk, 'difference')), el('span', '', `${summary.same} unchanged`),
    el('span', '', `${delta(summary.elapsedDeltaMs)} elapsed`))
  const columns = el('div', 'diff-cols')
  const list = el('div', 'diff-list')
  const detail = el('div', 'diff-detail')
  let current
  function pick(row, btn) {
    const left = before.calls[row.before]
    const right = after.calls[row.after]
    current?.removeAttribute('aria-current')
    current = btn
    btn.setAttribute('aria-current', 'true')
    detail.replaceChildren(
      el('h3', '', (left ?? right).name),
      el('p', 'pair', label(left), icon('arrow'), label(right)),
    )
    if (left && right) {
      if (row.kind === 'same') detail.append(el('p', 'description', 'Arguments and responses are identical.'))
      else detail.append(changes(left, right))
    }
    const raw = el('details', 'diff-raw', el('summary', '', 'Inspect JSON'))
    // Large payloads only need syntax highlighting when opened.
    raw.ontoggle = () => {
      if (!raw.open || raw.childElementCount > 1) return
      if (left) raw.append(codeBlock('Before', left))
      if (right) raw.append(codeBlock('After', right))
    }
    raw.open = !left || !right
    detail.append(raw)
    detail.scrollTop = 0
  }
  let onlyChanges = bulk > 0
  const toggle = button('', 'small', () => { onlyChanges = !onlyChanges; render() })
  function render() {
    toggle.textContent = onlyChanges ? 'Show all' : 'Changes only'
    toggle.disabled = !bulk
    list.replaceChildren()
    for (const row of rows) {
      if (onlyChanges && row.kind === 'same') continue
      const call = before.calls[row.before] ?? after.calls[row.after]
      const btn = button('', 'diff-row', () => pick(row, btn))
      btn.append(
        el('span', 'diff-name', call.name),
        el('span', 'diff-meta', el('span', `diff-kind ${row.kind}`, row.kind),
          row.durationDeltaMs === null ? '' : delta(row.durationDeltaMs)),
      )
      list.append(btn)
    }
    if (list.firstChild) list.firstChild.click()
    else detail.replaceChildren(el('p', 'empty', 'Both traces are empty.'))
  }
  intro.append(toggle)
  if (allowExtension) {
    intro.append(button('Extend fixture', 'small', () => extensionDialog(before, after, target), 'calls'))
  }
  columns.append(list, detail)
  render()
  modal('Compare traces', el('div', 'diff-target', `Current recording → ${target}`), intro, columns)
  $('modal').classList.add('comparison')
}
