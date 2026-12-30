import { createReplay } from '../src/match.js'
import { failed } from '../src/trace.js'
import { el, button, codeBlock, copy, duration, icon, seconds } from './ui.js'
import { forkEditor } from './experiment.js'

function response(call) {
  return call.error || call.result
}

function probe(trace, index) {
  const call = trace.calls[index]
  const scope = { calls: trace.calls.slice(index).filter(item => item.name === call.name) }
  let replay = createReplay(scope)
  const input = el('textarea', 'probe-input')
  input.setAttribute('aria-label', 'Tool arguments')
  input.spellcheck = false
  input.value = JSON.stringify(call.args, null, 2)
  input.rows = Math.min(12, Math.max(4, input.value.split('\n').length))
  const result = el('div', 'probe-result')
  result.setAttribute('aria-live', 'polite')
  const run = () => {
    let args
    try {
      args = JSON.parse(input.value)
    } catch {
      result.replaceChildren(el('p', 'failure', 'Enter valid JSON to replay this call.'))
      return
    }
    const before = replay.remaining()
    const reply = replay.call(call.name, args)
    const hit = replay.remaining() < before
    const title = hit ? `Match ${scope.calls.length - replay.remaining()} · ${failed(reply) ? 'Recorded error' : 'Success'}` : 'No match'
    result.replaceChildren(codeBlock(title, response(reply)))
  }
  const reset = () => {
    input.value = JSON.stringify(call.args, null, 2)
    replay = createReplay(scope)
    result.replaceChildren()
  }
  input.onkeydown = e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') run() }
  return el('div', 'probe',
    el('p', 'description', 'Start at this call. Each run returns the next recording with matching arguments. No tools run.'),
    input,
    el('div', 'buttons', button('Run locally', 'accent', run, 'play'), button('Reset', 'subtle', reset, 'rewind')),
    result,
  )
}

export function detail(trace, index, view, repeats, select, onFork, profile) {
  const call = trace.calls[index]
  const broken = failed(call)
  const label = call.error ? 'RPC error' : broken ? 'Tool error' : 'Success'
  const heading = el('div', 'call-header',
    el('div', 'call-id', el('span', '', `CALL ${call.id.padStart(2, '0')}`), el('span', '', `${seconds(call.startMs)} → ${seconds(call.startMs + call.durationMs)}`)),
    el('h3', '', call.name),
    el('div', 'call-meta', el('span', broken ? 'badge failure' : 'badge good', icon(broken ? 'alert' : 'check'), label),
      el('span', '', icon('clock'), duration(call.durationMs))),
  )
  if (call.edited) heading.lastChild.append(el('span', 'edited', icon('fork'), 'Edited'))
  if (view === 'raw') return [heading, codeBlock('Tool call', call)]
  if (view === 'test') return [heading, probe(trace, index)]
  if (view === 'fork') return [heading, forkEditor(trace, call, onFork, profile)]

  const sections = [heading]
  const message = call.error?.message ?? call.result?.content.filter(c => c.type === 'text').map(c => c.text).join('\n')
  if (message) {
    sections.push(el('p', broken ? 'message error' : 'message',
      icon(broken ? 'alert' : 'check'), el('span', '', message.length > 1200 ? `${message.slice(0, 1200)}…` : message)))
  }
  if (repeats.length > 1) {
    const group = el('div', 'repeats', icon('retry'), 'Same arguments')
    for (const i of repeats) {
      const btn = button(`#${trace.calls[i].id}`, failed(trace.calls[i]) ? 'failure' : 'good', () => select(i))
      btn.disabled = i === index
      group.append(btn)
    }
    sections.push(group)
  }
  sections.push(codeBlock('Arguments', call.args))
  const structured = call.result?.structuredContent
  sections.push(codeBlock(call.error ? 'RPC error' : structured ? 'Structured result' : 'Result', structured ?? response(call)))
  const copyRepro = () => copy(JSON.stringify({ name: call.name, arguments: call.args }, null, 2))
  sections.push(button('Copy MCP call', 'subtle copy-call', copyRepro, 'copy'))
  return sections
}
