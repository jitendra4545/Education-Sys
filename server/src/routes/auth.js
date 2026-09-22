import express from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { User } from '../models/User.js'
import { readRestrictedState, readState } from '../services/state-service.js'
import { authRequired, jwtSecret } from '../middleware/auth.js'
import { getSchoolAccess, subscriptionBlockedPayload } from '../services/subscription-service.js'
import { confirmPasswordOtp, requestPasswordOtp } from '../services/password-recovery-service.js'
import { passwordPolicy } from '../domain/production-rules.js'
import { emailDeliveryStatus } from '../services/email-service.js'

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
      return res.status(403).json({ code: 'ACCOUNT_INACTIVE', message: 'This account is inactive. Contact your Institution Administrator or the EduPro Team.' })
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
      { sub: user._id.toString(), role: user.role, schoolId: user.schoolId, teacherId: user.teacherId, pv: Number(user.passwordVersion || 0) },
      jwtSecret(),
      { expiresIn: '12h' },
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
    const policy = passwordPolicy(newPassword)
    if (!currentPassword || !newPassword || !policy.ok) {
      return res.status(400).json({ message: !currentPassword ? 'Current password is required' : policy.message })
    }
    const user = await User.findById(req.user._id)
    if (!user || !(await bcrypt.compare(String(currentPassword), user.passwordHash))) {
      return res.status(400).json({ message: 'Current password is incorrect' })
    }
    user.passwordHash = await bcrypt.hash(String(newPassword), 12)
    user.passwordVersion = Number(user.passwordVersion || 0) + 1
    await user.save()
    res.json({ message: 'Password changed successfully' })
  } catch (error) { next(error) }
})

authRouter.post('/password-recovery/request', async (req, res, next) => {
  try {
    if (!emailDeliveryStatus().configured) return res.status(503).json({ code: 'EMAIL_NOT_CONFIGURED', message: 'Password recovery email is not configured on this deployment.' })
    await requestPasswordOtp(req.body?.email)
    // Deliberately generic to avoid revealing whether an account exists.
    res.status(202).json({ message: 'If an active EduPro account exists for that email, a verification code has been sent.' })
  } catch (error) { next(error) }
})

authRouter.post('/password-recovery/confirm', async (req, res, next) => {
  try {
    const { email, otp, newPassword } = req.body || {}
    if (!email || !otp || !newPassword) return res.status(400).json({ message: 'Email, verification code and new password are required' })
    res.json(await confirmPasswordOtp(email, otp, newPassword))
  } catch (error) { next(error) }
})

// Removed insecure legacy reset behavior. Older clients receive an explicit upgrade response.
authRouter.post('/reset', (_req, res) => res.status(410).json({ code: 'OTP_REQUIRED', message: 'Password recovery now requires the email verification code flow.' }))
