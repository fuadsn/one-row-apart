import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createWriter, readTrace } from '../src/files.js'
import { elapsed, failed, isolate, parseTrace, renderReport, validateTrace } from '../src/trace.js'

const fixture = () => readTrace(new URL('../examples/release.spool.json', import.meta.url))
const template = '<!doctype html><script type="application/json" id="spool-trace"></script>'

test('a portable HTML file round-trips hostile tool text as data', () => {
  const trace = fixture()
  const text = '</script><script>alert("unsafe")</script><!-- <>& \\u2028 Ω $` $&'
  trace.calls[0].result.content[0].text = text
  const report = renderReport(template, trace)
  assert.ok(!report.includes(text))
  assert.equal(report.match(/<\/script>/gi).length, 1)
  assert.deepEqual(parseTrace(report), trace)
  assert.deepEqual(parseTrace(JSON.stringify(trace)), trace)
  assert.throws(() => parseTrace('<!doctype html><html></html>'), /No Spool trace/)
})

test('malformed, ambiguous and excessively deep records are rejected', () => {
  for (const change of [
    t => { t.format = 'spool/3' },
    t => { t.tools.push(t.tools[0]) },
    t => { t.calls[1].id = t.calls[0].id },
    t => { t.calls[0].startMs = -1 },
    t => { t.calls[0].error = {} },
    t => { t.calls[0].result.content = null },
    t => { t.calls[0].result.content = [{ type: 'text', text: {} }] },
    t => { t.calls[0].result.structuredContent = 'invalid' },
    t => { t.calls[0].edited = 'yes' },
    t => { t.calls[0].correlation = { secret: 'unrelated' } },
    t => { t.calls[0].correlation = { toolCallId: 'not an identifier' } },
    t => { t.calls[0].args = [] },
    t => { t.calls[0].args.a = new Array(41).fill(null).reduce(a => [a], 0) },
    t => { t.calls = Array(2001).fill(t.calls[0]) },
    t => { t.calls[0].args.a = Infinity },
  ]) {
    const trace = fixture()
    change(trace)
    assert.throws(() => validateTrace(trace))
  }
})

test('isolation drops unrelated schemas, calls and redaction counts', () => {
  const trace = fixture()
  trace.privateNotes = 'omit-me'
  trace.server.notes = 'omit-me'
  trace.calls.at(-1).correlation = { toolCallId: 'omit-me' }
  assert.equal(trace.calls.filter(failed).length, 2)
  assert.equal(trace.redactions, 1)
  const scoped = isolate(trace, trace.calls.at(-1))
  assert.deepEqual(scoped.tools.map(tool => tool.name), ['validate_target'])
  assert.equal(scoped.calls.length, 1)
  assert.equal(scoped.redactions, 0)
  assert.ok(!JSON.stringify(scoped).includes('access_token'))
  assert.ok(!JSON.stringify(scoped).includes('omit-me'))
  assert.equal(elapsed(scoped), trace.calls.at(-1).durationMs)
  assert.ok(trace.calls.at(-1).startMs > 0)
})

test('recordings replace only their own snapshots and survive invalid updates', t => {
  const dir = mkdtempSync(join(tmpdir(), 'spool-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const file = join(dir, 'new.json')
  const writer = createWriter(file)
  writer.save(fixture())
  assert.throws(() => createWriter(file), { code: 'EEXIST' })
  const previous = readFileSync(file, 'utf8')
  assert.throws(() => writer.save({ format: 'wrong' }))
  assert.equal(readFileSync(file, 'utf8'), previous)
  writer.save({ ...fixture(), calls: [] })
  assert.deepEqual(readTrace(file).calls, [])
  writer.close()
})
