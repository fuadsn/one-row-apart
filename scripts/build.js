import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { readTrace } from '../src/files.js'
import { renderReport } from '../src/trace.js'
import { releaseKey } from '../examples/release-logic.js'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const fixture = readTrace('examples/release.spool.json')
// Keep the sample requests and payloads out of other people's HTML reports.
const fingerprint = full => JSON.stringify(createHash('sha256').update(releaseKey(fixture, full)).digest('hex'))
const bundle = async (entry, extra = {}) => {
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, minify: true,
    target: 'es2022', legalComments: 'inline', ...extra,
  })
  return result.outputFiles[0].text
}
const [template, script, css, license, space, plex] = await Promise.all([
  readFile('web/index.html', 'utf8'),
  bundle('web/app.js', { define: {
    SPOOL_DEMO_PLAN: fingerprint(false), SPOOL_DEMO_BASELINE: fingerprint(true),
  } }),
  bundle('web/style.css', { loader: { '.woff2': 'dataurl' } }),
  readFile('LICENSE', 'utf8'),
  readFile('assets/space-grotesk-LICENSE.txt', 'utf8'),
  readFile('assets/ibm-plex-mono-LICENSE.txt', 'utf8'),
])

const html = template
  .replace('APP_DIGEST', createHash('sha256').update(script).digest('base64'))
  .replace('<!-- STYLES -->', () => `<style>${css}</style>`)
  .replace('<!-- APP -->', () => `<script>${script}</script>`)
  .replace('</head>', () => `<!-- Spool\n${license}\nFont licenses\n${space}\n${plex}\n-->\n</head>`)
const report = renderReport(html, fixture)
await mkdir('dist', { recursive: true })
await writeFile('dist/index.html', report)
console.log(`dist/index.html · ${Math.ceil(Buffer.byteLength(report) / 1024)} KiB · fully offline`)
