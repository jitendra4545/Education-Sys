import bcrypt from 'bcryptjs'
import { User } from '../models/User.js'

export const DEFAULT_ADMIN_NAME = process.env.ADMIN_NAME || 'System Administrator'
export const DEFAULT_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'administrator@eduflow.app').trim().toLowerCase()
export const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'EduFlow@2026!'

export async function ensureAdministrator({ resetPassword = false } = {}) {
  // One-time migration for databases created by earlier EduFlow builds.
  await User.collection.updateMany({ role: 'Super Admin' }, { $set: { role: 'Administrator' } })

  let user = await User.findOne({ email: DEFAULT_ADMIN_EMAIL })
  if (!user) {
    user = await User.create({
      name: DEFAULT_ADMIN_NAME,
      email: DEFAULT_ADMIN_EMAIL,
      passwordHash: await bcrypt.hash(DEFAULT_ADMIN_PASSWORD, 12),
      role: 'Administrator',
      active: true,
    })
    console.log(`[EduFlow] Administrator created: ${DEFAULT_ADMIN_EMAIL}`)
    return user
  }

  user.name = DEFAULT_ADMIN_NAME
  user.role = 'Administrator'
  user.schoolId = null
  user.teacherId = null
  user.active = true
  if (resetPassword) {
    user.passwordHash = await bcrypt.hash(DEFAULT_ADMIN_PASSWORD, 12)
    user.passwordVersion = Number(user.passwordVersion || 0) + 1
  }
  await user.save()
  return user
}
