import { School } from '../models/School.js'
import { cacheDelete, cacheRemember } from './cache-service.js'

export function accessStateForSchool(school, now = new Date()) {
  if (!school) return { allowed: false, code: 'SCHOOL_NOT_FOUND', message: 'School account was not found.' }
  if (!school.active) return { allowed: false, code: 'SCHOOL_SUSPENDED', message: 'This school account has been suspended. Please contact the EduPro Team.' }
  if (!school.onboardingPaid) {
    return {
      allowed: false,
      code: 'ONBOARDING_PAYMENT_REQUIRED',
      message: 'Onboarding payment is pending. Please contact the EduPro Team to complete onboarding and activate service.',
    }
  }
  if (!school.accessEndsAt) {
    return {
      allowed: false,
      code: 'SUBSCRIPTION_REQUIRED',
      message: 'No active subscription period is configured. Please contact the EduPro Team to activate service.',
    }
  }
  const start = school.accessStartsAt ? new Date(`${school.accessStartsAt}T00:00:00`) : null
  const end = new Date(`${school.accessEndsAt}T23:59:59`)
  if (start && !Number.isNaN(start.getTime()) && start.getTime() > now.getTime()) {
    return { allowed: false, code: 'ACCESS_NOT_STARTED', message: `School access starts on ${school.accessStartsAt}.` }
  }
  if (Number.isNaN(end.getTime()) || end.getTime() < now.getTime()) {
    return {
      allowed: false,
      code: 'SUBSCRIPTION_EXPIRED',
      message: `Your EduFlow subscription expired on ${school.accessEndsAt}. Please contact the EduPro Team to renew service.`,
    }
  }
  return { allowed: true, code: 'ACTIVE', message: 'School access is active.' }
}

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
    schoolName: school?.name || 'School',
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
