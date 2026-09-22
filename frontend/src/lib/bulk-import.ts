import * as XLSX from 'xlsx'
import { type School, type Student, type Teacher, uid } from './eduflow-store'

export type ImportMode = 'Skip' | 'Update'
export type BulkImportIssue = {
  level: 'Error' | 'Warning'
  entity: 'Student' | 'Teacher' | 'File'
  row?: number
  message: string
}
export type GeneratedTeacherCredential = { employeeId: string; name: string; email: string; password: string }
export type BulkImportPreview = {
  filename: string
  students: Student[]
  teachers: Teacher[]
  issues: BulkImportIssue[]
  generatedCredentials: GeneratedTeacherCredential[]
  detectedSheets: string[]
}

const STUDENT_TEMPLATE_HEADERS = [
  'Admission No', 'Student Name', 'Date of Birth', 'Gender', 'Class', 'Section', 'Roll No',
  'Admission Date', 'Parent Name', 'Parent Phone', 'Parent Email', 'Address', 'Fee Plan',
  'Annual Fee', 'Admission Fee', 'Uses Transport', 'Vehicle Fee', 'Fee Start Month', 'Installment Mode', 'Custom Installment Amount', 'Status',
]
const TEACHER_TEMPLATE_HEADERS = [
  'Employee ID', 'Teacher Name', 'Email', 'Temporary Password', 'Phone', 'Joining Date',
  'Subjects', 'Assigned Classes', 'Monthly Salary', 'Status',
]

function normalizeHeader(value: unknown) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function asText(value: unknown) {
  return String(value ?? '').trim()
}

function rowValue(row: Record<string, unknown>, aliases: string[]) {
  const keys = Object.keys(row)
  const wanted = new Set(aliases.map(normalizeHeader))
  const key = keys.find((candidate) => wanted.has(normalizeHeader(candidate)))
  return key ? row[key] : ''
}

function numeric(value: unknown, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const cleaned = String(value ?? '').replace(/[₹,\s]/g, '')
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : fallback
}

function monthNumber(value: unknown, fallback: number) {
  const direct = Math.round(numeric(value, Number.NaN))
  if (Number.isFinite(direct) && direct >= 1 && direct <= 12) return direct
  const name = asText(value).toLowerCase().slice(0, 3)
  const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
  const index = months.indexOf(name)
  return index >= 0 ? index + 1 : fallback
}

function normalizeDate(value: unknown) {
  if (!value) return ''
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  if (typeof value === 'number' && value > 1000) {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
  }
  const text = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const dmy = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/)
  if (dmy) return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10)
}

function normalizeFeePlan(value: unknown): Student['feePlan'] {
  const text = asText(value).toLowerCase()
  if (text.includes('half')) return 'Half-Yearly'
  if (text.includes('year') || text.includes('annual')) return 'Yearly'
  return 'Monthly'
}

function normalizeStudentStatus(value: unknown): Student['status'] {
  return asText(value).toLowerCase().startsWith('arch') || asText(value).toLowerCase().startsWith('inactive') ? 'Archived' : 'Active'
}

function normalizeTeacherStatus(value: unknown): Teacher['status'] {
  return asText(value).toLowerCase().startsWith('inact') ? 'Inactive' : 'Active'
}

function splitList(value: unknown) {
  return asText(value).split(/[;,|]/).map((item) => item.trim()).filter(Boolean)
}

function randomTemporaryPassword() {
  const body = Math.random().toString(36).slice(2, 8)
  return `Edu${body.charAt(0).toUpperCase()}${body.slice(1)}@26`
}

function looksLikeStudentSheet(rows: Record<string, unknown>[], name: string) {
  if (name.toLowerCase().includes('student')) return true
  const headers = Object.keys(rows[0] || {}).map(normalizeHeader)
  return headers.some((header) => ['admissionno', 'admissionnumber', 'studentname', 'rollno', 'rollnumber'].includes(header))
}

function looksLikeTeacherSheet(rows: Record<string, unknown>[], name: string) {
  if (name.toLowerCase().includes('teacher') || name.toLowerCase().includes('staff')) return true
  const headers = Object.keys(rows[0] || {}).map(normalizeHeader)
  return headers.some((header) => ['employeeid', 'teachername', 'subjects', 'assignedclasses'].includes(header))
}

function parseStudents(rows: Record<string, unknown>[], school: School, issues: BulkImportIssue[]) {
  const students: Student[] = []
  rows.forEach((row, index) => {
    const excelRow = index + 2
    const admissionNo = asText(rowValue(row, ['Admission No', 'Admission Number', 'Admission ID', 'Student ID']))
    const name = asText(rowValue(row, ['Student Name', 'Name', 'Full Name']))
    const className = asText(rowValue(row, ['Class', 'Class Name', 'Grade']))
    const section = asText(rowValue(row, ['Section']))
    if (!admissionNo && !name && !className && !section) return
    if (!admissionNo || !name || !className || !section) {
      issues.push({ level: 'Error', entity: 'Student', row: excelRow, message: 'Admission No, Student Name, Class and Section are required.' })
      return
    }
    const annualFee = numeric(rowValue(row, ['Annual Fee', 'Yearly Fee', 'Total Annual Fee']), 0)
    const admissionFee = numeric(rowValue(row, ['Admission Fee', 'One Time Admission Fee']), 0)
    const vehicleFee = numeric(rowValue(row, ['Vehicle Fee', 'Transport Fee', 'Bus Fee']), 0)
    const usesTransportText = asText(rowValue(row, ['Uses Transport', 'Uses Vehicle', 'Transport'])).toLowerCase()
    const usesTransport = ['yes', 'y', 'true', '1'].includes(usesTransportText) || vehicleFee > 0
    if (annualFee < 0 || admissionFee < 0 || vehicleFee < 0) {
      issues.push({ level: 'Error', entity: 'Student', row: excelRow, message: `${admissionNo}: Fee amounts cannot be negative.` })
      return
    }
    const feeStartMonth = monthNumber(rowValue(row, ['Fee Start Month', 'Academic Start Month']), school.academicStartMonth)
    const installmentModeText = asText(rowValue(row, ['Installment Mode', 'Fee Installment Mode'])).toLowerCase()
    const customInstallmentAmount = Math.max(0, numeric(rowValue(row, ['Custom Installment Amount', 'Planned Installment Amount']), 0))
    const installmentMode: Student['installmentMode'] = installmentModeText.startsWith('custom') || customInstallmentAmount > 0 ? 'Custom' : 'Auto'
    const admissionDate = normalizeDate(rowValue(row, ['Admission Date', 'Date of Admission'])) || new Date().toISOString().slice(0, 10)
    const genderRaw = asText(rowValue(row, ['Gender']))
    const gender = ['male', 'female', 'other'].includes(genderRaw.toLowerCase()) ? `${genderRaw.charAt(0).toUpperCase()}${genderRaw.slice(1).toLowerCase()}` : (genderRaw || 'Other')
    students.push({
      id: uid('stu'), admissionNo, name,
      dob: normalizeDate(rowValue(row, ['Date of Birth', 'DOB', 'Birth Date'])),
      gender, className, section,
      roll: asText(rowValue(row, ['Roll No', 'Roll Number', 'Roll'])) || admissionNo,
      admissionDate,
      parentName: asText(rowValue(row, ['Parent Name', 'Guardian Name', 'Father Name', 'Mother Name'])) || 'Not provided',
      parentPhone: asText(rowValue(row, ['Parent Phone', 'Guardian Phone', 'Phone', 'Mobile'])) || '',
      parentEmail: asText(rowValue(row, ['Parent Email', 'Guardian Email'])),
      address: asText(rowValue(row, ['Address', 'Home Address'])),
      feePlan: normalizeFeePlan(rowValue(row, ['Fee Plan', 'Payment Plan', 'Fee Frequency'])),
      annualFee,
      admissionFee,
      usesTransport,
      vehicleFee: usesTransport ? vehicleFee : 0,
      feeStartMonth,
      installmentMode,
      customInstallmentAmount,
      status: normalizeStudentStatus(rowValue(row, ['Status'])),
      documents: [],
      academicHistory: [{ academicYear: school.activeAcademicYear, className, section, status: 'Active', date: admissionDate }],
    })
  })
  return students
}

function parseTeachers(rows: Record<string, unknown>[], issues: BulkImportIssue[], generatedCredentials: GeneratedTeacherCredential[]) {
  const teachers: Teacher[] = []
  rows.forEach((row, index) => {
    const excelRow = index + 2
    const employeeId = asText(rowValue(row, ['Employee ID', 'Employee No', 'Staff ID', 'Teacher ID']))
    const name = asText(rowValue(row, ['Teacher Name', 'Name', 'Full Name']))
    const email = asText(rowValue(row, ['Email', 'Teacher Email', 'Login Email'])).toLowerCase()
    if (!employeeId && !name && !email) return
    if (!employeeId || !name || !email) {
      issues.push({ level: 'Error', entity: 'Teacher', row: excelRow, message: 'Employee ID, Teacher Name and Email are required.' })
      return
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      issues.push({ level: 'Error', entity: 'Teacher', row: excelRow, message: `${employeeId}: Enter a valid teacher email.` })
      return
    }
    let password = asText(rowValue(row, ['Temporary Password', 'Password', 'Login Password']))
    if (password && password.length < 8) {
      issues.push({ level: 'Warning', entity: 'Teacher', row: excelRow, message: `${employeeId}: Password was shorter than 8 characters, so EduFlow generated a secure temporary password.` })
      password = ''
    }
    if (!password) {
      issues.push({ level: 'Warning', entity: 'Teacher', row: excelRow, message: `${employeeId}: Temporary Password is blank. EduFlow will generate one if this is a new teacher account.` })
    }
    const salary = numeric(rowValue(row, ['Monthly Salary', 'Salary']), 0)
    if (salary < 0) {
      issues.push({ level: 'Error', entity: 'Teacher', row: excelRow, message: `${employeeId}: Monthly Salary cannot be negative.` })
      return
    }
    teachers.push({
      id: uid('teacher'), employeeId, name, email, password,
      phone: asText(rowValue(row, ['Phone', 'Mobile', 'Teacher Phone'])),
      joiningDate: normalizeDate(rowValue(row, ['Joining Date', 'Date of Joining'])) || new Date().toISOString().slice(0, 10),
      subjects: splitList(rowValue(row, ['Subjects', 'Subject'])),
      assignedClasses: splitList(rowValue(row, ['Assigned Classes', 'Classes', 'Class Assignment'])),
      salary,
      status: normalizeTeacherStatus(rowValue(row, ['Status'])),
    })
  })
  return teachers
}

export async function parseBulkImportFile(file: File, school: School): Promise<BulkImportPreview> {
  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const issues: BulkImportIssue[] = []
  const generatedCredentials: GeneratedTeacherCredential[] = []
  const students: Student[] = []
  const teachers: Teacher[] = []
  const detectedSheets: string[] = []

  workbook.SheetNames.forEach((sheetName: string) => {
    const sheet = workbook.Sheets[sheetName]
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false }) as Record<string, unknown>[]
    if (!rows.length || sheetName.toLowerCase().includes('instruction')) return
    if (looksLikeStudentSheet(rows, sheetName)) {
      detectedSheets.push(`${sheetName} → Students`)
      students.push(...parseStudents(rows, school, issues))
      return
    }
    if (looksLikeTeacherSheet(rows, sheetName)) {
      detectedSheets.push(`${sheetName} → Teachers`)
      teachers.push(...parseTeachers(rows, issues, generatedCredentials))
      return
    }
    issues.push({ level: 'Warning', entity: 'File', message: `Sheet “${sheetName}” was skipped because EduFlow could not identify it as Students or Teachers.` })
  })

  if (!students.length && !teachers.length) {
    issues.push({ level: 'Error', entity: 'File', message: 'No importable Students or Teachers rows were detected. Download the EduFlow template and keep its column names.' })
  }

  const studentSeen = new Set<string>()
  students.forEach((student) => {
    const key = student.admissionNo.toLowerCase()
    if (studentSeen.has(key)) issues.push({ level: 'Warning', entity: 'Student', message: `Duplicate Admission No inside upload will be imported once: ${student.admissionNo}` })
    studentSeen.add(key)
  })
  const teacherEmailSeen = new Set<string>()
  const teacherIdSeen = new Set<string>()
  teachers.forEach((teacher) => {
    const email = teacher.email.toLowerCase(); const id = teacher.employeeId.toLowerCase()
    if (teacherEmailSeen.has(email)) issues.push({ level: 'Warning', entity: 'Teacher', message: `Duplicate teacher email inside upload will be imported once: ${teacher.email}` })
    if (teacherIdSeen.has(id)) issues.push({ level: 'Warning', entity: 'Teacher', message: `Duplicate Employee ID inside upload will be imported once: ${teacher.employeeId}` })
    teacherEmailSeen.add(email); teacherIdSeen.add(id)
  })

  return { filename: file.name, students, teachers, issues, generatedCredentials, detectedSheets }
}

export function downloadBulkImportWorkbookTemplate(school: School) {
  const studentExample = [
    'ADM-001', 'Aarav Sharma', '2013-05-18', 'Male', 'Grade 8', 'A', '01',
    new Date().toISOString().slice(0, 10), 'Rajesh Sharma', '9876543210', 'parent@example.com',
    'Jaipur', 'Monthly', 24000, school.academicStartMonth, 'Auto', '', 'Active',
  ]
  const teacherExample = [
    'T-001', 'Meera Joshi', 'meera@example.com', '', '9812345678', new Date().toISOString().slice(0, 10),
    'Mathematics; Science', 'Grade 8-A; Grade 9-A', 32000, 'Active',
  ]
  const studentSheet = XLSX.utils.aoa_to_sheet([STUDENT_TEMPLATE_HEADERS, studentExample])
  const teacherSheet = XLSX.utils.aoa_to_sheet([TEACHER_TEMPLATE_HEADERS, teacherExample])
  const instructionSheet = XLSX.utils.aoa_to_sheet([
    ['EduFlow Bulk Onboarding Template'],
    ['Use this workbook to migrate an existing institution into EduFlow. Keep the Students and Teachers sheet names and header row.'],
    ['Students', 'Required: Admission No, Student Name, Class, Section. Annual Fee is flexible and can be different for every student.'],
    ['Teachers', 'Required: Employee ID, Teacher Name, Email. Leave Temporary Password blank and EduFlow will generate one during import.'],
    ['Lists', 'Separate multiple Subjects or Assigned Classes with semicolons, e.g. Mathematics; Science.'],
    ['Dates', 'Recommended format: YYYY-MM-DD.'],
    ['CSV', 'CSV uploads are supported too, but one CSV can contain only one entity type. Use the Student CSV or Teacher CSV template.'],
  ])
  studentSheet['!cols'] = STUDENT_TEMPLATE_HEADERS.map(() => ({ wch: 20 }))
  teacherSheet['!cols'] = TEACHER_TEMPLATE_HEADERS.map(() => ({ wch: 22 }))
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, instructionSheet, 'Instructions')
  XLSX.utils.book_append_sheet(workbook, studentSheet, 'Students')
  XLSX.utils.book_append_sheet(workbook, teacherSheet, 'Teachers')
  XLSX.writeFile(workbook, `EduFlow_${school.code}_Bulk_Onboarding_Template.xlsx`)
}

function downloadCsv(filename: string, headers: string[], example: Array<string | number>) {
  const sheet = XLSX.utils.aoa_to_sheet([headers, example])
  const csv = XLSX.utils.sheet_to_csv(sheet)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function downloadStudentCsvTemplate(school: School) {
  downloadCsv(`EduFlow_${school.code}_Students_Template.csv`, STUDENT_TEMPLATE_HEADERS, [
    'ADM-001', 'Aarav Sharma', '2013-05-18', 'Male', 'Grade 8', 'A', '01', new Date().toISOString().slice(0, 10),
    'Rajesh Sharma', '9876543210', 'parent@example.com', 'Jaipur', 'Monthly', 24000, school.academicStartMonth, 'Auto', '', 'Active',
  ])
}

export function downloadTeacherCsvTemplate(school: School) {
  downloadCsv(`EduFlow_${school.code}_Teachers_Template.csv`, TEACHER_TEMPLATE_HEADERS, [
    'T-001', 'Meera Joshi', 'meera@example.com', '', '9812345678', new Date().toISOString().slice(0, 10),
    'Mathematics; Science', 'Grade 8-A; Grade 9-A', 32000, 'Active',
  ])
}

export function downloadTeacherCredentialCsv(credentials: GeneratedTeacherCredential[], school: School) {
  if (!credentials.length) return
  const rows = [['Employee ID', 'Teacher Name', 'Email', 'Temporary Password'], ...credentials.map((item) => [item.employeeId, item.name, item.email, item.password])]
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  const csv = XLSX.utils.sheet_to_csv(sheet)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `EduFlow_${school.code}_Generated_Teacher_Credentials.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function makeGeneratedTeacherPassword() {
  return randomTemporaryPassword()
}
