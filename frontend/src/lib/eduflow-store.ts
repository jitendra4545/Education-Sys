import { normalizeSubjectData } from './subjects'

export type Role = 'Administrator' | 'School Admin' | 'Teacher'
export type Section = 'Overview' | 'Schools' | 'Sales CRM' | 'Students' | 'Teachers' | 'Attendance' | 'Timetable' | 'Calendar' | 'Fees' | 'Fee Follow-ups' | 'Analytics' | 'Academics' | 'Notices' | 'Reports' | 'History' | 'Audit'
export type FeePlan = 'Monthly' | 'Half-Yearly' | 'Yearly'
export type AttendanceStatus = 'Present' | 'Absent' | 'Late' | 'Leave'
export type SalesStage = 'LEAD' | 'CONTACTED' | 'MEETING SCHEDULED' | 'DEMO COMPLETED' | 'TRIAL' | 'FOLLOW-UP' | 'WON' | 'LOST' | 'RENEWAL'
export type SalesLostReason = 'Too expensive' | 'Already uses software' | 'Not interested' | 'Needs parent app' | 'Needs WhatsApp' | 'Owner unavailable' | 'Follow up later'

export type SalesLead = {
  id: string
  schoolName: string
  contactPerson: string
  phone: string
  email: string
  city: string
  estimatedStudents: number
  stage: SalesStage
  lostReason?: SalesLostReason | ''
  notes: string
  nextFollowUp: string
  source: string
  linkedSchoolId?: string
  createdAt: number
  updatedAt: number
}

export type SubscriptionCycle = 'Monthly' | 'Quarterly' | 'Half-Yearly' | 'Yearly' | 'Custom'
export type SubscriptionPlan = 'Starter' | 'Growth' | 'Pro' | 'Custom'
export type InstitutionType = 'School' | 'College' | 'Institute' | 'Coaching Centre' | 'Tuition Centre' | 'Other'
export type SubscriptionPayment = {
  id: string
  type: 'Onboarding' | 'Subscription'
  amount: number
  paidAt: string
  method: string
  reference: string
  accessFrom?: string
  accessUntil?: string
  notes?: string
  recordedBy: string
}

export type School = {
  id: string
  name: string
  code: string
  institutionType?: InstitutionType
  classLabel?: string
  sectionLabel?: string
  city: string
  address: string
  phone: string
  email: string
  logo?: string
  logoPublicId?: string
  principalName?: string
  principalSignature?: string
  principalSignaturePublicId?: string
  adminName: string
  adminEmail: string
  adminPassword: string
  activeAcademicYear: string
  academicStartMonth: number
  receiptPrefix: string
  active: boolean
  onboardingFee: number
  onboardingPaid: boolean
  onboardingPaidAt?: string
  onboardingFreeDays: number
  subscriptionPlan: SubscriptionPlan
  studentLimit: number
  subscriptionCycle: SubscriptionCycle
  subscriptionFee: number
  customTenureDays: number
  accessStartsAt?: string
  accessEndsAt?: string
  subscriptionPayments: SubscriptionPayment[]
  privacyAcceptedAt?: string
  privacyVersion?: string
  studentCount?: number
  teacherCount?: number
  registeredAt?: string
}

export type StudentDocument = { id: string; name: string; type: string; url?: string; publicId?: string; resourceType?: 'image' | 'raw'; dataUrl?: string; uploadedAt: number }
export type AcademicRecord = { academicYear: string; className: string; section: string; status: 'Active' | 'Promoted' | 'Completed'; date: string }
export type Student = {
  id: string
  admissionNo: string
  name: string
  dob: string
  gender: string
  className: string
  section: string
  roll: string
  admissionDate: string
  parentName: string
  parentPhone: string
  parentEmail: string
  address: string
  feePlan: FeePlan
  annualFee: number
  admissionFee?: number
  vehicleFee?: number
  usesTransport?: boolean
  feeStartMonth: number
  installmentMode?: 'Auto' | 'Custom'
  customInstallmentAmount?: number
  status: 'Active' | 'Archived'
  documents: StudentDocument[]
  academicHistory: AcademicRecord[]
}

export type Teacher = {
  id: string
  employeeId: string
  name: string
  email: string
  password: string
  phone: string
  joiningDate: string
  subjects: string[]
  assignedClasses: string[]
  salary: number
  status: 'Active' | 'Inactive'
}

export type AttendanceSession = {
  id: string
  academicYear: string
  date: string
  className: string
  section: string
  records: Record<string, AttendanceStatus>
  teacherId?: string
  teacherName: string
  role: Role
  createdAt: number
  updatedAt: number
}

export type Payment = {
  id: string
  receiptNo: string
  studentId: string
  installmentKey: string
  installmentLabel: string
  amount: number
  date: string
  method: string
  reference: string
  recordedBy: string
  createdAt: number
}

export type Exam = {
  id: string
  name: string
  frequency: 'Monthly' | 'Quarterly' | 'Half-Yearly' | 'Annual' | 'Custom'
  period: string
  academicYear: string
  weightage: number
  startDate?: string
  endDate?: string
  status: 'Draft' | 'Published'
  subjects?: string[]
  classSections?: string[]
}

export type MarkRecord = {
  id: string
  studentId: string
  examId: string
  academicYear: string
  scores: Record<string, { obtained: number; maximum: number }>
  teacherId?: string
  teacherName: string
  updatedAt: number
}

export type TimetableEntry = {
  id: string
  academicYear: string
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  className: string
  section: string
  subject: string
  teacherId: string
  teacherName: string
  startTime: string
  endTime: string
  room?: string
  createdAt: number
  updatedAt: number
}

export type SalaryPayment = {
  id: string
  teacherId: string
  month: string
  amount: number
  date: string
  method: string
  reference: string
  recordedBy: string
}

export type AuditEvent = { id: string; user: string; role: Role; action: string; entity: string; entityId?: string; time: number }
export type NotificationItem = { id: string; title: string; detail: string; section: Section; read: boolean; createdAt: number }
export type Notice = { id: string; title: string; message: string; audience: 'All staff' | 'Teachers' | 'Selected teachers'; teacherIds: string[]; priority: 'Normal' | 'Important' | 'Urgent'; publishAt: string; expiresAt?: string; requiresAcknowledgement: boolean; createdBy: string; createdAt: number; acknowledgements: Array<{ teacherId: string; userName: string; at: number }> }
export type CalendarEvent = { isDefault?: boolean; source?: 'sunday' | 'national' | 'calendarific'; id: string; schoolId?: string; title: string; description: string; type: 'Holiday' | 'Event' | 'Exam' | 'Meeting' | 'Reminder'; startDate: string; endDate: string; allDay: boolean; visibility: 'All' | 'School'; createdBy: string; createdByRole: Role }

export type FeeFollowUp = {
  id: string; studentId: string; installmentKey: string; academicYear: string;
  outcome: 'Contacted' | 'No response' | 'Promised payment' | 'Closed';
  note: string; nextFollowUp: string; promisedDate: string; assignedTo: string;
  recordedBy: string; createdAt: number;
}
export type SchoolData = {
  attendanceDrafts?: AttendanceSession[]
  feeFollowUps?: FeeFollowUp[]
  students: Student[]
  teachers: Teacher[]
  attendance: AttendanceSession[]
  payments: Payment[]
  exams: Exam[]
  subjects: Record<string, string[]>
  subjectCatalog?: string[]
  marks: MarkRecord[]
  salaries: SalaryPayment[]
  timetable: TimetableEntry[]
  audit: AuditEvent[]
  notifications: NotificationItem[]
  notices?: Notice[]
}

export type EduFlowDB = {
  administrator: { email: string; name: string; founderName?: string; founderSignature?: string; founderSignaturePublicId?: string }
  schools: School[]
  data: Record<string, SchoolData>
  salesLeads: SalesLead[]
}

export type Session = { role: Role; name: string; email: string; schoolId?: string; teacherId?: string; schoolAccessEndsAt?: string; schoolAccessRestricted?: boolean; schoolAccessCode?: string; schoolAccessMessage?: string; schoolSupportPhone?: string }

export type FeeInstallment = { key: string; label: string; amount: number; dueDate: string }

export const SESSION_KEY = 'eduflow-production-session-v2'

export function uid(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function classKey(student: Pick<Student, 'className' | 'section'>) {
  return `${student.className}-${student.section}`
}

export function money(value: number) {
  return `₹${Math.round(Number(value || 0)).toLocaleString('en-IN')}`
}

export function academicStartYear(academicYear: string) {
  const first = Number(String(academicYear).split('-')[0])
  return Number.isFinite(first) ? first : new Date().getFullYear()
}

export function feeInstallments(student: Student, school: School): FeeInstallment[] {
  const total = Math.max(0, Number(student.annualFee || 0))
  const startMonth = Number(student.feeStartMonth || school.academicStartMonth || 4)
  const startYear = academicStartYear(school.activeAcademicYear)
  const mode = student.installmentMode ?? 'Auto'
  const custom = Math.max(0, Number(student.customInstallmentAmount || 0))
  const extras: FeeInstallment[] = []
  const admissionFee = Math.max(0, Number(student.admissionFee || 0))
  const vehicleFee = student.usesTransport ? Math.max(0, Number(student.vehicleFee || 0)) : 0
  if (admissionFee > 0) extras.push({ key: `ADMISSION-${student.id}`, label: 'Admission Fee', amount: admissionFee, dueDate: student.admissionDate || `${startYear}-${String(startMonth).padStart(2, '0')}-01` })
  if (vehicleFee > 0) extras.push({ key: `${school.activeAcademicYear}-VEHICLE`, label: `Vehicle / Transport Fee ${school.activeAcademicYear}`, amount: vehicleFee, dueDate: `${startYear}-${String(startMonth).padStart(2, '0')}-10` })
  if (student.feePlan === 'Yearly') {
    return [...extras, { key: `${school.activeAcademicYear}-YEAR`, label: `Annual Fee ${school.activeAcademicYear}`, amount: total, dueDate: `${startYear}-${String(startMonth).padStart(2, '0')}-10` }]
  }
  if (student.feePlan === 'Half-Yearly') {
    const secondRaw = startMonth + 6
    const secondMonth = secondRaw > 12 ? secondRaw - 12 : secondRaw
    const secondYear = secondRaw > 12 ? startYear + 1 : startYear
    const first = mode === 'Custom' && custom > 0 ? Math.min(custom, total) : total / 2
    const second = Math.max(0, total - first)
    return [...extras,
      { key: `${school.activeAcademicYear}-H1`, label: `First Half ${school.activeAcademicYear}`, amount: first, dueDate: `${startYear}-${String(startMonth).padStart(2, '0')}-10` },
      { key: `${school.activeAcademicYear}-H2`, label: `Second Half ${school.activeAcademicYear}`, amount: second, dueDate: `${secondYear}-${String(secondMonth).padStart(2, '0')}-10` },
    ]
  }
  const count = 12
  const base = mode === 'Custom' && custom > 0 ? custom : total / count
  const items: FeeInstallment[] = [...extras]
  let allocated = 0
  for (let i = 0; i < count; i += 1) {
    const raw = startMonth + i
    const month = ((raw - 1) % 12) + 1
    const year = startYear + Math.floor((raw - 1) / 12)
    const date = new Date(year, month - 1, 1)
    const amount = i === count - 1 ? Math.max(0, total - allocated) : Math.min(base, Math.max(0, total - allocated))
    allocated += amount
    items.push({
      key: `${year}-${String(month).padStart(2, '0')}`,
      label: `${date.toLocaleString('en-IN', { month: 'long' })} ${year}`,
      amount,
      dueDate: `${year}-${String(month).padStart(2, '0')}-10`,
    })
  }
  return items
}

export function scheduledFeeTotal(student: Student, school: School) {
  return feeInstallments(student, school).reduce((sum, item) => sum + Number(item.amount || 0), 0)
}

export function scheduledPaidTotal(data: SchoolData, student: Student, school: School) {
  const keys = new Set(feeInstallments(student, school).map((item) => item.key))
  return data.payments.filter((payment) => payment.studentId === student.id && keys.has(payment.installmentKey)).reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
}

export function installmentPaid(data: SchoolData, studentId: string, key: string) {
  return data.payments.filter((payment) => payment.studentId === studentId && payment.installmentKey === key).reduce((sum, payment) => sum + Number(payment.amount), 0)
}

export function installmentStatus(data: SchoolData, student: Student, installment: FeeInstallment, now = new Date()) {
  const paid = installmentPaid(data, student.id, installment.key)
  if (paid >= installment.amount - 0.01) return { status: 'Paid' as const, paid }
  if (paid > 0) return { status: 'Partial' as const, paid }
  const due = new Date(`${installment.dueDate}T23:59:59`)
  if (due.getTime() < now.getTime()) return { status: 'Overdue' as const, paid }
  const days = (due.getTime() - now.getTime()) / 86400000
  if (days <= 31) return { status: 'Pending' as const, paid }
  return { status: 'Upcoming' as const, paid }
}


export function schoolAccessStatus(school: School, now = new Date()) {
  if (!school.active) return { status: 'Suspended' as const, allowed: false, label: 'Suspended' }
  if (!school.onboardingPaid) return { status: 'Pending Onboarding' as const, allowed: false, label: 'Onboarding payment pending' }
  if (!school.accessEndsAt) return { status: 'Expired' as const, allowed: false, label: 'Access period not configured' }
  const end = new Date(`${school.accessEndsAt}T23:59:59`)
  if (Number.isNaN(end.getTime()) || end.getTime() < now.getTime()) return { status: 'Expired' as const, allowed: false, label: 'Subscription expired' }
  const start = school.accessStartsAt ? new Date(`${school.accessStartsAt}T00:00:00`) : null
  if (start && !Number.isNaN(start.getTime()) && start.getTime() > now.getTime()) return { status: 'Scheduled' as const, allowed: false, label: 'Access starts later' }
  return { status: 'Active' as const, allowed: true, label: 'Active' }
}

export function defaultSubscriptionEnd(fromDate: string, cycle: SubscriptionCycle, customDays = 30) {
  const start = new Date(`${fromDate}T12:00:00`)
  let boundary: Date
  if (cycle === 'Monthly' || cycle === 'Quarterly' || cycle === 'Half-Yearly') {
    const monthsToAdd = cycle === 'Monthly' ? 1 : cycle === 'Quarterly' ? 3 : 6
    const targetMonth = start.getMonth() + monthsToAdd
    const targetYear = start.getFullYear() + Math.floor(targetMonth / 12)
    const normalizedMonth = ((targetMonth % 12) + 12) % 12
    const lastDay = new Date(targetYear, normalizedMonth + 1, 0, 12).getDate()
    boundary = new Date(targetYear, normalizedMonth, Math.min(start.getDate(), lastDay), 12)
  } else if (cycle === 'Yearly') {
    boundary = new Date(start)
    boundary.setFullYear(start.getFullYear() + 1)
  } else {
    boundary = new Date(start)
    boundary.setDate(boundary.getDate() + Math.max(1, customDays || 1))
  }
  boundary.setDate(boundary.getDate() - 1)
  return boundary.toISOString().slice(0, 10)
}

export function seedDb(): EduFlowDB {
  return {
    administrator: { email: 'administrator@eduflow.app', name: 'System Administrator' },
    schools: [],
    data: {},
    salesLeads: [],
  }
}

export function emptySchoolData(): SchoolData {
  return { attendanceDrafts: [], feeFollowUps: [], students: [], teachers: [], attendance: [], payments: [], exams: [], subjects: {}, subjectCatalog: [], marks: [], salaries: [], timetable: [], audit: [], notifications: [], notices: [] }
}

export function normalizeDb(input: EduFlowDB): EduFlowDB {
  return {
    administrator: input?.administrator || { email: 'administrator@eduflow.app', name: 'System Administrator' },
    schools: (input?.schools || []).map((school) => ({
      ...school,
      onboardingFee: Number(school.onboardingFee || 0),
      onboardingPaid: Boolean(school.onboardingPaid),
      onboardingFreeDays: Number(school.onboardingFreeDays || 0),
      subscriptionPlan: school.subscriptionPlan || 'Growth',
      studentLimit: Number(school.studentLimit || 500),
      subscriptionCycle: school.subscriptionCycle || 'Yearly',
      subscriptionFee: Number(school.subscriptionFee || 0),
      customTenureDays: Number(school.customTenureDays || 30),
      subscriptionPayments: school.subscriptionPayments || [],
    })),
    data: Object.fromEntries(Object.entries(input?.data || {}).map(([schoolId, data]) => [schoolId, normalizeSubjectData({ ...data, attendanceDrafts: data.attendanceDrafts || [], feeFollowUps: data.feeFollowUps || [], notices: data.notices || [], subjectCatalog: data.subjectCatalog || [], timetable: data.timetable || [], students: (data.students || []).map((student) => ({ ...student, admissionFee: Number(student.admissionFee || 0), vehicleFee: Number(student.vehicleFee || 0), usesTransport: Boolean(student.usesTransport) })) })])),
    salesLeads: (input?.salesLeads || []).map((lead) => ({ ...lead, estimatedStudents: Number(lead.estimatedStudents || 0), lostReason: lead.lostReason || '', notes: lead.notes || '', nextFollowUp: lead.nextFollowUp || '', source: lead.source || 'Direct visit', createdAt: Number(lead.createdAt || Date.now()), updatedAt: Number(lead.updatedAt || Date.now()) })),
  }
}

export function loadSession(): Session | null {
  if (typeof window === 'undefined') return null
  try {
    const stored = window.localStorage.getItem(SESSION_KEY)
    return stored ? JSON.parse(stored) as Session : null
  } catch {
    return null
  }
}

export function saveSession(session: Session | null) {
  if (typeof window === 'undefined') return
  if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  else window.localStorage.removeItem(SESSION_KEY)
}
