import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { releaseScenarios } from '../examples/release-logic.js'
import { MAX_REPORT_BYTES, parseTrace } from '../src/trace.js'

const fixture = 'examples/release.spool.json'
const report = 'dist/index.html'
const required = [
  'package.json', 'LICENSE', 'bin/spool.js', fixture, report,
  ...['bot', 'diff', 'files', 'fork', 'grok', 'index', 'match', 'otel', 'record',
    'redact', 'replay', 'trace', 'trial', 'verify'].map(name => `src/${name}.js`),
  ...['policy', 'release-logic', 'release-server', 'session'].map(name => `examples/${name}.js`),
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
