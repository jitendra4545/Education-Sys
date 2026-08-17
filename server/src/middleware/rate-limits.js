import rateLimit from 'express-rate-limit'
import { RedisStore } from 'rate-limit-redis'
import { redisClient } from '../config/redis.js'

function store(prefix) {
  const client = redisClient()
  if (!client) return undefined
  return new RedisStore({
    sendCommand: (...args) => client.sendCommand(args),
    prefix: `eduflow:ratelimit:${prefix}:`,
  })
}

function limiter({ windowMs, limit, prefix, keyGenerator, skipSuccessfulRequests = false, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: store(prefix),
    keyGenerator,
    skipSuccessfulRequests,
    message: { message: message || 'Too many requests. Please try again shortly.' },
  })
}

export function apiRateLimiter() {
  return limiter({ windowMs: 60_000, limit: Number(process.env.API_RATE_LIMIT_PER_MINUTE || 600), prefix: 'api' })
}

export function loginIpRateLimiter() {
  return limiter({
    windowMs: 15 * 60_000,
    limit: Number(process.env.LOGIN_IP_LIMIT_15_MIN || 80),
    prefix: 'login-ip',
    skipSuccessfulRequests: true,
    message: 'Too many login attempts from this network. Please wait and try again.',
  })
}

export function loginAccountRateLimiter() {
  return limiter({
    windowMs: 15 * 60_000,
    limit: Number(process.env.LOGIN_ACCOUNT_LIMIT_15_MIN || 12),
    prefix: 'login-account',
    keyGenerator: (req) => `email:${String(req.body?.email || 'unknown').trim().toLowerCase()}`,
    skipSuccessfulRequests: true,
    message: 'Too many failed attempts for this account. Please wait before trying again.',
  })
}

export function writeRateLimiter() {
  return limiter({
    windowMs: 60_000,
    limit: Number(process.env.WRITE_RATE_LIMIT_PER_MINUTE || 180),
    prefix: 'write',
    keyGenerator: (req) => `user:${req.user?._id || req.user?.email || 'unknown'}`,
    message: 'Too many updates in a short period. Please wait a moment and retry.',
  })
}

export function uploadRateLimiter() {
  return limiter({
    windowMs: 15 * 60_000,
    limit: Number(process.env.UPLOAD_RATE_LIMIT_15_MIN || 120),
    prefix: 'upload',
    keyGenerator: (req) => `user:${req.user?._id || req.user?.email || 'unknown'}`,
    message: 'Upload limit reached. Please wait before uploading more files.',
  })
}

export function passwordResetRateLimiter() {
  return limiter({
    windowMs: 60 * 60_000,
    limit: Number(process.env.PASSWORD_RESET_LIMIT_PER_HOUR || 10),
    prefix: 'password-reset',
    message: 'Too many password reset attempts. Please wait before trying again.',
  })
}
