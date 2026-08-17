import crypto from 'node:crypto'
import { redisClient, redisStatus } from '../config/redis.js'

const namespace = process.env.CACHE_NAMESPACE || 'eduflow'
const memory = new Map()
const memoryMaxEntries = Math.max(50, Number(process.env.MEMORY_CACHE_MAX_ENTRIES || 500))
const metrics = { hits: 0, misses: 0, writes: 0, invalidations: 0, stampedesAvoided: 0 }

function fullKey(key) { return `${namespace}:${key}` }
function now() { return Date.now() }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

function cleanupMemory() {
  const time = now()
  for (const [key, value] of memory) if (value.expiresAt <= time) memory.delete(key)
  while (memory.size > memoryMaxEntries) memory.delete(memory.keys().next().value)
}

function memoryGet(key) {
  const item = memory.get(key)
  if (!item) return null
  if (item.expiresAt <= now()) { memory.delete(key); return null }
  // Refresh insertion order to approximate LRU.
  memory.delete(key); memory.set(key, item)
  return item.value
}

function memorySet(key, value, ttlSeconds) {
  cleanupMemory()
  memory.set(key, { value, expiresAt: now() + ttlSeconds * 1000 })
  cleanupMemory()
}

function withJitter(ttlSeconds) {
  const base = Math.max(1, Number(ttlSeconds || 30))
  const jitter = Math.floor(base * 0.15 * Math.random())
  return base + jitter
}

export async function cacheGet(key) {
  const redis = redisClient()
  const resolved = fullKey(key)
  if (redis) {
    try {
      const value = await redis.get(resolved)
      if (value !== null) { metrics.hits += 1; return JSON.parse(value) }
      metrics.misses += 1
      return null
    } catch {
      // Fall through to local cache if Redis has a transient failure.
    }
  }
  const local = memoryGet(resolved)
  if (local !== null) { metrics.hits += 1; return local }
  metrics.misses += 1
  return null
}

export async function cacheSet(key, value, ttlSeconds = 30) {
  const ttl = withJitter(ttlSeconds)
  const resolved = fullKey(key)
  const redis = redisClient()
  if (redis) {
    try { await redis.set(resolved, JSON.stringify(value), { EX: ttl }); metrics.writes += 1; return } catch {}
  }
  memorySet(resolved, value, ttl)
  metrics.writes += 1
}

export async function cacheDelete(...keys) {
  if (!keys.length) return
  const resolved = keys.map(fullKey)
  const redis = redisClient()
  if (redis) {
    try { await redis.del(resolved) } catch {}
  }
  resolved.forEach((key) => memory.delete(key))
  metrics.invalidations += resolved.length
}

export async function cacheDeletePrefix(prefix) {
  const resolvedPrefix = fullKey(prefix)
  const redis = redisClient()
  if (redis) {
    try {
      let cursor = '0'
      do {
        const result = await redis.sendCommand(['SCAN', cursor, 'MATCH', `${resolvedPrefix}*`, 'COUNT', '200'])
        cursor = String(result?.[0] ?? '0')
        const keys = Array.isArray(result?.[1]) ? result[1] : []
        if (keys.length) await redis.del(keys)
      } while (cursor !== '0')
    } catch {}
  }
  for (const key of memory.keys()) if (key.startsWith(resolvedPrefix)) memory.delete(key)
  metrics.invalidations += 1
}

async function acquireLock(key, seconds = 5) {
  const redis = redisClient()
  if (!redis) return null
  const lockKey = fullKey(`lock:${key}`)
  const token = crypto.randomUUID()
  try {
    const result = await redis.set(lockKey, token, { NX: true, EX: seconds })
    return result === 'OK' ? { lockKey, token } : null
  } catch { return null }
}

async function releaseLock(lock) {
  if (!lock) return
  const redis = redisClient()
  if (!redis) return
  // Compare-and-delete so one request never releases another request's lock.
  const script = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`
  try { await redis.eval(script, { keys: [lock.lockKey], arguments: [lock.token] }) } catch {}
}

export async function cacheRemember(key, ttlSeconds, loader) {
  const hit = await cacheGet(key)
  if (hit !== null) return hit

  const lock = await acquireLock(key, Math.max(3, Math.min(15, Number(process.env.CACHE_LOCK_TTL_SECONDS || 8))))
  if (!lock && redisClient()) {
    // Another process is already rebuilding this hot key. Briefly wait for it instead of stampeding MongoDB.
    for (let i = 0; i < 5; i += 1) {
      await sleep(60 + i * 40)
      const retried = await cacheGet(key)
      if (retried !== null) { metrics.stampedesAvoided += 1; return retried }
    }
  }

  try {
    const value = await loader()
    await cacheSet(key, value, ttlSeconds)
    return value
  } finally {
    await releaseLock(lock)
  }
}

export function cacheStats() {
  return {
    mode: redisStatus().connected ? 'redis' : 'memory',
    redis: redisStatus(),
    memoryEntries: memory.size,
    ...metrics,
  }
}
