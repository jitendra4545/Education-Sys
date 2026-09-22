export const SUBSCRIPTION_REMINDER_DAYS = [30, 15, 7, 1]

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase()
}

export function passwordPolicy(value) {
  const password = String(value || '')
  if (password.length < 8) return { ok: false, message: 'Password must be at least 8 characters' }
  if (password.length > 128) return { ok: false, message: 'Password is too long' }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return { ok: false, message: 'Password must include at least one letter and one number' }
  return { ok: true, message: 'Password meets the minimum policy' }
}

export function otpResendAllowed(lastSentAt, now = new Date(), cooldownSeconds = 60) {
  if (!lastSentAt) return true
  const sentAt = new Date(lastSentAt)
  if (Number.isNaN(sentAt.getTime())) return true
  return now.getTime() - sentAt.getTime() >= Math.max(1, Number(cooldownSeconds || 60)) * 1000
}

export function passwordVersionMatches(userVersion, tokenVersion) {
  return Number(userVersion || 0) === Number(tokenVersion || 0)
}

export function daysUntilDate(dateString, now = new Date()) {
  if (!dateString) return null
  const target = new Date(`${dateString}T23:59:59.999`)
  if (Number.isNaN(target.getTime())) return null
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate())
  return Math.round((targetDay.getTime() - today.getTime()) / 86400000)
}

export function subscriptionReminderThreshold(dateString, now = new Date()) {
  const days = daysUntilDate(dateString, now)
  return SUBSCRIPTION_REMINDER_DAYS.includes(days) ? days : null
}

export function timesOverlap(startA, endA, startB, endB) {
  return String(startA) < String(endB) && String(startB) < String(endA)
}

export function timetableConflict(entries = [], candidate, ignoreId = null) {
  if (!candidate) return null
  return entries.find((entry) => {
    if (ignoreId && entry.id === ignoreId) return false
    if (entry.academicYear !== candidate.academicYear || entry.day !== candidate.day) return false
    if (!timesOverlap(entry.startTime, entry.endTime, candidate.startTime, candidate.endTime)) return false
    const sameTeacher = Boolean(candidate.teacherId && entry.teacherId === candidate.teacherId)
    const sameClass = entry.className === candidate.className && entry.section === candidate.section
    return sameTeacher || sameClass
  }) || null
}

export function validateTimetableEntry(entry) {
  if (!entry?.id || !entry?.academicYear || !entry?.day || !entry?.className || !entry?.section || !entry?.subject || !entry?.teacherId || !entry?.startTime || !entry?.endTime) {
    return { ok: false, message: 'Timetable entries require academic year, day, class, section, subject, teacher and time' }
  }
  if (String(entry.startTime) >= String(entry.endTime)) return { ok: false, message: 'Timetable end time must be after start time' }
  return { ok: true }
}

export function validateOptionalFees(student) {
  const admissionFee = Number(student?.admissionFee || 0)
  const vehicleFee = Number(student?.vehicleFee || 0)
  if (admissionFee < 0) return { ok: false, message: `Admission fee cannot be negative for ${student?.name || student?.admissionNo || 'student'}` }
  if (vehicleFee < 0) return { ok: false, message: `Vehicle fee cannot be negative for ${student?.name || student?.admissionNo || 'student'}` }
  return { ok: true }
}

export function canAccessTenant(user, schoolId) {
  if (!user) return false
  if (user.role === 'Administrator') return true
  return Boolean(user.schoolId && schoolId && user.schoolId === schoolId)
}


export function mergeTeacherOwned(existing = [], proposed = [], teacherId, ownerField = 'teacherId') {
  const proposedById = new Map(proposed.map((item) => [item.id, item]))
  const result = existing.map((item) => {
    if (item[ownerField] !== teacherId) return item
    const replacement = proposedById.get(item.id)
    return replacement && replacement[ownerField] === teacherId ? replacement : item
  })
  const existingIds = new Set(existing.map((item) => item.id))
  for (const item of proposed) {
    if (!existingIds.has(item.id) && item[ownerField] === teacherId) result.push(item)
  }
  return result
}


export function accessStateForSchoolRules(school, now = new Date()) {
  if (!school) return { allowed: false, code: 'SCHOOL_NOT_FOUND', message: 'Institution account was not found.' }
  if (!school.active) return { allowed: false, code: 'SCHOOL_SUSPENDED', message: 'This institution account has been suspended. Please contact the EduPro Team.' }
  if (!school.onboardingPaid) return { allowed: false, code: 'ONBOARDING_PAYMENT_REQUIRED', message: 'Onboarding payment is pending. Please contact the EduPro Team to complete onboarding and activate service.' }
  if (!school.accessEndsAt) return { allowed: false, code: 'SUBSCRIPTION_REQUIRED', message: 'No active subscription period is configured. Please contact the EduPro Team to activate service.' }
  const start = school.accessStartsAt ? new Date(`${school.accessStartsAt}T00:00:00`) : null
  const end = new Date(`${school.accessEndsAt}T23:59:59`)
  if (start && !Number.isNaN(start.getTime()) && start.getTime() > now.getTime()) return { allowed: false, code: 'ACCESS_NOT_STARTED', message: `Institution access starts on ${school.accessStartsAt}.` }
  if (Number.isNaN(end.getTime()) || end.getTime() < now.getTime()) return { allowed: false, code: 'SUBSCRIPTION_EXPIRED', message: `Your EduFlow subscription expired on ${school.accessEndsAt}. Please contact the EduPro Team to renew service.` }
  return { allowed: true, code: 'ACTIVE', message: 'Institution access is active.' }
}
