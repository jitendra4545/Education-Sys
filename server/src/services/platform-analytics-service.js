import { School } from '../models/School.js'
import { Workspace } from '../models/Workspace.js'
import { WorkspaceSection } from '../models/WorkspaceSection.js'
import { billingState, schoolPerformance } from '../domain/analytics-rules.js'

const ANALYTICS_SECTIONS = ['students', 'teachers', 'attendance', 'payments', 'exams', 'marks']

function emptyWorkspace() {
  return { students: [], teachers: [], attendance: [], payments: [], exams: [], marks: [] }
}

async function readAnalyticsWorkspaces(schoolIds) {
  const result = Object.fromEntries(schoolIds.map((schoolId) => [schoolId, emptyWorkspace()]))
  if (!schoolIds.length) return result

  const docs = await WorkspaceSection.find({ schoolId: { $in: schoolIds }, section: { $in: ANALYTICS_SECTIONS } })
    .select({ schoolId: 1, section: 1, data: 1, _id: 0 }).lean()
  const schoolsWithSections = new Set()
  for (const doc of docs) {
    schoolsWithSections.add(doc.schoolId)
    if (result[doc.schoolId] && ANALYTICS_SECTIONS.includes(doc.section)) result[doc.schoolId][doc.section] = doc.data || (doc.section === 'subjects' ? {} : [])
  }

  const missing = schoolIds.filter((schoolId) => !schoolsWithSections.has(schoolId))
  if (missing.length) {
    const legacy = await Workspace.find({ schoolId: { $in: missing } }).select({ schoolId: 1, data: 1, _id: 0 }).lean()
    for (const item of legacy) {
      for (const section of ANALYTICS_SECTIONS) result[item.schoolId][section] = item.data?.[section] || []
    }
  }
  return result
}

export async function getPlatformAnalytics(now = new Date()) {
  const schoolDocs = await School.find({}).sort({ createdAt: -1 }).lean()
  const schoolIds = schoolDocs.map((school) => school.appId)
  const workspaces = await readAnalyticsWorkspaces(schoolIds)

  const schools = schoolDocs.map((school) => {
    const billing = billingState(school, now)
    const performance = schoolPerformance(school, workspaces[school.appId] || emptyWorkspace())
    return {
      id: school.appId,
      name: school.name,
      code: school.code,
      city: school.city,
      active: Boolean(school.active),
      subscriptionPlan: school.subscriptionPlan || 'Growth',
      subscriptionCycle: school.subscriptionCycle || 'Yearly',
      subscriptionFee: Number(school.subscriptionFee || 0),
      onboardingFee: Number(school.onboardingFee || 0),
      onboardingPaid: Boolean(school.onboardingPaid),
      accessStartsAt: school.accessStartsAt || null,
      accessEndsAt: school.accessEndsAt || null,
      billing: {
        status: billing.status,
        pending: billing.pending,
        pendingAmount: billing.pendingAmount,
        reason: billing.reason,
        paidTotal: billing.paidTotal,
        daysToExpiry: billing.daysToExpiry,
        latestPayment: billing.latest ? { amount: Number(billing.latest.amount || 0), paidAt: billing.latest.paidAt, type: billing.latest.type, method: billing.latest.method || 'Manual' } : null,
      },
      performance,
    }
  })

  const payments = schoolDocs.flatMap((school) => (school.subscriptionPayments || []).map((payment) => ({ ...payment, schoolId: school.appId })))
  const totalRevenue = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  const currentSchools = schools.filter((school) => ['Current', 'Renewal due soon'].includes(school.billing.status)).length
  const pendingSchools = schools.filter((school) => school.billing.pending).length
  const schoolsWithPayments = schools.filter((school) => school.billing.paidTotal > 0).length
  const pendingAmount = schools.reduce((sum, school) => sum + Number(school.billing.pendingAmount || 0), 0)

  return {
    generatedAt: now.toISOString(),
    summary: { totalSchools: schools.length, schoolsWithPayments, currentSchools, pendingSchools, totalRevenue, pendingAmount },
    schools,
  }
}

