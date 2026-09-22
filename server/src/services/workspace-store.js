import crypto from 'node:crypto'
import { Workspace } from '../models/Workspace.js'
import { WorkspaceSection } from '../models/WorkspaceSection.js'

export const WORKSPACE_SECTIONS = ['attendanceDrafts', 'feeFollowUps', 'students', 'teachers', 'attendance', 'payments', 'exams', 'subjects', 'subjectCatalog', 'marks', 'salaries', 'timetable', 'audit', 'notifications', 'notices']

function defaults(section) { return section === 'subjects' ? {} : [] }
function checksum(value) { return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex') }

export async function readWorkspaceData(schoolId) {
  const docs = await WorkspaceSection.find({ schoolId }).select({ section: 1, data: 1, _id: 0 }).lean()
  if (docs.length) {
    const result = Object.fromEntries(WORKSPACE_SECTIONS.map((section) => [section, defaults(section)]))
    docs.forEach((doc) => { if (WORKSPACE_SECTIONS.includes(doc.section)) result[doc.section] = doc.data })
    return result
  }

  // Backward-compatible lazy migration from the older single-document workspace format.
  const legacy = await Workspace.findOne({ schoolId }).lean()
  const data = legacy?.data || Object.fromEntries(WORKSPACE_SECTIONS.map((section) => [section, defaults(section)]))
  if (legacy) await writeWorkspaceData(schoolId, data)
  return data
}

export async function writeWorkspaceData(schoolId, data) {
  const existing = await WorkspaceSection.find({ schoolId }).select({ section: 1, checksum: 1, _id: 0 }).lean()
  const existingChecksums = new Map(existing.map((item) => [item.section, item.checksum]))
  const operations = []

  for (const section of WORKSPACE_SECTIONS) {
    const value = data?.[section] ?? defaults(section)
    const nextChecksum = checksum(value)
    if (existingChecksums.get(section) === nextChecksum) continue
    operations.push({
      updateOne: {
        filter: { schoolId, section },
        update: { $set: { data: value, checksum: nextChecksum } },
        upsert: true,
      },
    })
  }

  if (operations.length) await WorkspaceSection.bulkWrite(operations, { ordered: true })
  return { changedSections: operations.length }
}

export async function ensureWorkspace(schoolId, data) {
  const count = await WorkspaceSection.countDocuments({ schoolId })
  if (!count) await writeWorkspaceData(schoolId, data)
}

export async function schoolWorkspaceCounts(schoolIds) {
  const ids = [...new Set((schoolIds || []).filter(Boolean))]
  if (!ids.length) return {}
  const docs = await WorkspaceSection.find({ schoolId: { $in: ids }, section: { $in: ['students', 'teachers'] } })
    .select({ schoolId: 1, section: 1, data: 1, _id: 0 }).lean()
  const counts = Object.fromEntries(ids.map((id) => [id, { studentCount: 0, teacherCount: 0 }]))
  docs.forEach((doc) => {
    if (doc.section === 'students') counts[doc.schoolId].studentCount = (doc.data || []).filter((item) => item.status !== 'Archived').length
    if (doc.section === 'teachers') counts[doc.schoolId].teacherCount = (doc.data || []).filter((item) => item.status === 'Active').length
  })

  // Lazy fallback for schools not yet migrated to partitioned sections.
  const missing = ids.filter((id) => !docs.some((doc) => doc.schoolId === id))
  if (missing.length) {
    const legacy = await Workspace.find({ schoolId: { $in: missing } }).select({ schoolId: 1, data: 1, _id: 0 }).lean()
    for (const item of legacy) {
      counts[item.schoolId] = {
        studentCount: (item.data?.students || []).filter((student) => student.status !== 'Archived').length,
        teacherCount: (item.data?.teachers || []).filter((teacher) => teacher.status === 'Active').length,
      }
      await writeWorkspaceData(item.schoolId, item.data || {})
    }
  }
  return counts
}
