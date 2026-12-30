import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { readTrace } from '../src/files.js'
import { renderReport } from '../src/trace.js'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const bundle = async (entry, extra = {}) => {
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, minify: true,
    target: 'es2022', legalComments: 'inline', ...extra,
  })
  return result.outputFiles[0].text
}
const [template, script, css, space, plex] = await Promise.all([
  readFile('web/index.html', 'utf8'),
  bundle('web/app.js'),
  bundle('web/style.css', { loader: { '.woff2': 'dataurl' } }),
  readFile('assets/space-grotesk-LICENSE.txt', 'utf8'),
  readFile('assets/ibm-plex-mono-LICENSE.txt', 'utf8'),
])

const html = template
  .replace('APP_DIGEST', createHash('sha256').update(script).digest('base64'))
  .replace('<!-- STYLES -->', () => `<style>${css}</style>`)
  .replace('<!-- APP -->', () => `<script>${script}</script>`)
  .replace('</head>', () => `<!-- Font licenses\n${space}\n${plex}\n-->\n</head>`)
const report = renderReport(html, readTrace('examples/release.spool.json'))
await mkdir('dist', { recursive: true })
await writeFile('dist/index.html', report)
console.log(`dist/index.html · ${Math.ceil(Buffer.byteLength(report) / 1024)} KiB · fully offline`)
