import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const file = new URL('../dist/index.html', import.meta.url)
const server = createServer(async (req, res) => {
  if (req.url !== '/' && req.url !== '/index.html') return res.writeHead(404).end()
  const bytes = await readFile(file)
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(bytes)
})
server.listen(Number(process.env.PORT ?? 4173), '127.0.0.1', () => {
  console.log(`Spool · http://127.0.0.1:${server.address().port}/`)
})
