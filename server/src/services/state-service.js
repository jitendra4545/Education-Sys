import { validateDailyWork, removeSubmittedDrafts } from '../domain/daily-work-rules.js'
import bcrypt from 'bcryptjs'
import { School } from '../models/School.js'
import { User } from '../models/User.js'
import { SalesLead } from '../models/SalesLead.js'
import { validateSalesLead } from '../domain/sales-rules.js'
import { cacheDelete, cacheDeletePrefix, cacheRemember } from './cache-service.js'
import { ensureWorkspace, readWorkspaceData, schoolWorkspaceCounts, writeWorkspaceData } from './workspace-store.js'
import { invalidateSchoolAccessCache } from './subscription-service.js'
import { mergeTeacherOwned, timetableConflict, validateOptionalFees, validateTimetableEntry } from '../domain/production-rules.js'
import { mergeTeacherNoticeAcknowledgements, normalizeSubjectWorkspace } from '../domain/subject-rules.js'

export const emptySchoolData = () => ({ attendanceDrafts: [], feeFollowUps: [], students: [], teachers: [], attendance: [], payments: [], exams: [], subjects: {}, subjectCatalog: [], marks: [], salaries: [], timetable: [], audit: [], notifications: [], notices: [] })

function salesLeadToApp(doc) {
  return {
    id: doc.appId,
    schoolName: doc.schoolName,
    contactPerson: doc.contactPerson || '',
    phone: doc.phone || '',
    email: doc.email || '',
    city: doc.city || '',
    estimatedStudents: Number(doc.estimatedStudents || 0),
    stage: doc.stage || 'LEAD',
    lostReason: doc.lostReason || '',
    notes: doc.notes || '',
    nextFollowUp: doc.nextFollowUp || '',
    source: doc.source || 'Direct visit',
    linkedSchoolId: doc.linkedSchoolId || '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).getTime() : Date.now(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).getTime() : Date.now(),
  }
}

function sanitizeSalesLead(input) {
  const validation = validateSalesLead(input)
  if (!validation.ok) throw new Error(validation.message)
  return {
    appId: String(input.id || '').trim(),
    schoolName: validation.schoolName,
    contactPerson: String(input.contactPerson || '').trim(),
    phone: String(input.phone || '').trim(),
    email: String(input.email || '').trim().toLowerCase(),
    city: String(input.city || '').trim(),
    estimatedStudents: Math.max(0, Number(input.estimatedStudents || 0)),
    stage: validation.stage,
    lostReason: validation.lostReason,
    notes: String(input.notes || '').trim().slice(0, 4000),
    nextFollowUp: String(input.nextFollowUp || '').trim(),
    source: String(input.source || 'Direct visit').trim(),
    linkedSchoolId: String(input.linkedSchoolId || '').trim(),
  }
}

async function syncSalesLeads(incoming) {
  const leads = Array.isArray(incoming) ? incoming : []
  const sanitized = leads.map(sanitizeSalesLead)
  if (sanitized.some((lead) => !lead.appId)) throw new Error('Every sales lead requires an ID')
  const ids = sanitized.map((lead) => lead.appId)
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate sales lead IDs are not allowed')
  if (!sanitized.length) {
    await SalesLead.deleteMany({})
    return
  }

  const existingDocs = await SalesLead.find({ appId: { $in: ids } }).lean()
  const existingById = new Map(existingDocs.map((lead) => [lead.appId, lead]))
  const fields = ['schoolName', 'contactPerson', 'phone', 'email', 'city', 'estimatedStudents', 'stage', 'lostReason', 'notes', 'nextFollowUp', 'source', 'linkedSchoolId']
  const changed = sanitized.filter((lead) => {
    const current = existingById.get(lead.appId)
    if (!current) return true
    return fields.some((field) => !sameJson(current[field], lead[field]))
  })
  if (changed.length) {
    await SalesLead.bulkWrite(changed.map((lead) => ({
      updateOne: { filter: { appId: lead.appId }, update: { $set: lead }, upsert: true },
    })), { ordered: true })
  }
  await SalesLead.deleteMany({ appId: { $nin: ids } })
}

function sanitizeSchoolInput(appSchool) {
  const { id, adminPassword: _adminPassword, studentCount: _studentCount, teacherCount: _teacherCount, ...rest } = appSchool
  return { appId: id, ...rest }
}

function schoolToApp(doc, counts = {}) {
  return {
    id: doc.appId,
    name: doc.name,
    code: doc.code,
    institutionType: doc.institutionType || 'School',
    classLabel: doc.classLabel || 'Class',
    sectionLabel: doc.sectionLabel || 'Section',
    city: doc.city,
    address: doc.address,
    phone: doc.phone,
    email: doc.email,
    logo: doc.logo || undefined,
    logoPublicId: doc.logoPublicId || undefined,
    principalName: doc.principalName || undefined,
    principalSignature: doc.principalSignature || undefined,
    principalSignaturePublicId: doc.principalSignaturePublicId || undefined,
    adminName: doc.adminName,
    adminEmail: doc.adminEmail,
    // Passwords are accepted only as one-time write inputs. They are never returned from MongoDB.
    adminPassword: '',
    activeAcademicYear: doc.activeAcademicYear,
    academicStartMonth: doc.academicStartMonth,
    receiptPrefix: doc.receiptPrefix,
    active: doc.active,
    onboardingFee: Number(doc.onboardingFee || 0),
    onboardingPaid: Boolean(doc.onboardingPaid),
    onboardingPaidAt: doc.onboardingPaidAt || undefined,
    onboardingFreeDays: Number(doc.onboardingFreeDays || 0),
    subscriptionPlan: doc.subscriptionPlan || 'Growth',
    studentLimit: Number(doc.studentLimit || 500),
    subscriptionCycle: doc.subscriptionCycle || 'Yearly',
    subscriptionFee: Number(doc.subscriptionFee || 0),
    customTenureDays: Number(doc.customTenureDays || 30),
    accessStartsAt: doc.accessStartsAt || undefined,
    accessEndsAt: doc.accessEndsAt || undefined,
    privacyAcceptedAt: doc.privacyAcceptedAt || undefined,
    privacyVersion: doc.privacyVersion || undefined,
    registeredAt: doc.registeredAt || (doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined),
    subscriptionPayments: (doc.subscriptionPayments || []).map((item) => ({
      id: item.id, type: item.type, amount: Number(item.amount || 0), paidAt: item.paidAt,
      method: item.method || 'Manual', reference: item.reference || '', accessFrom: item.accessFrom || undefined,
      accessUntil: item.accessUntil || undefined, notes: item.notes || '', recordedBy: item.recordedBy || 'Administrator',
    })),
    studentCount: counts.studentCount || 0,
    teacherCount: counts.teacherCount || 0,
  }
}

function sanitizeWorkspaceForStorage(data) {
  return {
    ...data,
    teachers: (data.teachers || []).map((teacher) => ({ ...teacher, password: '' })),
  }
}

export function sanitizeTeacherView(source, teacherId) {
  const teacher = (source.teachers || []).find(item => item.id === teacherId)
  return {
    ...source,
    students: (source.students || []).map((student) => ({ ...student, annualFee: 0, customInstallmentAmount: 0, admissionFee: 0, vehicleFee: 0 })),
    teachers: (source.teachers || []).map((teacher) => ({ ...teacher, salary: 0, password: '' })),
    payments: [],
    feeFollowUps: [],
    attendanceDrafts: (source.attendanceDrafts || []).filter(item => item.teacherId === teacherId),
    salaries: [],
    timetable: (source.timetable || []).filter((item) => item.teacherId === teacherId),
    audit: (source.audit || []).filter((item) => !['Payment', 'Salary', 'FeeFollowUp'].includes(item.entity)),
    notifications: (source.notifications || []).filter((item) => !['Fees', 'Fee Follow-ups'].includes(item.section)),
    notices: (source.notices || []).filter((notice) => notice.audience !== 'Selected teachers' || (notice.teacherIds || []).includes(teacherId)),
  }
}

function validateWorkspaceData(data, studentLimit = Number.POSITIVE_INFINITY) {
  validateDailyWork(data)
  const students = Array.isArray(data?.students) ? data.students : []
  const teachers = Array.isArray(data?.teachers) ? data.teachers : []
  const activeStudentCount = students.filter((student) => student.status !== 'Archived').length
  if (Number.isFinite(studentLimit) && activeStudentCount > studentLimit) {
    const error = new Error(`Student limit exceeded: this institution plan supports up to ${studentLimit} active students`)
    error.status = 403
    error.code = 'STUDENT_LIMIT_EXCEEDED'
    throw error
  }
  const admissionNos = new Set()
  for (const student of students) {
    const key = String(student.admissionNo || '').trim().toLowerCase()
    if (!key) throw new Error('Every student requires an admission number')
    if (admissionNos.has(key)) throw new Error(`Duplicate student admission number: ${student.admissionNo}`)
    admissionNos.add(key)
    if (Number(student.annualFee || 0) < 0) throw new Error(`Annual fee cannot be negative for ${student.name || student.admissionNo}`)
    const optionalFeeValidation = validateOptionalFees(student)
    if (!optionalFeeValidation.ok) throw new Error(optionalFeeValidation.message)
  }
  const teacherEmails = new Set()
  const employeeIds = new Set()
  for (const teacher of teachers) {
    const email = String(teacher.email || '').trim().toLowerCase()
    const employeeId = String(teacher.employeeId || '').trim().toLowerCase()
    if (!email || !employeeId) throw new Error('Every teacher requires an email and employee ID')
    if (teacherEmails.has(email)) throw new Error(`Duplicate teacher email: ${teacher.email}`)
    if (employeeIds.has(employeeId)) throw new Error(`Duplicate teacher employee ID: ${teacher.employeeId}`)
    teacherEmails.add(email); employeeIds.add(employeeId)
    if (Number(teacher.salary || 0) < 0) throw new Error(`Teacher salary cannot be negative for ${teacher.name || teacher.employeeId}`)
  }
  const timetable = Array.isArray(data?.timetable) ? data.timetable : []
  const validated = []
  for (const entry of timetable) {
    const validation = validateTimetableEntry(entry)
    if (!validation.ok) throw new Error(validation.message)
    if (!teachers.some((teacher) => teacher.id === entry.teacherId && teacher.status === 'Active')) throw new Error(`Timetable teacher is unavailable for ${entry.subject}`)
    const conflict = timetableConflict(validated, entry)
    if (conflict) throw new Error(`Timetable conflict on ${entry.day} ${entry.startTime}-${entry.endTime} for ${entry.className}-${entry.section} or assigned teacher`)
    validated.push(entry)
  }
}

function stateCacheKey(user) {
  if (user.role === 'Administrator') return 'state:Administrator:platform'
  return `state:${user.role}:${user.schoolId}${user.role === 'Teacher' ? `:${user.teacherId}` : ''}`
}

async function invalidateStateCaches(schoolId) {
  await cacheDelete('state:Administrator:platform')
  if (schoolId) { await cacheDelete(`state:School Admin:${schoolId}`, `state:Teacher:${schoolId}`); await cacheDeletePrefix(`state:Teacher:${schoolId}:`) }
}

export function readRestrictedState(user, school) {
  return {
    administrator: { email: '', name: 'System Administrator' },
    schools: school ? [schoolToApp(school)] : [],
    // Expired/pending school sessions receive no operational school records.
    data: school ? { [school.appId]: emptySchoolData() } : {},
    salesLeads: [],
  }
}

export async function readState(user) {
  const ttl = user.role === 'Administrator'
    ? Number(process.env.ADMIN_STATE_CACHE_TTL_SECONDS || 15)
    : Number(process.env.SCHOOL_STATE_CACHE_TTL_SECONDS || 30)

  return cacheRemember(stateCacheKey(user), ttl, async () => {
    if (user.role === 'Administrator') {
      const schoolDocs = await School.find({}).sort({ createdAt: -1 }).lean()
      const ids = schoolDocs.map((school) => school.appId)
      const counts = await schoolWorkspaceCounts(ids)
      const salesLeadDocs = await SalesLead.find({}).sort({ updatedAt: -1 }).lean()
      return {
        administrator: { email: user.email, name: user.name, founderName: user.founderName || '', founderSignature: user.founderSignature || '', founderSignaturePublicId: user.founderSignaturePublicId || '' },
        schools: schoolDocs.map((school) => schoolToApp(school, counts[school.appId])),
        // Platform Administrator intentionally receives no student/teacher/finance records.
        data: Object.fromEntries(ids.map((id) => [id, emptySchoolData()])),
        salesLeads: salesLeadDocs.map(salesLeadToApp),
      }
    }

    const school = await School.findOne({ appId: user.schoolId }).lean()
    const source = await readWorkspaceData(user.schoolId)
    const visible = user.role === 'Teacher' ? sanitizeTeacherView(source, user.teacherId) : source
    return {
      administrator: { email: '', name: 'System Administrator' },
      schools: school ? [schoolToApp(school, {
        studentCount: (source.students || []).filter((item) => item.status !== 'Archived').length,
        teacherCount: (source.teachers || []).filter((item) => item.status === 'Active').length,
      })] : [],
      data: school ? { [school.appId]: visible } : {},
      salesLeads: [],
    }
  })
}

async function ensureUser({ name, email, password, role, schoolId = null, teacherId = null, active = true }) {
  const normalized = String(email || '').trim().toLowerCase()
  if (!normalized) throw new Error(`${role} email is required`)
  let user = await User.findOne({ email: normalized })
  if (user && schoolId && user.schoolId && user.schoolId !== schoolId) throw new Error(`Email ${normalized} is already assigned to another institution`)
  if (user && user.role !== role) throw new Error(`Email ${normalized} is already assigned to a ${user.role} account`)

  if (!user) {
    if (!password || String(password).length < 8) throw new Error(`A temporary password of at least 8 characters is required for ${normalized}`)
    user = new User({ name, email: normalized, passwordHash: await bcrypt.hash(String(password), 12), role, schoolId, teacherId, active })
  } else {
    user.name = name
    user.role = role
    user.schoolId = schoolId
    user.teacherId = teacherId
    user.active = active
    if (password) {
      if (String(password).length < 8) throw new Error(`Password for ${normalized} must be at least 8 characters`)
      user.passwordHash = await bcrypt.hash(String(password), 12)
      user.passwordVersion = Number(user.passwordVersion || 0) + 1
    }
  }
  await user.save()
  return user
}

export async function syncUsersForSchool(school, data) {
  const adminEmail = String(school.adminEmail || '').trim().toLowerCase()
  await User.updateMany({ role: 'School Admin', schoolId: school.id, email: { $ne: adminEmail } }, { $set: { active: false } })
  await ensureUser({
    name: school.adminName,
    email: adminEmail,
    password: school.adminPassword || '',
    role: 'School Admin',
    schoolId: school.id,
    active: school.active,
  })

  const teacherEmails = (data.teachers || []).map((teacher) => String(teacher.email || '').trim().toLowerCase()).filter(Boolean)
  if (teacherEmails.length) await User.updateMany({ role: 'Teacher', schoolId: school.id, email: { $nin: teacherEmails } }, { $set: { active: false } })
  else await User.updateMany({ role: 'Teacher', schoolId: school.id }, { $set: { active: false } })

  for (const teacher of data.teachers || []) {
    await ensureUser({
      name: teacher.name,
      email: teacher.email,
      password: teacher.password || '',
      role: 'Teacher',
      schoolId: school.id,
      teacherId: teacher.id,
      active: teacher.status === 'Active' && school.active,
    })
  }
}

async function upsertSchool(appSchool) {
  const payload = sanitizeSchoolInput(appSchool)
  return School.findOneAndUpdate(
    { appId: appSchool.id },
    { $set: payload },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  )
}


const ADMIN_SCHOOL_COMPARE_FIELDS = [
  'name', 'code', 'institutionType', 'classLabel', 'sectionLabel', 'city', 'address', 'phone', 'email', 'logo', 'logoPublicId', 'principalName',
  'principalSignature', 'principalSignaturePublicId', 'adminName', 'adminEmail', 'activeAcademicYear',
  'academicStartMonth', 'receiptPrefix', 'active', 'onboardingFee', 'onboardingPaid', 'onboardingPaidAt',
  'onboardingFreeDays', 'subscriptionPlan', 'studentLimit', 'subscriptionCycle', 'subscriptionFee', 'customTenureDays', 'accessStartsAt',
  'accessEndsAt', 'privacyAcceptedAt', 'privacyVersion', 'registeredAt', 'subscriptionPayments',
]

function sameJson(a, b) { return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) }

function administratorSchoolChanged(existing, incoming) {
  if (!existing) return true
  const current = schoolToApp(existing)
  return ADMIN_SCHOOL_COMPARE_FIELDS.some((field) => !sameJson(current[field], incoming[field]))
}

function administratorAccountFieldsChanged(existing, incoming) {
  if (!existing) return true
  const current = schoolToApp(existing)
  return ['adminName', 'adminEmail', 'active'].some((field) => !sameJson(current[field], incoming[field])) || Boolean(incoming.adminPassword)
}


const SCHOOL_ADMIN_SETTING_FIELDS = [
  'name', 'institutionType', 'classLabel', 'sectionLabel', 'city', 'address', 'phone', 'email', 'logo', 'logoPublicId', 'principalName',
  'principalSignature', 'principalSignaturePublicId', 'activeAcademicYear', 'academicStartMonth', 'receiptPrefix',
]

function schoolAdminSettingsChanged(existing, incoming) {
  const current = schoolToApp(existing)
  return SCHOOL_ADMIN_SETTING_FIELDS.some((field) => !sameJson(current[field], incoming[field]))
}

export async function writeState(user, incoming) {
  if (!incoming || !Array.isArray(incoming.schools) || typeof incoming.data !== 'object') throw new Error('Invalid EduFlow state')

  if (user.role === 'Administrator') {
    // Administrator manages platform sales leads, receipt branding, school tenants and School Admin access only.
    const incomingAdministrator = incoming.administrator || {}
    const founderName = String(incomingAdministrator.founderName || '').trim()
    const founderSignature = String(incomingAdministrator.founderSignature || '')
    const founderSignaturePublicId = String(incomingAdministrator.founderSignaturePublicId || '')
    if (founderName !== String(user.founderName || '') || founderSignature !== String(user.founderSignature || '') || founderSignaturePublicId !== String(user.founderSignaturePublicId || '')) {
      await User.updateOne({ _id: user._id }, { $set: { founderName, founderSignature, founderSignaturePublicId } })
      user.founderName = founderName
      user.founderSignature = founderSignature
      user.founderSignaturePublicId = founderSignaturePublicId
      await cacheDelete('state:Administrator:platform')
    }
    if (Array.isArray(incoming.salesLeads)) {
      await syncSalesLeads(incoming.salesLeads)
      await cacheDelete('state:Administrator:platform')
    }
    // Batch-load existing schools and only touch tenants whose configuration actually changed.
    const ids = incoming.schools.map((school) => school.id).filter(Boolean)
    const existingDocs = await School.find({ appId: { $in: ids } }).lean()
    const existingById = new Map(existingDocs.map((school) => [school.appId, school]))

    for (const appSchool of incoming.schools) {
      const existing = existingById.get(appSchool.id)
      if (!existing && (!appSchool.adminPassword || String(appSchool.adminPassword).length < 8)) {
        throw new Error(`A temporary Institution Admin password is required for ${appSchool.name}`)
      }
      if (!administratorSchoolChanged(existing, appSchool)) continue

      const configuredLimit = Math.max(1, Number(appSchool.studentLimit || 200))
      const usage = (await schoolWorkspaceCounts([appSchool.id]))[appSchool.id]?.studentCount || 0
      if (usage > configuredLimit) {
        const error = new Error(`Student cap cannot be reduced below current usage (${usage} active students)`)
        error.status = 409
        error.code = 'STUDENT_LIMIT_BELOW_USAGE'
        throw error
      }

      const accountChanged = administratorAccountFieldsChanged(existing, appSchool)
      await upsertSchool(appSchool)
      await invalidateSchoolAccessCache(appSchool.id)

      if (!existing || accountChanged) {
        const workspaceData = await readWorkspaceData(appSchool.id)
        await ensureWorkspace(appSchool.id, workspaceData || emptySchoolData())
        await syncUsersForSchool(appSchool, workspaceData || emptySchoolData())
      }
      await invalidateStateCaches(appSchool.id)
    }
    return readState(user)
  }

  const schoolId = user.schoolId
  const appSchool = incoming.schools.find((school) => school.id === schoolId)
  if (!appSchool) throw new Error('Institution workspace missing from state')
  const submitted = normalizeSubjectWorkspace(incoming.data[schoolId])
  if (!submitted) throw new Error('Institution data missing from state')

  if (user.role === 'School Admin') {
    const currentSchool = await School.findOne({ appId: schoolId }).lean()
    if (!currentSchool) throw new Error('Institution not found')
    validateWorkspaceData(submitted, Number(currentSchool.studentLimit || 500))
    // Subscription, tenant activation, school code and School Admin identity are Administrator-owned fields.
    const safeSchoolUpdate = {
      ...schoolToApp(currentSchool),
      name: appSchool.name,
      institutionType: appSchool.institutionType || 'School',
      classLabel: appSchool.classLabel || 'Class',
      sectionLabel: appSchool.sectionLabel || 'Section',
      city: appSchool.city,
      address: appSchool.address,
      phone: appSchool.phone,
      email: appSchool.email,
      logo: appSchool.logo,
      logoPublicId: appSchool.logoPublicId,
      principalName: appSchool.principalName,
      principalSignature: appSchool.principalSignature,
      principalSignaturePublicId: appSchool.principalSignaturePublicId,
      activeAcademicYear: appSchool.activeAcademicYear,
      academicStartMonth: appSchool.academicStartMonth,
      receiptPrefix: appSchool.receiptPrefix,
      adminPassword: '',
    }
    const currentData = await readWorkspaceData(schoolId)
    const teacherAccountsChanged = !sameJson(currentData.teachers || [], submitted.teachers || [])
    if (schoolAdminSettingsChanged(currentSchool, safeSchoolUpdate)) {
      await upsertSchool(safeSchoolUpdate)
      await invalidateSchoolAccessCache(schoolId)
    }
    if (teacherAccountsChanged) await syncUsersForSchool(safeSchoolUpdate, submitted)
    const stored = sanitizeWorkspaceForStorage({ ...submitted, attendanceDrafts: submitted.attendanceDrafts ?? currentData.attendanceDrafts ?? [], feeFollowUps: submitted.feeFollowUps ?? currentData.feeFollowUps ?? [], notices: submitted.notices ?? currentData.notices ?? [] })
    await writeWorkspaceData(schoolId, stored)
    await invalidateStateCaches(schoolId)
    return readState(user)
  }

  if (user.role !== 'Teacher') throw new Error('Permission denied')

  // Teachers can persist only their own attendance/marks and permitted audit/notification metadata.
  const current = await readWorkspaceData(schoolId)
  const teacher = (current.teachers || []).find(item => item.id === user.teacherId)

  const merged = {
    ...current,
    attendanceDrafts: mergeTeacherOwned(current.attendanceDrafts || [], submitted.attendanceDrafts || [], user.teacherId, 'teacherId'),
    attendance: mergeTeacherOwned(current.attendance, submitted.attendance, user.teacherId, 'teacherId'),
    marks: mergeTeacherOwned(current.marks, submitted.marks, user.teacherId, 'teacherId'),
    notices: mergeTeacherNoticeAcknowledgements(current.notices || [], submitted.notices || [], teacher),
    audit: [...(current.audit || []).filter(item=>['Payment','Salary','FeeFollowUp'].includes(item.entity)), ...(submitted.audit || current.audit || []).filter(item=>!['Payment','Salary','FeeFollowUp'].includes(item.entity))],
    notifications: [...(current.notifications || []).filter(item=>['Fees','Fee Follow-ups'].includes(item.section)), ...(submitted.notifications || current.notifications || []).filter(item=>!['Fees','Fee Follow-ups'].includes(item.section))],
  }
  validateDailyWork(merged, { draftsOnly: true })
  merged.attendanceDrafts = removeSubmittedDrafts(merged)
  await writeWorkspaceData(schoolId, sanitizeWorkspaceForStorage(merged))
  await invalidateStateCaches(schoolId)
  return readState(user)
}
