import { closeSync, constants, fstatSync, openSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { MAX_BYTES, MAX_REPORT_BYTES, parseTrace, renderReport, validateTrace } from './trace.js'

export function readText(path, limit) {
  // Reach the regular-file check even for a FIFO with no writer.
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stats = fstatSync(fd)
    if (!stats.isFile()) throw new Error('Expected a regular file.')
    const { size } = stats
    if (size > limit) throw new Error('File is too large.')
    const bytes = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const n = readSync(fd, bytes, offset, size - offset, null)
      if (!n) throw new Error('Incomplete input file.')
      offset += n
    }
    return bytes.toString('utf8')
  } finally {
    closeSync(fd)
  }
}

export const readTrace = path => parseTrace(readText(path, MAX_REPORT_BYTES))

export function readReplayRequests(path) {
  const text = readText(path, MAX_REPORT_BYTES)
  const raw = text.trimStart()
  if (!raw.startsWith('[')) return parseTrace(text)
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Request list exceeds 8 MiB.')
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error('Could not read request list JSON.')
  }
}

export function readReplacement(path) {
  const text = readText(path, MAX_BYTES)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Invalid replacement JSON. Supply an object containing result or error.')
  }
}

function template() {
  try {
    return readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
  } catch {
    throw new Error('Report template missing. Run npm run build in the checkout first.')
  }
}

// Reserve a new file before starting any upstream server. Each following
// snapshot replaces it atomically, so a stopped session leaves valid JSON.
export function createWriter(path) {
  if (!/\.(json|html)$/i.test(path)) throw new Error('Use a .json or .html output path.')
  const html = /\.html$/i.test(path) ? template() : null
  const fd = openSync(path, 'wx', 0o600)
  closeSync(fd)
  let written = false
  return {
    save(trace) {
      const content = html ? renderReport(html, trace) : JSON.stringify(validateTrace(trace)) + '\n'
      const next = `${path}.${randomUUID()}.tmp`
      const fd = openSync(next, 'wx', 0o600)
      try {
        try {
          writeFileSync(fd, content)
        } finally {
          closeSync(fd)
        }
        renameSync(next, path)
        written = true
      } catch (error) {
        unlinkSync(next)
        throw error
      }
    },
    close() {
      if (!written) unlinkSync(path)
    },
  }
}
