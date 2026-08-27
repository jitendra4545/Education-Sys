import jwt from 'jsonwebtoken'
import { User } from '../models/User.js'
import { getSchoolAccess, subscriptionBlockedPayload } from '../services/subscription-service.js'
import { passwordVersionMatches } from '../domain/production-rules.js'

function jwtSecret() {
  const value = process.env.JWT_SECRET || 'development-secret-change-me'
  if (process.env.NODE_ENV === 'production' && value === 'development-secret-change-me') {
    throw new Error('JWT_SECRET must be configured in production')
  }
  return value
}

export async function authRequired(req, res, next) {
  try {
    const token = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null
    if (!token) return res.status(401).json({ message: 'Authentication required' })
    const payload = jwt.verify(token, jwtSecret())
    const user = await User.findById(payload.sub).lean()
    if (!user || !user.active) return res.status(401).json({ message: 'Account is inactive' })
    if (!passwordVersionMatches(user.passwordVersion, payload.pv)) return res.status(401).json({ message: 'Your password changed. Please sign in again.' })
    req.user = user
    next()
  } catch (error) {
    if (error?.message?.includes('JWT_SECRET')) return next(error)
    return res.status(401).json({ message: 'Invalid or expired session' })
  }
}

export function allowRoles(...roles) {
  return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'Permission denied' })
}

export { jwtSecret }


export async function requireActiveSchool(req, res, next) {
  try {
    if (req.user?.role === 'Administrator') return next()
    const { school, access } = await getSchoolAccess(req.user?.schoolId)
    if (!access.allowed) return res.status(402).json(subscriptionBlockedPayload(school, access))
    req.school = school
    next()
  } catch (error) { next(error) }
}
