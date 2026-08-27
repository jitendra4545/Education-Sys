import express from 'express'
import os from 'node:os'
import { allowRoles, authRequired } from '../middleware/auth.js'
import { cacheStats } from '../services/cache-service.js'
import { mongoHealth } from '../config/db.js'
import { redisStatus } from '../config/redis.js'
import { monitoringStatus } from '../services/monitoring-service.js'
import { emailDeliveryStatus } from '../services/email-service.js'
import { getPlatformAnalytics } from '../services/platform-analytics-service.js'

export const systemRouter = express.Router()
systemRouter.use(authRequired, allowRoles('Administrator'))

systemRouter.get('/stats', (_req, res) => {
  const memory = process.memoryUsage()
  res.json({
    uptimeSeconds: Math.round(process.uptime()),
    node: process.version,
    host: os.hostname(),
    mongo: mongoHealth(),
    redis: redisStatus(),
    cache: cacheStats(),
    email: emailDeliveryStatus(),
    monitoring: monitoringStatus(),
    memory: {
      rssMb: Math.round(memory.rss / 1024 / 1024),
      heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
    },
  })
})


systemRouter.get('/admin-analytics', async (_req, res, next) => {
  try { res.json(await getPlatformAnalytics()) } catch (error) { next(error) }
})
