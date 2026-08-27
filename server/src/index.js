import 'dotenv/config'
import cors from 'cors'
import compression from 'compression'
import express from 'express'
import helmet from 'helmet'
import hpp from 'hpp'
import mongoose from 'mongoose'
import pinoHttp from 'pino-http'
import { randomUUID } from 'node:crypto'
import { connectDb, mongoHealth } from './config/db.js'
import { closeRedis, initRedis, redisStatus } from './config/redis.js'
import { authRouter } from './routes/auth.js'
import { stateRouter } from './routes/state.js'
import { uploadsRouter } from './routes/uploads.js'
import { calendarRouter } from './routes/calendar.js'
import { systemRouter } from './routes/system.js'
import { ensureAdministrator } from './services/administrator-service.js'
import { apiRateLimiter, loginAccountRateLimiter, loginIpRateLimiter, passwordResetRateLimiter } from './middleware/rate-limits.js'
import { captureOperationalAlert, startHealthMonitoring } from './services/monitoring-service.js'
import { startSubscriptionReminderScheduler } from './services/subscription-reminder-service.js'

function createApp() {
  const app = express()
  const origins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean)

  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1))
  app.set('etag', 'strong')
  app.disable('x-powered-by')

  app.use(pinoHttp({
    level: process.env.LOG_LEVEL || 'info',
    genReqId(req, res) {
      const existing = req.headers['x-request-id']
      const id = typeof existing === 'string' && existing ? existing : randomUUID()
      res.setHeader('X-Request-Id', id)
      return id
    },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    },
  }))
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
  app.use(cors({ origin: origins, credentials: true, maxAge: 86400 }))
  app.use(compression({ threshold: Number(process.env.COMPRESSION_THRESHOLD_BYTES || 1024) }))
  app.use(hpp())
  app.use(express.json({ limit: process.env.JSON_LIMIT || '15mb' }))
  app.use(express.urlencoded({ extended: false, limit: '1mb' }))

  app.use('/api', apiRateLimiter())
  app.use('/api/auth/login', loginIpRateLimiter(), loginAccountRateLimiter())
  app.use('/api/auth/reset', passwordResetRateLimiter())
  app.use('/api/auth/password-recovery', passwordResetRateLimiter())

  app.get('/api/health/live', (_req, res) => res.json({ ok: true, service: 'EduFlow API' }))
  app.get('/api/health/ready', (_req, res) => {
    const mongo = mongoHealth()
    const redis = redisStatus()
    const ok = mongo.connected
    res.status(ok ? 200 : 503).json({ ok, mongo, redis: { configured: redis.configured, connected: redis.connected } })
  })
  // Backward-compatible health route.
  app.get('/api/health', (_req, res) => res.json({ ok: mongoHealth().connected, service: 'EduFlow API', redis: redisStatus().connected ? 'connected' : 'fallback' }))

  app.use('/api/auth', authRouter)
  app.use('/api/state', stateRouter)
  app.use('/api/uploads', uploadsRouter)
  app.use('/api/calendar', calendarRouter)
  app.use('/api/system', systemRouter)
  app.use((_req, res) => res.status(404).json({ message: 'Route not found' }))
  app.use((error, req, res, _next) => {
    req.log?.error({ err: error }, 'request failed')
    const status = error?.code === 11000 ? 409 : (error?.status || 500)
    if (status >= 500) captureOperationalAlert(error, { key: `http:${req.method}:${req.path}:${status}`, area: 'http', method: req.method, path: req.path, status, requestId: req.id }).catch(() => undefined)
    res.status(status).json({ code: error?.code || undefined, message: status === 409 ? 'A record with the same unique value already exists' : (error.message || 'Server error') })
  })
  return app
}

async function bootstrap() {
  await connectDb()
  await initRedis()
  await ensureAdministrator()

  const app = createApp()
  const stopHealthMonitoring = startHealthMonitoring()
  const stopSubscriptionReminders = startSubscriptionReminderScheduler()
  const port = Number(process.env.PORT || 5000)
  const server = app.listen(port, () => console.log(`[EduFlow] API running on port ${port}`))
  server.keepAliveTimeout = Number(process.env.KEEP_ALIVE_TIMEOUT_MS || 65000)
  server.headersTimeout = Number(process.env.HEADERS_TIMEOUT_MS || 66000)
  server.requestTimeout = Number(process.env.REQUEST_TIMEOUT_MS || 30000)

  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[EduFlow] ${signal} received; shutting down gracefully`)
    server.close(async () => {
      stopHealthMonitoring?.()
      stopSubscriptionReminders?.()
      await closeRedis()
      await mongoose.disconnect()
      process.exit(0)
    })
    setTimeout(() => process.exit(1), Number(process.env.SHUTDOWN_GRACE_MS || 10000)).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

process.on('unhandledRejection', (reason) => {
  const error = reason instanceof Error ? reason : new Error(String(reason))
  console.error('[EduFlow] Unhandled rejection', error)
  captureOperationalAlert(error, { key: 'process:unhandled-rejection', area: 'process' }).catch(() => undefined)
})

process.on('uncaughtExceptionMonitor', (error) => {
  console.error('[EduFlow] Uncaught exception', error)
  captureOperationalAlert(error, { key: 'process:uncaught-exception', area: 'process' }).catch(() => undefined)
})

bootstrap().catch((error) => {
  console.error('[EduFlow] Failed to start', error)
  captureOperationalAlert(error, { key: 'process:bootstrap-failure', area: 'bootstrap' }).finally(() => process.exit(1))
})
