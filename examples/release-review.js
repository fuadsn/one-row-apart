// Review releases with dependency trouble or warnings in the build log.
export async function reviewRelease(callTool, decideFromLogs, dependencyFallback = () => 'review') {
  const pkg = { package: '@acme/queue-kit', version: '4.3.1' }
  let mirror = await callTool('check_dependency', pkg)
  if (mirror.isError) mirror = await callTool('check_dependency', pkg)
  if (mirror.isError || mirror.structuredContent?.status !== 'available') return dependencyFallback(callTool)

  const logs = await callTool('get_logs', { build_id: 'ci-8842', limit: 6 })
  return decideFromLogs(logs)
}

export default function decide(callTool) {
  // The demo bug treats an unreadable log like one with no warnings.
  return reviewRelease(callTool, logs => logs.structuredContent?.warnings?.length ? 'review' : 'pass')
}
