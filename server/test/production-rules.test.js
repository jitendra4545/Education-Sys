import test from 'node:test'
import assert from 'node:assert/strict'
import {
  accessStateForSchoolRules,
  canAccessTenant,
  daysUntilDate,
  mergeTeacherOwned,
  otpResendAllowed,
  passwordPolicy,
  passwordVersionMatches,
  subscriptionReminderThreshold,
  timetableConflict,
  timesOverlap,
  validateOptionalFees,
  validateTimetableEntry,
} from '../src/domain/production-rules.js'

test('password policy requires 8+ chars with a letter and number', () => {
  assert.equal(passwordPolicy('short1').ok, false)
  assert.equal(passwordPolicy('abcdefgh').ok, false)
  assert.equal(passwordPolicy('EduPro2026').ok, true)
})

test('OTP resend cooldown and password-version session invalidation rules are enforced', () => {
  const now = new Date('2026-08-27T12:00:00Z')
  assert.equal(otpResendAllowed(new Date('2026-08-27T11:59:30Z'), now, 60), false)
  assert.equal(otpResendAllowed(new Date('2026-08-27T11:58:00Z'), now, 60), true)
  assert.equal(passwordVersionMatches(2, 2), true)
  assert.equal(passwordVersionMatches(2, 1), false)
  assert.equal(passwordVersionMatches(undefined, undefined), true)
})

test('subscription reminders trigger only at 30, 15, 7 and 1 days', () => {
  const now = new Date('2026-08-01T12:00:00Z')
  assert.equal(subscriptionReminderThreshold('2026-08-31', now), 30)
  assert.equal(subscriptionReminderThreshold('2026-08-16', now), 15)
  assert.equal(subscriptionReminderThreshold('2026-08-08', now), 7)
  assert.equal(subscriptionReminderThreshold('2026-08-02', now), 1)
  assert.equal(subscriptionReminderThreshold('2026-08-10', now), null)
  assert.equal(daysUntilDate('2026-08-31', now), 30)
})

test('time overlap detects intersecting periods but allows adjacent periods', () => {
  assert.equal(timesOverlap('09:00', '10:00', '09:30', '10:30'), true)
  assert.equal(timesOverlap('09:00', '10:00', '10:00', '11:00'), false)
})

test('timetable conflict blocks same teacher or same class at overlapping time', () => {
  const base = { id: 'a', academicYear: '2026-27', day: 'Monday', className: 'Grade 8', section: 'A', subject: 'Math', teacherId: 't1', startTime: '09:00', endTime: '10:00' }
  assert.ok(timetableConflict([base], { ...base, id: 'b', className: 'Grade 9', section: 'A', subject: 'Science', startTime: '09:30', endTime: '10:30' }))
  assert.ok(timetableConflict([base], { ...base, id: 'c', teacherId: 't2', subject: 'English', startTime: '09:30', endTime: '10:30' }))
  assert.equal(timetableConflict([base], { ...base, id: 'd', teacherId: 't2', className: 'Grade 9', startTime: '10:00', endTime: '11:00' }), null)
})

test('timetable validation requires complete periods and ordered times', () => {
  const valid = { id: 'a', academicYear: '2026-27', day: 'Monday', className: '8', section: 'A', subject: 'Math', teacherId: 't1', startTime: '09:00', endTime: '10:00' }
  assert.equal(validateTimetableEntry(valid).ok, true)
  assert.equal(validateTimetableEntry({ ...valid, endTime: '08:00' }).ok, false)
})

test('optional fees can be zero but never negative', () => {
  assert.equal(validateOptionalFees({ name: 'A', admissionFee: 0, vehicleFee: 1500 }).ok, true)
  assert.equal(validateOptionalFees({ name: 'A', admissionFee: -1 }).ok, false)
  assert.equal(validateOptionalFees({ name: 'A', vehicleFee: -1 }).ok, false)
})

test('teacher-owned merge cannot overwrite another teacher records', () => {
  const existing = [
    { id: 'own', teacherId: 't1', value: 1 },
    { id: 'other', teacherId: 't2', value: 2 },
  ]
  const proposed = [
    { id: 'own', teacherId: 't1', value: 10 },
    { id: 'other', teacherId: 't1', value: 999 },
    { id: 'new-own', teacherId: 't1', value: 3 },
    { id: 'new-other', teacherId: 't2', value: 4 },
  ]
  const merged = mergeTeacherOwned(existing, proposed, 't1')
  assert.equal(merged.find((item) => item.id === 'own').value, 10)
  assert.equal(merged.find((item) => item.id === 'other').teacherId, 't2')
  assert.equal(merged.find((item) => item.id === 'other').value, 2)
  assert.ok(merged.some((item) => item.id === 'new-own'))
  assert.equal(merged.some((item) => item.id === 'new-other'), false)
})

test('tenant access policy separates school users while allowing platform Administrator', () => {
  assert.equal(canAccessTenant({ role: 'School Admin', schoolId: 's1' }, 's1'), true)
  assert.equal(canAccessTenant({ role: 'School Admin', schoolId: 's1' }, 's2'), false)
  assert.equal(canAccessTenant({ role: 'Teacher', schoolId: 's1' }, 's2'), false)
  assert.equal(canAccessTenant({ role: 'Administrator' }, 's2'), true)
})

test('subscription access allows active paid schools and blocks expired/suspended ones', () => {
  const now = new Date('2026-08-27T12:00:00Z')
  const active = { active: true, onboardingPaid: true, accessStartsAt: '2026-08-01', accessEndsAt: '2026-09-30' }
  assert.equal(accessStateForSchoolRules(active, now).allowed, true)
  assert.equal(accessStateForSchoolRules({ ...active, accessEndsAt: '2026-08-20' }, now).code, 'SUBSCRIPTION_EXPIRED')
  assert.equal(accessStateForSchoolRules({ ...active, active: false }, now).code, 'SCHOOL_SUSPENDED')
  assert.equal(accessStateForSchoolRules({ ...active, onboardingPaid: false }, now).code, 'ONBOARDING_PAYMENT_REQUIRED')
})

test('sales CRM requires a lost reason and accepts every production pipeline stage', async () => {
  const { SALES_STAGES, validateSalesLead } = await import('../src/domain/sales-rules.js')
  assert.deepEqual(SALES_STAGES, ['LEAD', 'CONTACTED', 'MEETING SCHEDULED', 'DEMO COMPLETED', 'TRIAL', 'FOLLOW-UP', 'WON', 'LOST', 'RENEWAL'])
  assert.equal(validateSalesLead({ schoolName: 'ABC School', stage: 'TRIAL' }).ok, true)
  assert.equal(validateSalesLead({ schoolName: 'ABC School', stage: 'LOST' }).ok, false)
  assert.equal(validateSalesLead({ schoolName: 'ABC School', stage: 'LOST', lostReason: 'Too expensive' }).ok, true)
})

test('Administrator analytics separates current, onboarding-pending and renewal-overdue schools', async () => {
  const analyticsRules = await import('../src/domain/analytics-rules.js')
  const now = new Date('2026-08-27T12:00:00Z')
  const base = { active: true, onboardingPaid: true, accessEndsAt: '2026-09-30', subscriptionFee: 5000, onboardingFee: 1000, subscriptionPayments: [{ amount: 5000, paidAt: '2026-08-01', type: 'Subscription' }] }
  assert.equal(analyticsRules.billingState(base, now).status, 'Current')
  assert.equal(analyticsRules.billingState({ ...base, onboardingPaid: false }, now).status, 'Onboarding pending')
  assert.equal(analyticsRules.billingState({ ...base, accessEndsAt: '2026-08-20' }, now).status, 'Renewal overdue')
  assert.equal(analyticsRules.billingState({ ...base, accessEndsAt: '2026-09-03' }, now).status, 'Renewal due soon')
})

test('Administrator school-performance analytics returns aggregate monthly metrics only', async () => {
  const analyticsRules = await import('../src/domain/analytics-rules.js')
  const school = { activeAcademicYear: '2026-27', academicStartMonth: 4 }
  const data = {
    students: [{ id: 's1', status: 'Active', admissionDate: '2026-08-02' }],
    teachers: [{ id: 't1', status: 'Active' }],
    attendance: [{ academicYear: '2026-27', date: '2026-08-10', records: { s1: 'Present' } }],
    payments: [{ date: '2026-08-11', amount: 2500 }],
    marks: [{ academicYear: '2026-27', updatedAt: new Date('2026-08-12T12:00:00Z').getTime(), scores: { Math: { obtained: 80, maximum: 100 } } }],
  }
  const result = analyticsRules.schoolPerformance(school, data)
  assert.equal(result.students, 1)
  assert.equal(result.teachers, 1)
  assert.equal(result.attendancePct, 100)
  assert.equal(result.academicAverage, 80)
  assert.equal(result.feeCollected, 2500)
  const aug = result.monthly.find((month) => month.key === '2026-08')
  assert.equal(aug.admissions, 1)
  assert.equal(aug.feeCollected, 2500)
})
