import bcrypt from 'bcryptjs'
import { School } from '../models/School.js'
import { User } from '../models/User.js'
import { cacheDelete, cacheRemember } from './cache-service.js'
import { ensureWorkspace, readWorkspaceData, schoolWorkspaceCounts, writeWorkspaceData } from './workspace-store.js'
import { invalidateSchoolAccessCache } from './subscription-service.js'

export const emptySchoolData = () => ({ students: [], teachers: [], attendance: [], payments: [], exams: [], subjects: {}, marks: [], salaries: [], audit: [], notifications: [] })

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

function sanitizeTeacherView(source) {
  return {
    ...source,
    students: (source.students || []).map((student) => ({ ...student, annualFee: 0, customInstallmentAmount: 0 })),
    teachers: (source.teachers || []).map((teacher) => ({ ...teacher, salary: 0, password: '' })),
    payments: [],
    salaries: [],
    audit: (source.audit || []).filter((item) => !['Payment', 'Salary'].includes(item.entity)),
    notifications: (source.notifications || []).filter((item) => item.section !== 'Fees'),
  }
}

function validateWorkspaceData(data, studentLimit = Number.POSITIVE_INFINITY) {
  const students = Array.isArray(data?.students) ? data.students : []
  const teachers = Array.isArray(data?.teachers) ? data.teachers : []
  const activeStudentCount = students.filter((student) => student.status !== 'Archived').length
  if (Number.isFinite(studentLimit) && activeStudentCount > studentLimit) {
    const error = new Error(`Student limit exceeded: this school plan supports up to ${studentLimit} active students`)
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
}

function stateCacheKey(user) {
  if (user.role === 'Administrator') return 'state:Administrator:platform'
  return `state:${user.role}:${user.schoolId}`
}

async function invalidateStateCaches(schoolId) {
  await cacheDelete('state:Administrator:platform')
  if (schoolId) await cacheDelete(`state:School Admin:${schoolId}`, `state:Teacher:${schoolId}`)
}

export function readRestrictedState(user, school) {
  return {
    administrator: { email: '', name: 'System Administrator' },
    schools: school ? [schoolToApp(school)] : [],
    // Expired/pending school sessions receive no operational school records.
    data: school ? { [school.appId]: emptySchoolData() } : {},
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
      return {
        administrator: { email: user.email, name: user.name },
        schools: schoolDocs.map((school) => schoolToApp(school, counts[school.appId])),
        // Platform Administrator intentionally receives no student/teacher/finance records.
        data: Object.fromEntries(ids.map((id) => [id, emptySchoolData()])),
      }
    }

    const school = await School.findOne({ appId: user.schoolId }).lean()
    const source = await readWorkspaceData(user.schoolId)
    const visible = user.role === 'Teacher' ? sanitizeTeacherView(source) : source
    return {
      administrator: { email: '', name: 'System Administrator' },
      schools: school ? [schoolToApp(school, {
        studentCount: (source.students || []).filter((item) => item.status !== 'Archived').length,
        teacherCount: (source.teachers || []).filter((item) => item.status === 'Active').length,
      })] : [],
      data: school ? { [school.appId]: visible } : {},
    }
  })
}

async function ensureUser({ name, email, password, role, schoolId = null, teacherId = null, active = true }) {
  const normalized = String(email || '').trim().toLowerCase()
  if (!normalized) throw new Error(`${role} email is required`)
  let user = await User.findOne({ email: normalized })
  if (user && schoolId && user.schoolId && user.schoolId !== schoolId) throw new Error(`Email ${normalized} is already assigned to another school`)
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
  'accessEndsAt', 'privacyAcceptedAt', 'privacyVersion', 'subscriptionPayments',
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
    // Administrator manages school tenants and School Admin access only.
    // Batch-load existing schools and only touch tenants whose configuration actually changed.
    const ids = incoming.schools.map((school) => school.id).filter(Boolean)
    const existingDocs = await School.find({ appId: { $in: ids } }).lean()
    const existingById = new Map(existingDocs.map((school) => [school.appId, school]))

    for (const appSchool of incoming.schools) {
      const existing = existingById.get(appSchool.id)
      if (!existing && (!appSchool.adminPassword || String(appSchool.adminPassword).length < 8)) {
        throw new Error(`A temporary School Admin password is required for ${appSchool.name}`)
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
  if (!appSchool) throw new Error('School workspace missing from state')
  const submitted = incoming.data[schoolId]
  if (!submitted) throw new Error('School data missing from state')

  if (user.role === 'School Admin') {
    const currentSchool = await School.findOne({ appId: schoolId }).lean()
    if (!currentSchool) throw new Error('School not found')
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
    const stored = sanitizeWorkspaceForStorage(submitted)
    await writeWorkspaceData(schoolId, stored)
    await invalidateStateCaches(schoolId)
    return readState(user)
  }

  if (user.role !== 'Teacher') throw new Error('Permission denied')

  // Teachers can persist only their own attendance/marks and permitted audit/notification metadata.
  const current = await readWorkspaceData(schoolId)

  const mergeTeacherOwned = (existing = [], proposed = [], ownerField = 'teacherId') => {
    const proposedById = new Map(proposed.map((item) => [item.id, item]))
    const result = existing.map((item) => {
      if (item[ownerField] !== user.teacherId) return item
      const replacement = proposedById.get(item.id)
      return replacement && replacement[ownerField] === user.teacherId ? replacement : item
    })
    const existingIds = new Set(existing.map((item) => item.id))
    for (const item of proposed) {
      if (!existingIds.has(item.id) && item[ownerField] === user.teacherId) result.push(item)
    }
    return result
  }

  const merged = {
    ...current,
    attendance: mergeTeacherOwned(current.attendance, submitted.attendance, 'teacherId'),
    marks: mergeTeacherOwned(current.marks, submitted.marks, 'teacherId'),
    audit: submitted.audit || current.audit,
    notifications: submitted.notifications || current.notifications,
  }
  await writeWorkspaceData(schoolId, sanitizeWorkspaceForStorage(merged))
  await invalidateStateCaches(schoolId)
  return readState(user)
}
