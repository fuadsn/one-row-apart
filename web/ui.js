export const $ = id => document.getElementById(id)
export const seconds = ms => `${(ms / 1000).toFixed(2)}s`
export const duration = ms => ms < 1000 ? `${ms} ms` : seconds(ms)
export const quantity = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`

export function el(tag, classes, ...children) {
  const element = document.createElement(tag)
  element.className = classes
  // Text nodes only: tool names, exceptions and results can contain arbitrary HTML.
  element.append(...children)
  return element
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.setAttribute('aria-hidden', 'true')
  svg.append(use)
  return svg
}

export function button(text, classes, action, symbol) {
  const btn = el('button', classes, text)
  if (symbol) btn.prepend(icon(symbol))
  btn.onclick = action
  return btn
}

let noticeTimer
export function notify(message) {
  clearTimeout(noticeTimer)
  const parent = document.querySelector('dialog[open]') || document.body
  if ($('notice').parentNode !== parent) parent.append($('notice'))
  $('notice').textContent = message
  $('notice').hidden = false
  noticeTimer = setTimeout(() => { $('notice').hidden = true }, 3400)
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    notify('Copied to clipboard')
  } catch {
    const box = el('textarea', 'clipboard')
    box.value = text
    const parent = document.querySelector('dialog[open]') || document.body
    parent.append(box)
    box.select()
    notify(document.execCommand('copy') ? 'Copied to clipboard' : 'Select the text and copy it manually')
    box.remove()
  }
}

export function copyButton(text, title = 'Copy JSON') {
  const btn = button('', 'icon copy', () => copy(text), 'copy')
  btn.setAttribute('aria-label', title)
  btn.title = title
  return btn
}

// Highlight a bounded preview. The copy button always returns the full payload.
export function codeBlock(title, data, level = 'h4') {
  const raw = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
  const block = el('pre', 'code')
  const section = el('section', 'code-box', el(level, 'code-title', title, copyButton(raw, `Copy ${title.toLowerCase()}`)), block)
  const visible = raw.slice(0, 12000)
  if (typeof data === 'string') block.textContent = visible
  else {
    const token = /"(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi
    let position = 0
    for (const match of visible.matchAll(token)) {
      const end = match.index + match[0].length
      const type = visible[end] === ':' ? 'key' : match[0].startsWith('"') ? 'string' : 'value'
      block.append(visible.slice(position, match.index), el('span', type, match[0]))
      position = end
    }
    block.append(visible.slice(position))
  }
  if (raw.length > visible.length) block.append('\n… Copy for full payload')
  return section
}
