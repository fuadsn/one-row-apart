import { isDeepStrictEqual } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { McpError } from '@modelcontextprotocol/sdk/types.js'

// Test the user-visible contract across a real stdio boundary. The child
// executable is always our own CLI, never a command supplied by the trace.
export async function verify(trace, file, cli) {
  const client = new Client({ name: 'spool-verify', version: '1.0.0' })
  const transport = new StdioClientTransport({ command: process.execPath, args: [cli, 'replay', file] })
  try {
    await client.connect(transport)
    const listed = await client.listTools()
    const names = new Set(listed.tools.map(tool => tool.name))
    if (!trace.tools.every(tool => names.has(tool.name))) throw new Error('Replay failed to list the captured tools.')
    for (const [i, call] of trace.calls.entries()) {
      let result
      try {
        result = await client.callTool({ name: call.name, arguments: call.args })
      } catch (err) {
        if (call.error && err instanceof McpError && err.code === call.error.code &&
          err.message === `MCP error ${call.error.code}: ${call.error.message}` &&
          isDeepStrictEqual(err.data, call.error.data)) continue
        throw new Error(`Unexpected MCP error at call ${i + 1}.`)
      }
      if (!isDeepStrictEqual(call.result, result)) throw new Error(`Replay diverged at call ${i + 1}.`)
    }
  } finally {
    await client.close()
  }
}
