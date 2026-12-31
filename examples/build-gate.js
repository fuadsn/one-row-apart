// A decision that consumes just the build result from the bundled recording.
export default async function buildGate(callTool) {
  const build = await callTool('build_check', { build_id: 'ci-8842' })
  return !build.isError && build.structuredContent?.failures === 0 ? 'pass' : 'review'
}
