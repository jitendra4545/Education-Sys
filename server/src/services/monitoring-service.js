import { mongoHealth } from '../config/db.js'
import { redisStatus } from '../config/redis.js'
import { emailDeliveryStatus, sendEmail } from './email-service.js'

const recent = []
const lastSent = new Map()
let healthTimer = null

function monitoringConfigured() {
  return Boolean(process.env.ALERT_WEBHOOK_URL || (process.env.ALERT_EMAIL && emailDeliveryStatus().configured))
}

function rememberAlert(alert) {
  recent.unshift(alert)
  if (recent.length > 50) recent.length = 50
}

async function sendWebhook(alert) {
  const url = process.env.ALERT_WEBHOOK_URL
  if (!url) return
  const format = String(process.env.ALERT_WEBHOOK_FORMAT || 'generic').toLowerCase()
  const summary = `[EduPro] ${alert.level.toUpperCase()}: ${alert.message}`
  const body = format === 'discord'
    ? { content: `${summary}\n${JSON.stringify(alert.context || {})}` }
    : format === 'slack'
      ? { text: `${summary}\n\`${JSON.stringify(alert.context || {})}\`` }
      : { service: 'EduPro', ...alert }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), Number(process.env.ALERT_TIMEOUT_MS || 8000))
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal })
  } finally { clearTimeout(timeout) }
}

async function sendAlertEmail(alert) {
  const to = process.env.ALERT_EMAIL
  if (!to || !emailDeliveryStatus().configured) return
  await sendEmail({
    to,
    subject: `[EduPro ${alert.level.toUpperCase()}] ${alert.message}`,
    text: `${alert.message}\n\n${JSON.stringify(alert.context || {}, null, 2)}\n\nTime: ${alert.at}`,
  })
}

export async function captureOperationalAlert(errorOrMessage, context = {}, level = 'error') {
  const message = errorOrMessage instanceof Error ? errorOrMessage.message : String(errorOrMessage || 'Unknown operational error')
  const key = context.key || `${level}:${message}:${context.area || ''}`
  const throttleMs = Number(process.env.ALERT_THROTTLE_MS || 300000)
  const previous = lastSent.get(key) || 0
  const alert = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: new Date().toISOString(), level, message, context: { ...context, stack: errorOrMessage instanceof Error && process.env.NODE_ENV !== 'production' ? errorOrMessage.stack : undefined } }
  rememberAlert(alert)
  if (Date.now() - previous < throttleMs) return alert
  lastSent.set(key, Date.now())
  await Promise.allSettled([sendWebhook(alert), sendAlertEmail(alert)])
  return alert
}

export function monitoringStatus() {
  return {
    configured: monitoringConfigured(),
    webhookConfigured: Boolean(process.env.ALERT_WEBHOOK_URL),
    alertEmailConfigured: Boolean(process.env.ALERT_EMAIL && emailDeliveryStatus().configured),
    recent: recent.slice(0, 10),
  }
}

export function startHealthMonitoring() {
  if (healthTimer) return () => undefined
  const run = async () => {
    const mongo = mongoHealth()
    const redis = redisStatus()
    if (!mongo.connected) await captureOperationalAlert('MongoDB is not connected', { key: 'health:mongo', area: 'database', mongo })
    if (redis.configured && !redis.connected) await captureOperationalAlert('Redis is configured but unavailable; cache/rate limits are using fallback behavior', { key: 'health:redis', area: 'cache', redis }, 'warning')
  }
  const interval = Math.max(30000, Number(process.env.HEALTH_MONITOR_INTERVAL_MS || 60000))
  const startup = setTimeout(() => run().catch(() => undefined), 5000)
  startup.unref?.()
  healthTimer = setInterval(() => run().catch(() => undefined), interval)
  healthTimer.unref?.()
  return () => { clearInterval(healthTimer); healthTimer = null }
}
