import express from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { User } from '../models/User.js'
import { readRestrictedState, readState } from '../services/state-service.js'
import { authRequired, jwtSecret } from '../middleware/auth.js'
import { getSchoolAccess, subscriptionBlockedPayload } from '../services/subscription-service.js'

export const authRouter = express.Router()

authRouter.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {}
    if (!email || !password) return res.status(400).json({ message: 'Email and password are required' })
    const normalizedEmail = String(email).trim().toLowerCase()
    const user = await User.findOne({ email: normalizedEmail })
    if (!user) {
      return res.status(401).json({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password. Check the account email and try again.' })
    }
    if (!user.active) {
      return res.status(403).json({ code: 'ACCOUNT_INACTIVE', message: 'This account is inactive. Contact your School Administrator or the EduPro Team.' })
    }
    const passwordMatches = await bcrypt.compare(String(password), user.passwordHash)
    if (!passwordMatches) {
      return res.status(401).json({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password. Passwords are case-sensitive.' })
    }
    let schoolAccessEndsAt
    let schoolAccessRestriction = null
    let schoolDoc = null
    if (user.role !== 'Administrator') {
      const { school, access } = await getSchoolAccess(user.schoolId)
      schoolDoc = school
      schoolAccessEndsAt = school?.accessEndsAt || undefined
      if (!access.allowed) schoolAccessRestriction = subscriptionBlockedPayload(school, access)
    }
    const token = jwt.sign(
      { sub: user._id.toString(), role: user.role, schoolId: user.schoolId, teacherId: user.teacherId },
      jwtSecret(),
      { expiresIn: process.env.JWT_EXPIRES_IN || '12h' },
    )
    const session = {
      role: user.role,
      name: user.name,
      email: user.email,
      ...(user.schoolId ? { schoolId: user.schoolId } : {}),
      ...(user.teacherId ? { teacherId: user.teacherId } : {}),
      ...(schoolAccessEndsAt ? { schoolAccessEndsAt } : {}),
      ...(schoolAccessRestriction ? {
        schoolAccessRestricted: true,
        schoolAccessCode: schoolAccessRestriction.code,
        schoolAccessMessage: schoolAccessRestriction.message,
        schoolSupportPhone: schoolAccessRestriction.supportPhone,
      } : {}),
    }
    const db = schoolAccessRestriction
      ? readRestrictedState(user.toObject(), schoolDoc)
      : await readState(user.toObject())
    res.json({ token, session, db, accessRestriction: schoolAccessRestriction })
  } catch (error) { next(error) }
})

authRouter.post('/change-password', authRequired, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {}
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ message: 'Current password and a new password of at least 8 characters are required' })
    }
    const user = await User.findById(req.user._id)
    if (!user || !(await bcrypt.compare(String(currentPassword), user.passwordHash))) {
      return res.status(400).json({ message: 'Current password is incorrect' })
    }
    user.passwordHash = await bcrypt.hash(String(newPassword), 12)
    await user.save()
    res.json({ message: 'Password changed successfully' })
  } catch (error) { next(error) }
})

authRouter.post('/reset', async (req, res, next) => {
  try {
    if (process.env.ALLOW_PASSWORD_RESET !== 'true') {
      return res.status(501).json({ message: 'Password recovery is disabled until verified email/OTP recovery is configured.' })
    }
    const { email, newPassword } = req.body || {}
    if (!email || !newPassword || String(newPassword).length < 8) return res.status(400).json({ message: 'A password of at least 8 characters is required' })
    const user = await User.findOne({ email: String(email).trim().toLowerCase() })
    if (!user) return res.status(404).json({ message: 'Account not found' })
    user.passwordHash = await bcrypt.hash(String(newPassword), 12)
    await user.save()
    res.json({ message: 'Password reset successfully' })
  } catch (error) { next(error) }
})
