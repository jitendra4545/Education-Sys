import { createClient } from 'redis'

let client = null
let attempted = false
let available = false

export async function initRedis() {
  if (attempted) return client
  attempted = true
  const url = String(process.env.REDIS_URL || '').trim()
  if (!url) {
    console.log('[EduFlow] REDIS_URL not configured; using bounded in-process cache/rate-limit fallback')
    return null
  }

  client = createClient({
    url,
    socket: {
      connectTimeout: Number(process.env.REDIS_CONNECT_TIMEOUT_MS || 3000),
      reconnectStrategy: false,
    },
  })
  client.on('error', (error) => {
    available = false
    console.error('[EduFlow] Redis error', error?.message || error)
  })
  client.on('ready', () => { available = true })
  client.on('end', () => { available = false })

  try {
    await client.connect()
    available = true
    console.log('[EduFlow] Redis connected')
  } catch (error) {
    available = false
    console.warn('[EduFlow] Redis unavailable; continuing with in-process fallback:', error?.message || error)
    try { await client.disconnect() } catch {}
    client = null
  }
  return client
}

export function redisClient() {
  return available && client?.isReady ? client : null
}

export function redisStatus() {
  return {
    configured: Boolean(process.env.REDIS_URL),
    connected: Boolean(available && client?.isReady),
  }
}

export async function closeRedis() {
  if (!client) return
  try { await client.quit() } catch {}
  client = null
  available = false
}
