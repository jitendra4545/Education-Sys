import { School } from '../models/School.js'
import { cacheDelete, cacheRemember } from './cache-service.js'
import { accessStateForSchoolRules } from '../domain/production-rules.js'

export function accessStateForSchool(school, now = new Date()) { return accessStateForSchoolRules(school, now) }

export async function getSchoolAccess(schoolId) {
  // Cache the school document briefly, but calculate expiry against the current clock on every request.
  // This reduces repeated MongoDB reads without allowing a cached access decision to outlive its date.
  const school = await cacheRemember(`school-access:${schoolId}`, Number(process.env.SCHOOL_ACCESS_CACHE_TTL_SECONDS || 10), () => School.findOne({ appId: schoolId }).lean())
  const access = accessStateForSchool(school)
  return { school, access }
}

export async function invalidateSchoolAccessCache(schoolId) {
  if (schoolId) await cacheDelete(`school-access:${schoolId}`)
}

export function subscriptionBlockedPayload(school, access) {
  return {
    code: access.code,
    message: access.message,
    schoolName: school?.name || 'Institution',
    accessStartsAt: school?.accessStartsAt || null,
    accessEndsAt: school?.accessEndsAt || null,
    onboardingFee: Number(school?.onboardingFee || 0),
    onboardingPaid: Boolean(school?.onboardingPaid),
    subscriptionPlan: school?.subscriptionPlan || 'Growth',
    studentLimit: Number(school?.studentLimit || 500),
    subscriptionFee: Number(school?.subscriptionFee || 0),
    subscriptionCycle: school?.subscriptionCycle || 'Yearly',
    supportPhone: process.env.SUPPORT_PHONE || '+91 90000 00000',
  }
}
