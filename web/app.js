import { canonicalJson } from '../src/match.js'
import { elapsed, failed, MAX_REPORT_BYTES, parseTrace } from '../src/trace.js'
import { $, button, duration, el, icon, notify, quantity, seconds } from './ui.js'
import { detail } from './detail.js'
import { connectDialog, exportDialog, privacyDialog, recordDialog } from './export.js'
import { experiment, releaseProfile } from './experiment.js'
import { explainDialog, pinpointDialog } from './explanation.js'
import { evidenceDialog, fieldDialog } from './evidence.js'
import { compareDialog } from './compare.js'

let trace, original, total, selected, visible, rows, groups
let profile, openSequence = 0
let errorsOnly = false
let view = 'details'
let frame = 0
let rate = 1
const tabs = document.querySelectorAll('[data-view]')
const player = $('timeline')
const clock = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric',
  minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short',
})

function renderRow(call, index, repeat, concurrent) {
  const broken = failed(call)
  const row = button('', `columns event${broken ? ' failed' : ''}`, () => select(index))
  const status = el('span', 'status', icon(broken ? 'close' : 'check'))
  const name = el('span', 'tool-name', call.name)
  name.title = call.name
  const label = el('span', 'tool', el('span', 'number', call.id.padStart(2, '0')), status, name)
  if (repeat || call.edited) {
    const badge = el('span', 'retry', icon(call.edited ? 'fork' : 'retry'))
    badge.title = call.edited ? 'Edited outcome' : 'Repeated call with the same arguments'
    label.append(badge)
  }
  const bar = el('span', `bar ${repeat ? 'attempt' : concurrent ? 'parallel' : ''}`)
  const lane = el('span', 'lane', bar)
  bar.style.left = `${Math.min(99.5, call.startMs / total * 100)}%`
  bar.style.width = `${call.durationMs / total * 100}%`
  bar.title = `${call.startMs}–${call.startMs + call.durationMs} ms${repeat ? ' · repeated input' : concurrent ? ' · parallel call' : ''}`
  row.setAttribute('aria-description', `Call ${call.id}, ${broken ? 'error' : 'success'}${call.edited ? ', edited' : ''}`)
  row.append(label, lane, el('span', 'duration', duration(call.durationMs)))
  return row
}

function pick(index, scroll = false) {
  if (index === selected) return
  rows[selected]?.setAttribute('aria-current', 'false')
  selected = index
  const row = rows[index]
  if (row) {
    row.setAttribute('aria-current', 'true')
    if (scroll) {
      const list = $('rows')
      if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = row.offsetTop - list.clientHeight / 2
      }
    }
  }
  renderDetails()
}

function renderDetails() {
  const i = visible.indexOf(selected)
  $('prev').disabled = i <= 0
  $('next').disabled = i < 0 || i >= visible.length - 1
  const nodes = i === -1 ? [el('div', 'empty', 'Select a tool call to see its details.')]
    : detail(trace, selected, view, groups[selected], select, applyFork, profile)
  $('detail').replaceChildren(...nodes)
  $('detail').scrollTop = 0
}

function seek(ms, positionSelection = true) {
  player.value = String(ms)
  $('current').textContent = seconds(ms)
  const pc = `${ms / total * 100}%`
  player.style.setProperty('--position', pc)
  $('rows').style.setProperty('--position', pc)
  if (positionSelection) {
    const i = visible.findLast(index => trace.calls[index].startMs <= ms)
    pick(i ?? visible[0], true)
  }
}

function pause() {
  cancelAnimationFrame(frame)
  frame = 0
  $('play').replaceChildren(icon('play'))
  $('play').setAttribute('aria-label', 'Play timeline')
  $('play').title = 'Play timeline (Space)'
  $('rows').classList.remove('playing')
}

function select(index) {
  pause()
  if (!visible.includes(index)) {
    $('filter').value = ''
    errorsOnly = false
    filter()
  }
  pick(index, true)
  if (index === undefined) return
  const call = trace.calls[index]
  seek(call.startMs + call.durationMs, false)
  if (matchMedia('(max-width: 840px)').matches) {
    $('detail').closest('.pane').scrollIntoView({ block: 'nearest' })
  }
}

function play() {
  if (frame) return pause()
  if (!visible.length) return
  if (view !== 'details') switchView('details')
  const offset = +player.value >= total ? 0 : +player.value
  const start = performance.now()
  $('play').replaceChildren(icon('pause'))
  $('play').setAttribute('aria-label', 'Pause timeline')
  $('play').title = 'Pause timeline (Space)'
  $('rows').classList.add('playing')
  const tick = now => {
    const ms = Math.min(total, offset + Math.max(0, Math.round((now - start) * rate)))
    seek(ms)
    if (ms < total) frame = requestAnimationFrame(tick)
    else pause()
  }
  frame = requestAnimationFrame(tick)
}

function move(direction) {
  const i = visible.indexOf(selected) + direction
  if (i < 0 || i >= visible.length) return
  pause()
  const index = visible[i]
  pick(index, true)
  seek(trace.calls[index].startMs, false)
}

function filter(preferred = selected) {
  pause()
  const query = $('filter').value.toLowerCase().trim()
  visible = []
  trace.calls.forEach((call, index) => {
    if (errorsOnly && !failed(call)) return
    if (query && !call.name.toLowerCase().includes(query)) return
    visible.push(index)
  })
  $('errors').setAttribute('aria-pressed', String(errorsOnly))
  $('rows').replaceChildren(...visible.map(i => rows[i]))
  if (!visible.length) {
    $('rows').append(el('p', 'empty', trace.calls.length ? 'No matching calls.' : 'No completed calls in this trace.'))
  }
  for (const control of [player, $('play'), $('begin'), $('speed')]) control.disabled = !visible.length
  const target = visible.includes(preferred) ? preferred : visible[0]
  if (target !== selected) pick(target, true)
  else renderDetails()
}

function switchView(next) {
  pause()
  view = next
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === view))
  renderDetails()
}

function applyFork(data, id) {
  load(data, original, id)
  $('experiment').querySelector('button')?.focus({ preventScroll: true })
  if (matchMedia('(max-width: 840px)').matches) $('experiment').scrollIntoView({ block: 'nearest' })
}

function showEvidence() {
  pause()
  const show = trace.fieldEvidence ? fieldDialog : evidenceDialog
  show(trace, index => {
    if (view !== 'details') switchView('details')
    select(index)
    rows[index].focus({ preventScroll: true })
  })
}

function load(data, baseline = data, focusId) {
  pause()
  trace = data
  original = baseline
  const { client, server, createdAt, calls, redactions } = trace
  total = Math.max(1, elapsed(trace))
  const bad = calls.filter(failed)
  $('client').textContent = client.name
  $('server').textContent = server.name
  const edited = calls.some(c => c.edited)
  const imported = calls.findLastIndex(c => c.sourceStartMs !== undefined)
  const sessionKind = profile ? 'Demo session' : 'Recorded session'
  $('kind').textContent = imported >= 0 ? 'Combined fixture' : edited ? 'Edited trace' : sessionKind
  $('date').textContent = clock.format(new Date(createdAt))
  $('duration').textContent = duration(elapsed(trace))
  $('count').textContent = quantity(calls.length, 'call')
  $('failures').textContent = quantity(bad.length, 'error')
  $('failMetric').classList.toggle('failure', bad.length > 0)
  $('redactions').textContent = `${redactions} redacted`
  $('axis').replaceChildren(...Array.from({ length: 5 }, (_, i) =>
    el('span', '', i === 0 ? '0s' : seconds(total * i / 4))))
  const matches = new Map()
  groups = calls.map((call, index) => {
    const key = canonicalJson([call.name, call.args])
    if (!matches.has(key)) matches.set(key, [])
    matches.get(key).push(index)
    return matches.get(key)
  })
  let activeUntil = 0
  rows = calls.map((call, index) => {
    const concurrent = call.startMs < activeUntil
    activeUntil = Math.max(activeUntil, call.startMs + call.durationMs)
    return renderRow(call, index, groups[index][0] !== index, concurrent)
  })
  $('markers').replaceChildren(...bad.map(call => {
    const marker = el('i', '')
    marker.style.left = `${call.startMs / total * 100}%`
    return marker
  }))
  $('filter').value = ''
  errorsOnly = false
  player.max = total
  $('total').textContent = seconds(elapsed(trace))
  selected = undefined
  view = 'details'
  const winner = data.fieldEvidence ? calls.findIndex(c => c.id === data.fieldEvidence.edits[0].id)
    : data.decisionEvidence?.trials.at(-1).indices[0]
  let latest = focusId ? calls.findIndex(c => c.id === focusId) : winner ?? calls.findLastIndex(c => c.edited)
  if (latest < 0) latest = imported
  if (latest < 0) latest = calls.findLastIndex(failed)
  if (latest < 0) latest = calls.length - 1
  experiment(trace, original, profile, {
    apply: applyFork,
    evidence: showEvidence,
    explain: () => { pause(); explainDialog(trace, applyFork).catch(error => notify(error.message)) },
    reset: () => {
      load(original)
      const target = $('experiment').querySelector('.simulate') || rows[selected]
      target?.focus({ preventScroll: true })
    },
    diff: () => { pause(); compareDialog(original, trace, 'Local fork') },
  })
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === view))
  filter(latest)
  seek(calls.length ? total : 0, false)
}

async function openTrace(data, sequence) {
  const kind = await releaseProfile(data)
  if (sequence !== openSequence) return
  if ($('modal').open) $('modal').close()
  profile = kind
  load(data)
}

async function openFile(file, compare = false) {
  if (!file) return
  const sequence = ++openSequence
  try {
    if (file.size > MAX_REPORT_BYTES) throw new Error('Report is too large.')
    const data = parseTrace(await file.text())
    if (sequence !== openSequence) return
    if (compare) return compareDialog(trace, data, file.name, true)
    await openTrace(data, sequence)
    if (sequence === openSequence) notify(`Opened ${quantity(trace.calls.length, 'call')}`)
  } catch (error) {
    if (sequence === openSequence) notify(error.message)
  }
}

$('open').onclick = () => { pause(); $('file').click() }
$('compare').onclick = () => { pause(); $('other').click() }
$('file').onchange = $('other').onchange = e => {
  openFile(e.target.files[0], e.target === $('other'))
  e.target.value = ''
}
window.addEventListener('dragover', e => {
  e.preventDefault()
  if (!$('modal').open && e.dataTransfer.types.includes('Files')) $('drop').hidden = false
})
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true })
window.addEventListener('drop', e => {
  e.preventDefault()
  $('drop').hidden = true
  if (!$('modal').open) openFile(e.dataTransfer.files[0])
})
$('export').onclick = () => { pause(); exportDialog(trace, trace.calls[selected]) }
$('connect').onclick = () => {
  pause()
  connectDialog(profile === 'baseline' && original === trace, Boolean(trace.decisionEvidence || trace.fieldEvidence))
}
$('record').onclick = () => { pause(); recordDialog() }
$('privacy').onclick = () => { pause(); privacyDialog() }
$('close').onclick = () => $('modal').close()
$('modal').onclose = () => $('modal-body').replaceChildren()
$('modal').onclick = e => {
  const { top, bottom, left, right } = $('modal').getBoundingClientRect()
  if (e.target === $('modal') && (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom)) $('modal').close()
}
$('filter').oninput = () => filter()
$('errors').onclick = () => { errorsOnly = !errorsOnly; filter() }
$('prev').onclick = () => move(-1)
$('next').onclick = () => move(1)
for (const tab of tabs) tab.onclick = () => switchView(tab.dataset.view)
$('begin').onclick = () => { pause(); seek(0) }
$('play').onclick = play
player.oninput = () => { pause(); seek(+player.value) }
$('speed').onclick = () => {
  const wasPlaying = frame
  pause()
  rate = rate === 2 ? 0.25 : rate * 2
  $('speed').textContent = `${rate}×`
  if (wasPlaying) play()
}
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || $('modal').open || e.target.matches('input,textarea,select')) return
  if (e.key === '/') { e.preventDefault(); $('filter').focus() }
  if (e.key === 'j') move(1)
  if (e.key === 'k') move(-1)
  if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); play() }
})

openTrace(parseTrace($('spool-trace').textContent), openSequence).then(() => {
  if (openSequence || !['#explain', '#pinpoint'].includes(location.hash)) return
  if (trace.decisionEvidence || trace.fieldEvidence) showEvidence()
  else if (profile === 'baseline' && location.hash === '#pinpoint') return pinpointDialog(trace, applyFork)
  else if (profile === 'baseline') return explainDialog(trace, applyFork)
}).catch(error => notify(error.message))
