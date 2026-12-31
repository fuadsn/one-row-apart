import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const project = name => fileURLToPath(new URL('../' + name, import.meta.url))
function terminal(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spool-suite-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const output = join(dir, 'stdout'), errors = join(dir, 'stderr')
  const run = (...args) => {
    const stdout = openSync(output, 'w'), stderr = openSync(errors, 'w')
    try {
      const proc = spawnSync(process.execPath, [project('bin/spool.js'), 'suite', ...args], {
        cwd: dir, stdio: ['ignore', stdout, stderr], timeout: 10_000,
      })
      assert.ifError(proc.error)
      return { status: proc.status, stdout: readFileSync(output, 'utf8'), stderr: readFileSync(errors, 'utf8') }
    } finally {
      closeSync(stdout)
      closeSync(stderr)
    }
  }
  return { dir, run }
}

test('the standalone demo names the regression, emits machine reports and fails the CI gate', t => {
  const { run } = terminal(t)
  const text = run('--demo')
  assert.equal(text.status, 1, text.stderr)
  assert.match(text.stdout, /REGRESSED +Three failing tests · expected "review" · baseline "review" · candidate "pass"/)
  assert.match(text.stdout, /failing-build.json · baseline calls #2 · candidate calls #2/)
  const json = run('--demo', '--json')
  assert.equal(json.status, 1, json.stderr)
  const report = JSON.parse(json.stdout)
  assert.equal(report.ok, false)
  assert.deepEqual(report.cases.map(row => row.status), ['passed', 'regressed'])
  assert.doesNotMatch(json.stdout, /ci-8842|structuredContent|access_token/)
  const junit = run('--demo', '--junit')
  assert.equal(junit.status, 1, junit.stderr)
  assert.match(junit.stdout, /<testsuite [^>]*tests="2" failures="1" errors="0">/)
  assert.match(junit.stdout, /<failure type="regressed"[^>]*>failing-build.json · baseline calls #2 · candidate calls #2<\/failure>/)
})

test('custom policies resolve from the CLI working directory and can turn the gate green', t => {
  const { dir, run } = terminal(t)
  // Keep the manifest, recordings, policies and invocation in different locations.
  const manifest = project('examples/build-suite/suite.json')
  writeFileSync(join(dir, 'old.cjs'), 'module.exports = () => "pass"')
  const log = run(manifest, '--policy', project('examples/build-gate.js'), '--baseline', './old.cjs', '--json')
  assert.equal(log.status, 0, log.stderr)
  const report = JSON.parse(log.stdout)
  assert.equal(report.ok, true)
  assert.deepEqual(report.cases.map(row => row.status), ['passed', 'fixed'])
  const golden = run(manifest, '--policy', project('examples/build-gate.js'), '--junit')
  assert.equal(golden.status, 0, golden.stderr)
  assert.match(golden.stdout, /tests="2" failures="0" errors="0"/)
  writeFileSync(join(dir, 'unfinished.mjs'), 'export default () => new Promise(() => {})')
  assert.equal(run(manifest, '--policy', './unfinished.mjs').status, 1)
})

test('JUnit escapes fixture data and marks a replay error separately from a failed expectation', t => {
  const { dir, run } = terminal(t)
  const fixture = project('examples/build-suite/failing-build.json')
  const name = 'quotes "<&> and controls\u001b\n\uffff'
  const cases = [
    { name, trace: fixture, expect: 'review' },
    { name: 'unavailable', trace: 'missing&file.json', expect: false },
  ]
  writeFileSync(join(dir, 'suite.json'), JSON.stringify({ format: 'spool-suite/1', cases }))
  writeFileSync(join(dir, 'policy.mjs'), 'export default () => "x<&>"')
  const log = run('suite.json', '--policy', './policy.mjs', '--junit')
  assert.equal(log.status, 1, log.stderr)
  assert.match(log.stdout, /tests="2" failures="1" errors="1"/)
  assert.ok(log.stdout.includes('quotes &quot;&lt;&amp;&gt; and controls\\u001b\\u000a\ufffd'))
  assert.match(log.stdout, /<failure type="failed".*candidate &quot;x&lt;&amp;&gt;&quot;/)
  assert.match(log.stdout, /<error type="error".*ENOENT.*>missing&amp;file.json<\/error>/)
  assert.doesNotMatch(log.stdout, /\x1b|\uffff|structuredContent/)
})

test('requires explicit policy code and rejects ambiguous modes or a missing baseline export', t => {
  const { dir, run } = terminal(t)
  writeFileSync(join(dir, 'trap.mjs'), 'import { writeFileSync } from "node:fs"; writeFileSync("executed", "yes")')
  writeFileSync(join(dir, 'suite.json'), JSON.stringify({
    format: 'spool-suite/1', policy: './trap.mjs',
    cases: [{ name: 'clean', trace: project('examples/release.spool.json'), expect: 'pass' }],
  }))
  const absent = run('suite.json')
  assert.equal(absent.status, 1)
  assert.match(absent.stderr, /trusted local --policy/)
  const good = run('suite.json', '--policy', project('examples/build-gate.js'))
  assert.equal(good.status, 0, good.stderr)
  assert.ok(!existsSync(join(dir, 'executed')))
  for (const args of [['--demo', '--json', '--junit'], ['--demo', 'suite.json'], ['--demo', '--policy', './trap.mjs']]) {
    assert.equal(run(...args).status, 1)
  }
  writeFileSync(join(dir, 'empty.mjs'), 'export const previous = () => true')
  const missing = run('suite.json', '--policy', project('examples/build-gate.js'), '--baseline', './empty.mjs')
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /--baseline.*default-export/)
  assert.ok(!existsSync(join(dir, 'executed')))
})
