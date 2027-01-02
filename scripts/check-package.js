import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { releaseKey, releaseScenarios } from '../examples/release-logic.js'
import { MAX_REPORT_BYTES, parseTrace } from '../src/trace.js'

const fixture = 'examples/release.spool.json'
const report = 'dist/index.html'
const required = [
  'package.json', 'LICENSE', 'bin/spool.js', fixture, report,
  ...['bot', 'decision', 'diagnose', 'diff', 'evidence', 'explain', 'extend', 'files', 'fork', 'grok', 'index', 'inject', 'inject-report', 'match', 'mismatch', 'otel', 'record',
    'pinpoint', 'redact', 'replay', 'search', 'suite', 'suite-report', 'trace', 'trial', 'variant', 'verify'].map(name => `src/${name}.js`),
  'examples/build-regression.json', 'examples/retry-requests.json', 'examples/retry-branch.json', 'examples/rpc-timeout.json',
  'examples/build-suite/suite.json', 'examples/build-suite/failing-build.json', 'examples/build-suite/error-flag-only.js',
  ...['build-gate', 'passing', 'policy', 'release-logic', 'release-review', 'release-review-fallback', 'release-review-fixed', 'release-server', 'session'].map(name => `examples/${name}.js`),
]
const optional = [
  'README.md', 'CHANGELOG.md', 'NOTICE', 'NOTICE.md', 'THIRD_PARTY_NOTICES.md',
  'assets/ibm-plex-mono-LICENSE.txt', 'assets/space-grotesk-LICENSE.txt',
  'index.d.ts', ...required.filter(path => path.endsWith('.js')).map(path => path.slice(0, -3) + '.d.ts'),
]

function checkPackage(archive) {
  const tar = (flag, ...files) => execFileSync('tar', [flag, resolve(archive), ...files], {
    encoding: 'utf8', maxBuffer: MAX_REPORT_BYTES, stdio: ['ignore', 'pipe', 'ignore'],
  })
  const allowed = new Set([...required, ...optional].map(path => `package/${path}`))
  const entries = tar('-tzf').replace(/\n$/, '').split('\n')
  for (const entry of entries) {
    if (!allowed.delete(entry)) return 'Unexpected or duplicate package entry.'
  }
  for (const path of required) {
    if (allowed.has(`package/${path}`)) return `Missing required file: ${path}`
  }
  const manifest = JSON.parse(tar('-xOzf', 'package/package.json'))
  const declarations = [manifest.types, ...Object.values(manifest.exports ?? {}).map(item => item?.types)]
  for (const path of declarations) {
    if (path && !entries.includes(`package/${path.replace(/^\.\//, '')}`)) {
      return 'Missing declared types.'
    }
  }

  const json = tar('-xOzf', `package/${fixture}`)
  const html = tar('-xOzf', `package/${report}`)
  if (!json.trimStart().startsWith('{') || !html.trimStart().startsWith('<')) {
    return 'Expected a JSON fixture and an HTML report.'
  }
  const trace = parseTrace(json)
  if (!isDeepStrictEqual(trace, parseTrace(html))) return 'Embedded demo differs from the fixture.'
  // Pin every public field except generated timestamps and durations. A new
  // example needs an explicit review before it can reach Pages or a release.
  const digest = createHash('sha256').update(releaseKey(trace, true)).digest('hex')
  if (digest !== '96210ce493176a74d93cf06defa9b0edf04d8723eb2ff3c887715cbb432298ce') {
    return 'Demo payload changed. Review the public fixture before packaging.'
  }

  const names = ['get_repo', 'build_check', 'region_health', 'check_dependency', 'check_dependency',
    'get_logs', 'deploy_status', 'get_release_notes', 'verify_access', 'validate_target']
  if (!releaseScenarios(trace).length || !isDeepStrictEqual(trace.calls.map(call => call.name), names) ||
      trace.calls[0].args.repo !== 'acme/parcel' || trace.calls[8].args.actor !== 'release-bot' ||
      trace.redactions !== 1 || trace.calls[8].args.access_token !== '[REDACTED]' ||
      JSON.stringify(trace).includes('synthetic_demo_token_not_a_credential')) {
    return 'Expected the synthetic release-bot demo with one redacted credential.'
  }
}

// Never echo tar diagnostics, parser errors or assertion diffs containing private data.
try {
  const error = process.argv.length === 3
    ? checkPackage(process.argv[2])
    : 'Usage: node scripts/check-package.js <package.tgz>'
  if (error) {
    console.error(error)
    process.exitCode = 1
  } else {
    console.log('Package contents and embedded release demo verified.')
  }
} catch {
  console.error('Unable to read package or validate its demo.')
  process.exitCode = 1
}
