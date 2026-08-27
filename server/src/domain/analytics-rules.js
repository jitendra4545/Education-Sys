export function academicYearForDate(dateValue, startMonth = 4) {
  const date = new Date(`${dateValue}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const startYear = month >= startMonth ? year : year - 1
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

export function academicMonthBuckets(academicYear, startMonth = 4) {
  const startYear = Number(String(academicYear || '').split('-')[0]) || new Date().getFullYear()
  return Array.from({ length: 12 }, (_, index) => {
    const raw = Number(startMonth || 4) + index
    const month = ((raw - 1) % 12) + 1
    const year = startYear + Math.floor((raw - 1) / 12)
    const date = new Date(year, month - 1, 1)
    return { key: `${year}-${String(month).padStart(2, '0')}`, label: date.toLocaleString('en-IN', { month: 'short' }) }
  })
}

export function percentage(numerator, denominator) {
  return denominator ? Math.round((numerator / denominator) * 1000) / 10 : 0
}

export function dateDaysUntil(dateValue, now = new Date()) {
  if (!dateValue) return null
  const end = new Date(`${dateValue}T23:59:59`)
  if (Number.isNaN(end.getTime())) return null
  return Math.ceil((end.getTime() - now.getTime()) / 86400000)
}

export function billingState(school, now = new Date()) {
  const payments = school.subscriptionPayments || []
  const paidTotal = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  const latest = payments.slice().sort((a, b) => String(b.paidAt || '').localeCompare(String(a.paidAt || '')))[0]
  const daysToExpiry = dateDaysUntil(school.accessEndsAt, now)
  if (!school.active) return { status: 'Suspended', pending: false, pendingAmount: 0, reason: 'Institution suspended', paidTotal, latest, daysToExpiry }
  if (!school.onboardingPaid) return { status: 'Onboarding pending', pending: true, pendingAmount: Number(school.onboardingFee || 0), reason: 'Onboarding payment required', paidTotal, latest, daysToExpiry }
  if (daysToExpiry !== null && daysToExpiry < 0) return { status: 'Renewal overdue', pending: true, pendingAmount: Number(school.subscriptionFee || 0), reason: 'Subscription expired', paidTotal, latest, daysToExpiry }
  if (daysToExpiry !== null && daysToExpiry <= 30) return { status: 'Renewal due soon', pending: false, pendingAmount: Number(school.subscriptionFee || 0), reason: `Expires in ${daysToExpiry} day${daysToExpiry === 1 ? '' : 's'}`, paidTotal, latest, daysToExpiry }
  return { status: 'Current', pending: false, pendingAmount: 0, reason: 'Billing current', paidTotal, latest, daysToExpiry }
}

export function schoolPerformance(school, data) {
  const academicYear = school.activeAcademicYear
  const students = (data.students || []).filter((student) => student.status !== 'Archived')
  const teachers = (data.teachers || []).filter((teacher) => teacher.status === 'Active')
  const attendance = (data.attendance || []).filter((record) => record.academicYear === academicYear)
  const attendanceValues = attendance.flatMap((record) => Object.values(record.records || {}))
  const present = attendanceValues.filter((value) => value === 'Present').length
  const attendancePct = percentage(present, attendanceValues.length)
  const marks = (data.marks || []).filter((mark) => mark.academicYear === academicYear)
  const scores = marks.flatMap((mark) => Object.values(mark.scores || {}))
  const obtained = scores.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
  const maximum = scores.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
  const academicAverage = percentage(obtained, maximum)
  const feePayments = (data.payments || []).filter((payment) => academicYearForDate(payment.date, school.academicStartMonth) === academicYear)
  const feeCollected = feePayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  const months = academicMonthBuckets(academicYear, school.academicStartMonth)
  const monthly = months.map((month) => {
    const monthAttendance = attendance.filter((record) => String(record.date || '').slice(0, 7) === month.key).flatMap((record) => Object.values(record.records || {}))
    const monthPresent = monthAttendance.filter((value) => value === 'Present').length
    const monthMarks = marks.filter((mark) => {
      const date = new Date(Number(mark.updatedAt || 0))
      return !Number.isNaN(date.getTime()) && `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` === month.key
    }).flatMap((mark) => Object.values(mark.scores || {}))
    const monthObtained = monthMarks.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
    const monthMaximum = monthMarks.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
    return {
      key: month.key,
      label: month.label,
      attendance: percentage(monthPresent, monthAttendance.length),
      academicAverage: percentage(monthObtained, monthMaximum),
      feeCollected: feePayments.filter((payment) => String(payment.date || '').slice(0, 7) === month.key).reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
      admissions: students.filter((student) => String(student.admissionDate || '').slice(0, 7) === month.key).length,
    }
  })
  return { academicYear, students: students.length, teachers: teachers.length, attendancePct, academicAverage, feeCollected, feePayments: feePayments.length, resultRecords: marks.length, attendanceSessions: attendance.length, monthly }
}
