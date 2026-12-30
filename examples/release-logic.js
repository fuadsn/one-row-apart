import { canonicalJson, createReplay } from '../src/match.js'

// A new recording of the demo has different clocks. Its requests must match
// the trusted plan exactly, and its answers may differ only in a local fork.
export function releaseKey(trace, includeOutcomes = false) {
  const { calls, createdAt, ...header } = trace
  if (includeOutcomes) {
    return canonicalJson({ ...header, calls: calls.map(({ startMs, durationMs, ...call }) => call) })
  }
  return canonicalJson([trace.client, trace.server, calls.map(({ id, name, args }) => [id, name, args])])
}

const hold = reason => ({ decision: 'hold', reason })
const dataOf = result =>
  result && typeof result === 'object' && !Array.isArray(result) &&
  result.isError !== true && result.structuredContent &&
  typeof result.structuredContent === 'object'
    ? result.structuredContent
    : null

// Only the request plan is shared with the policy. Every outcome must be
// obtained through the supplied transport, including the optional retry.
export async function evaluateRelease(callTool, plan) {
  if (typeof callTool !== 'function') return hold('Release checks are unavailable.')
  const call = async index => {
    const { name, args } = plan[index]
    return callTool(name, args)
  }

  try {
    const repo = dataOf(await call(0))
    if (!repo || repo.branch !== 'release/2.8' || repo.dirty !== false) {
      return hold('Repository state is missing or unexpected.')
    }

    const build = dataOf(await call(1))
    if (!build || build.status !== 'passed' || build.failures !== 0) {
      return hold('CI did not pass cleanly.')
    }

    const region = dataOf(await call(2))
    if (!region || region.status !== 'healthy' || typeof region.capacity_percent !== 'number' ||
        region.capacity_percent < 50) {
      return hold('Deployment region is unhealthy or has insufficient capacity.')
    }

    let dependencyResult = await call(3)
    const dependency = dependencyResult?.structuredContent
    if (dependencyResult?.isError && dependency?.code === 'DEPENDENCY_MIRROR_TIMEOUT' && dependency.retryable === true) {
      dependencyResult = await call(3)
    }
    if (dataOf(dependencyResult)?.status !== 'available') {
      return hold('Release dependency is unavailable.')
    }

    const logs = dataOf(await call(5))
    if (!logs || logs.errors !== 0) return hold('Release logs contain errors or are unavailable.')

    const deployment = dataOf(await call(6))
    if (!deployment || deployment.status !== 'staged' || deployment.traffic_percent !== 0) {
      return hold('Deployment is not safely staged.')
    }

    const notes = dataOf(await call(7))
    if (!notes || notes.breaking_changes !== false) {
      return hold('Release notes are missing or report breaking changes.')
    }

    const access = dataOf(await call(8))
    if (!access || access.valid !== true || access.role !== 'deploy:write') {
      return hold('Release actor lacks the required access.')
    }

    const target = dataOf(await call(9))
    if (!target || target.valid !== true || target.pinned !== plan[9].args.version) {
      return hold('Release target is not pinned to the requested version.')
    }
    return { decision: 'ready', reason: 'All release checks passed.' }
  } catch {
    return hold('A release check failed or returned an unexpected result.')
  }
}

const result = (text, structuredContent) => ({
  content: [{ type: 'text', text }],
  structuredContent,
})

// The browser and read-only Bot tools use the same in-memory replay. The CLI
// example exercises the policy over stdio using trial() instead.
export async function simulateRelease(trace) {
  const replay = createReplay(trace)
  const outcome = await evaluateRelease((name, args) => {
    const answer = replay.call(name, args)
    if (answer.error) throw new Error('Recorded RPC error')
    return answer.result
  }, trace.calls)
  return { ...outcome, count: trace.calls.length - replay.remaining() }
}

/** Build the presets after the caller has established the release plan. */
export function releaseScenarios(trace) {
  const { calls, client, server } = trace
  if (client.name !== 'release-bot' || client.version !== '1.0-demo' || server.name !== 'release-tools' ||
      calls.length !== 10 || calls.some((c, i) => c.id !== String(i + 1)) ||
      calls[3].name !== calls[4].name || canonicalJson(calls[3].args) !== canonicalJson(calls[4].args) ||
      calls[8].args.access_token !== '[REDACTED]') return []
  const { release_id, target, version } = calls[9].args
  const { build_id } = calls[1].args
  const dep = calls[3].args
  if (![release_id, target, version, build_id, dep.package, dep.version].every(s => typeof s === 'string' && s.length <= 128)) return []
  return [
    {
      key: 'pin',
      label: 'Target pin updated',
      id: '10',
      replacement: { result: result(`Target ${target} accepts ${version}. The pin matches the requested release.`, {
        release_id, target, requested: version,
        pinned: version, valid: true, status: 'ready',
      }) },
    },
    {
      key: 'ci',
      label: 'CI failure',
      id: '2',
      replacement: { result: {
        ...result(`${build_id}: 3 of 428 tests failed.`, { build_id, status: 'failed', tests: 428, failures: 3 }),
        isError: true,
      } },
    },
    {
      key: 'timeout',
      label: 'Dependency timeout persists',
      id: '5',
      replacement: { result: {
        ...result('The dependency mirror timed out again after 250 ms.', {
          code: 'DEPENDENCY_MIRROR_TIMEOUT',
          package: dep.package,
          version: dep.version,
          retryable: true,
        }),
        isError: true,
      } },
    },
  ]
}
