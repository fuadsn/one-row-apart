import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { createReplay, isArgumentObject } from './match.js'

export { createReplay }

// The SDK's record parser drops an own "__proto__" key. Check the container
// without rewriting the arguments, so exact matching still includes that key.
const ReplayCallRequestSchema = CallToolRequestSchema.extend({
  params: CallToolRequestSchema.shape.params.extend({
    arguments: z.custom(isArgumentObject).optional(),
  }),
})

export async function serveReplay(trace, onFirstMismatch) {
  const replay = createReplay(trace)
  let diagnose = onFirstMismatch && (miss => {
    diagnose = undefined
    onFirstMismatch(miss)
  })
  const tools = structuredClone(trace.tools)
  const server = new Server(trace.server, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }))
  server.setRequestHandler(ReplayCallRequestSchema, ({ params }) => {
    const { result, error } = replay.call(params.name, params.arguments, diagnose)
    if (error) {
      // McpError would add a prefix to the message the client SDK already adds.
      throw Object.assign(new Error(error.message), { code: error.code, data: error.data })
    }
    return result
  })
  await server.connect(new StdioServerTransport())
  return server
}
