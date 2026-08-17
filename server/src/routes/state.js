import express from 'express'
import { authRequired, requireActiveSchool } from '../middleware/auth.js'
import { writeRateLimiter } from '../middleware/rate-limits.js'
import { readState, writeState } from '../services/state-service.js'

export const stateRouter = express.Router()
stateRouter.use(authRequired, requireActiveSchool)

stateRouter.get('/', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-cache')
    res.json({ db: await readState(req.user) })
  } catch (error) { next(error) }
})

stateRouter.put('/', writeRateLimiter(), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    res.json({ db: await writeState(req.user, req.body?.db) })
  } catch (error) { next(error) }
})
