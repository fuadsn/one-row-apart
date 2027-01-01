import { redact } from './redact.js'

export const mismatchReasons = {
  'unrecorded-tool': 'This tool has no recorded calls. Check the tool list and trace.',
  'invalid-arguments': 'Tool arguments must be a JSON object.',
  arguments: 'No recording matches these arguments. Use the arguments from a recorded call.',
  exhausted: 'All recordings matching these arguments have already been used. Restart replay to reuse them.',
}

const object = value => value !== null && typeof value === 'object'
const pointer = (path, key) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')
const previewLimit = 8

// Count one difference per unequal value, type, missing member or extra member.
// A missing subtree counts once. Cache the request's keys so comparing one large
// request with many small queues only walks the full request once per object.
function argumentDistance(requested, recorded, keyCache, differences, path = '') {
  if (requested === recorded) return 0
  if (!object(requested) || !object(recorded) || Array.isArray(requested) !== Array.isArray(recorded)) {
    if (differences && differences.length < previewLimit) differences.push({ path, requested, recorded })
    return 1
  }
  if (!keyCache.has(requested)) keyCache.set(requested, Object.keys(requested))
  const requestedKeys = keyCache.get(requested)
  let shared = 0
  let distance = 0
  for (const key of Object.keys(recorded)) {
    const next = differences ? pointer(path, key) : ''
    if (Object.hasOwn(requested, key)) {
      shared++
      distance += argumentDistance(requested[key], recorded[key], keyCache, differences, next)
    } else {
      distance++
      if (differences && differences.length < previewLimit) differences.push({ path: next, recorded: recorded[key] })
    }
  }
  if (differences && shared < requestedKeys.length) {
    for (const key of requestedKeys) {
      if (differences.length === previewLimit) break
      if (!Object.hasOwn(recorded, key)) differences.push({ path: pointer(path, key), requested: requested[key] })
    }
  }
  return distance + requestedKeys.length - shared
}

const maskedId = entry => redact(entry.id).value

function rank(a, b) {
  return a.distance - b.distance || Number(b.available) - Number(a.available) || a.entry.index - b.entry.index
}

function closestQueue(requested, queues) {
  const keyCache = new WeakMap()
  let best
  for (const [key, queue] of queues) {
    // Imported and hand-authored fixtures can contain unmasked arguments.
    const masked = redact(JSON.parse(key))
    const distance = argumentDistance(requested, masked.value, keyCache)
    const next = queue.entries[queue.next]
    const candidate = { masked, distance, queue, available: Boolean(next), entry: next ?? queue.entries.at(-1) }
    if (!best || rank(candidate, best) < 0) best = candidate
  }
  const { masked, distance, queue, available, entry } = best
  const differences = []
  argumentDistance(requested, masked.value, keyCache, differences)
  return {
    id: maskedId(entry), arguments: masked.value, distance, differences,
    usedIds: queue.entries.slice(0, queue.next).map(maskedId),
    remainingIds: queue.entries.slice(queue.next).map(maskedId),
    canRetry: available && masked.count === 0,
  }
}

// Snapshot the same FIFO cursors that rejected the request. Never return a
// queue reference or a recorded outcome to a diagnostic consumer.
export function describeMismatch(reason, requestNumber, name, args, tools, key) {
  const remaining = []
  for (const [tool, queues] of tools) {
    const safeName = redact(tool).value
    for (const queue of queues.values()) {
      for (let i = queue.next; i < queue.entries.length; i++) {
        const entry = queue.entries[i]
        remaining.push({ index: entry.index, id: maskedId(entry), name: safeName })
      }
    }
  }
  remaining.sort((a, b) => a.index - b.index)
  const queues = tools.get(name)
  let closest = null
  if (reason === 'exhausted') closest = closestQueue(args, [[key, queues.get(key)]])
  if (reason === 'arguments') closest = closestQueue(args, queues)
  return {
    requestNumber, name: typeof name === 'string' ? redact(name).value : '(invalid tool name)',
    arguments: args, reason, closest, remaining: remaining.map(({ id, name }) => ({ id, name })),
  }
}
