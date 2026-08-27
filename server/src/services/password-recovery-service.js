import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { PasswordResetOtp } from '../models/PasswordResetOtp.js'
import { User } from '../models/User.js'
import { normalizeEmail, otpResendAllowed, passwordPolicy } from '../domain/production-rules.js'
import { sendEmail } from './email-service.js'
import { captureOperationalAlert } from './monitoring-service.js'

const OTP_TTL_MINUTES = () => Math.max(5, Number(process.env.PASSWORD_OTP_TTL_MINUTES || 10))
const OTP_MAX_ATTEMPTS = () => Math.max(3, Number(process.env.PASSWORD_OTP_MAX_ATTEMPTS || 6))
const OTP_RESEND_SECONDS = () => Math.max(30, Number(process.env.PASSWORD_OTP_RESEND_SECONDS || 60))

function otpSecret() {
  const value = process.env.OTP_SECRET || process.env.JWT_SECRET || 'development-otp-secret'
  if (process.env.NODE_ENV === 'production' && value === 'development-otp-secret') throw new Error('OTP_SECRET or JWT_SECRET must be configured in production')
  return value
}

function hashOtp(email, otp) {
  return crypto.createHmac('sha256', otpSecret()).update(`${email}:${otp}`).digest('hex')
}

function safeEqualHex(a, b) {
  try {
    const left = Buffer.from(String(a), 'hex')
    const right = Buffer.from(String(b), 'hex')
    return left.length === right.length && crypto.timingSafeEqual(left, right)
  } catch { return false }
}

export async function requestPasswordOtp(rawEmail) {
  const email = normalizeEmail(rawEmail)
  if (!email) return { accepted: true }
  const user = await User.findOne({ email, active: true }).lean()
  if (!user) return { accepted: true }

  // Per-account resend cooldown complements the route-level/IP rate limit without revealing account existence.
  const existing = await PasswordResetOtp.findOne({ email }).select({ lastSentAt: 1, _id: 0 }).lean()
  if (existing && !otpResendAllowed(existing.lastSentAt, new Date(), OTP_RESEND_SECONDS())) return { accepted: true }

  const otp = String(crypto.randomInt(100000, 1000000))
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES() * 60_000)
  await PasswordResetOtp.findOneAndUpdate(
    { email },
    { $set: { otpHash: hashOtp(email, otp), attempts: 0, expiresAt, lastSentAt: new Date() } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  )

  try {
    await sendEmail({
      to: email,
      subject: 'Your EduPro password reset code',
      text: `Your EduPro password reset code is ${otp}. It expires in ${OTP_TTL_MINUTES()} minutes. If you did not request this, ignore this email.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px"><h2 style="margin:0 0 12px">EduPro password recovery</h2><p>Use this one-time code to reset your password:</p><div style="font-size:30px;font-weight:700;letter-spacing:8px;padding:18px;background:#f4f5f8;border-radius:12px;text-align:center">${otp}</div><p style="color:#60646c">This code expires in ${OTP_TTL_MINUTES()} minutes and can only be used once. If you did not request a reset, you can ignore this email.</p></div>`,
    })
  } catch (error) {
    await PasswordResetOtp.deleteOne({ email }).catch(() => undefined)
    captureOperationalAlert(error, { key: 'password-recovery-email', area: 'authentication', emailDomain: email.split('@')[1] || '' }).catch(() => undefined)
  }
  return { accepted: true }
}

export async function confirmPasswordOtp(rawEmail, rawOtp, newPassword) {
  const email = normalizeEmail(rawEmail)
  const otp = String(rawOtp || '').trim()
  const policy = passwordPolicy(newPassword)
  if (!policy.ok) {
    const error = new Error(policy.message)
    error.status = 400
    error.code = 'PASSWORD_POLICY'
    throw error
  }
  if (!/^\d{6}$/.test(otp)) {
    const error = new Error('The verification code is invalid or expired')
    error.status = 400
    error.code = 'INVALID_OTP'
    throw error
  }

  const record = await PasswordResetOtp.findOne({ email })
  if (!record || record.expiresAt.getTime() < Date.now() || record.attempts >= OTP_MAX_ATTEMPTS()) {
    if (record) await PasswordResetOtp.deleteOne({ _id: record._id })
    const error = new Error('The verification code is invalid or expired')
    error.status = 400
    error.code = 'INVALID_OTP'
    throw error
  }

  const submittedHash = hashOtp(email, otp)
  if (!safeEqualHex(record.otpHash, submittedHash)) {
    record.attempts += 1
    await record.save()
    const error = new Error('The verification code is invalid or expired')
    error.status = 400
    error.code = 'INVALID_OTP'
    throw error
  }

  const user = await User.findOne({ email, active: true })
  if (!user) {
    await PasswordResetOtp.deleteOne({ _id: record._id })
    const error = new Error('The verification code is invalid or expired')
    error.status = 400
    error.code = 'INVALID_OTP'
    throw error
  }

  user.passwordHash = await bcrypt.hash(String(newPassword), 12)
  user.passwordVersion = Number(user.passwordVersion || 0) + 1
  await user.save()
  await PasswordResetOtp.deleteOne({ _id: record._id })
  return { message: 'Password reset successfully' }
}
