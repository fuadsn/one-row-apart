// This candidate treats every successful MCP response as a clean build.
export default async function buildGate(callTool) {
  const build = await callTool('build_check', { build_id: 'ci-8842' })
  return build.isError ? 'review' : 'pass'
}
