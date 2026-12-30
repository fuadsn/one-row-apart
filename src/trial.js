import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { readTrace } from './files.js'
import { createReplay } from './match.js'

const cli = fileURLToPath(new URL('../bin/spool.js', import.meta.url))

/** Run a trusted decision callback against the local replay server over stdio. */
export async function trial(path, agent) {
  const file = path instanceof URL ? fileURLToPath(path) : resolve(path)
  const replay = createReplay(readTrace(file))
  const calls = []
  const client = new Client({ name: 'spool-trial', version: '1.0.0' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'replay', file],
    stderr: 'pipe',
  })
  let threw = false
  try {
    await client.connect(transport)
    const decision = await agent(async (name, args = {}) => {
      const previous = replay.remaining()
      replay.call(name, args)
      const entry = { name, matched: replay.remaining() < previous, failed: true }
      calls.push(entry)
      const result = await client.callTool({ name, arguments: args })
      entry.failed = Boolean(result.isError)
      return result
    })
    return { decision, calls, remaining: replay.remaining() }
  } catch (caught) {
    threw = true
    throw caught
  } finally {
    try {
      await client.close()
    } catch (closeError) {
      if (!threw) throw closeError
    }
  }
}
