import { classKey, feeInstallments, installmentPaid, type School, type SchoolData, type Session, type CalendarEvent, type EduFlowDB, type Section } from './eduflow-store'

export type RecordTarget = { kind: 'student' | 'teacher' | 'receipt' | 'institution'; id: string; section: Section; label: string; detail: string }
export type AttendanceJump = { group: string; date: string }
export function localDate(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}` }
export function dateAfter(date: string, days: number) { const value = new Date(`${date}T12:00:00`); value.setDate(value.getDate()+days); return localDate(value) }
export function searchRecords(db: EduFlowDB, session: Session, query: string): RecordTarget[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  if (session.role === 'Administrator') return db.schools.filter(s => `${s.name} ${s.code} ${s.city}`.toLowerCase().includes(q)).slice(0,30).map(s => ({kind:'institution', id:s.id, section:'Schools', label:s.name, detail:`${s.code} · ${s.city}`}))
  const data = db.data[session.schoolId || '']
  if (!data) return []
  const results: RecordTarget[] = data.students.filter(s => `${s.name} ${s.admissionNo} ${s.parentPhone}`.toLowerCase().includes(q)).slice(0,15).map(s => ({kind:'student',id:s.id,section:'Students',label:s.name,detail:`${s.admissionNo} · ${classKey(s)}`}))
  if (session.role === 'School Admin') {
    results.push(...data.teachers.filter(t => `${t.name} ${t.email} ${t.employeeId}`.toLowerCase().includes(q)).slice(0,10).map(t => ({kind:'teacher' as const,id:t.id,section:'Teachers' as const,label:t.name,detail:`${t.employeeId} · Teacher`})))
    results.push(...data.payments.filter(p => `${p.receiptNo} ${data.students.find(s=>s.id===p.studentId)?.name || ''}`.toLowerCase().includes(q)).slice(0,10).map(p => ({kind:'receipt' as const,id:p.id,section:'Fees' as const,label:p.receiptNo,detail:`${data.students.find(s=>s.id===p.studentId)?.name || 'Student'} · Receipt`})))
  }
  return results
}

export function attendanceCompletion(data: SchoolData, school: School, session: Session, date: string, holidays: CalendarEvent[] = [], calendarKnown = true) {
  const weekday = new Date(`${date}T12:00:00`).toLocaleDateString('en-US',{weekday:'long'})
  const teacher = data.teachers.find(t=>t.id===session.teacherId)
  const timetable = (data.timetable || []).filter(t=>t.academicYear===school.activeAcademicYear)
  const todayPeriods = timetable.filter(t=>t.day===weekday)
  const isHoliday = weekday==='Sunday' || holidays.some(e=>e.type==='Holiday' && e.startDate<=date && e.endDate>=date)
  const groups = [...new Set(data.students.filter(s=>s.status==='Active' && (!s.admissionDate || s.admissionDate<=date)).map(classKey))].sort()
  return groups.filter(group => session.role !== 'Teacher' || teacher?.assignedClasses.includes(group) || timetable.some(t=>t.teacherId===session.teacherId && classKey(t)===group)).map(group=>{
    const roster=data.students.filter(s=>s.status==='Active' && classKey(s)===group && (!s.admissionDate || s.admissionDate<=date))
    const submitted=data.attendance.filter(a=>a.academicYear===school.activeAcademicYear && a.date===date && classKey(a)===group).sort((a,b)=>b.updatedAt-a.updatedAt)[0]
    const draft=(data.attendanceDrafts || []).filter(a=>a.academicYear===school.activeAcademicYear && a.date===date && classKey(a)===group && (session.role!=='Teacher'||a.teacherId===session.teacherId)).sort((a,b)=>b.updatedAt-a.updatedAt)[0]
    const planned=todayPeriods.filter(t=>classKey(t)===group)
    const hasSchedule=timetable.some(t=>classKey(t)===group)
    const source=submitted || draft
    const marked=source ? roster.filter(s=>!!source.records[s.id]).length : 0
    const status = submitted ? (marked===roster.length ? 'Submitted' : 'Incomplete') : draft ? 'Draft' : isHoliday ? 'Holiday' : hasSchedule && !planned.length ? 'Not scheduled' : !calendarKnown ? 'Check calendar' : 'Not started'
    const responsible=[...new Set(planned.map(t=>t.teacherName))].join(', ') || data.teachers.filter(t=>t.status==='Active' && t.assignedClasses.includes(group)).map(t=>t.name).join(', ') || 'Unassigned'
    return {group,roster:roster.length,marked,status,responsible,updatedAt:source?.updatedAt,submittedBy:submitted?.teacherName,actionable:!isHoliday && calendarKnown && ['Not started','Draft','Incomplete'].includes(status) && (!hasSchedule || planned.length>0)}
  })
}

export function feeFollowUpRows(data: SchoolData, school: School, today = localDate()) {
  return data.students.flatMap(student=>feeInstallments(student,school).map(installment=>{
    const history=(data.feeFollowUps || []).filter(f=>f.studentId===student.id && f.installmentKey===installment.key && f.academicYear===school.activeAcademicYear).sort((a,b)=>b.createdAt-a.createdAt)
    const latest=history[0]
    const balance=Math.max(0,installment.amount-installmentPaid(data,student.id,installment.key))
    const settled=balance<0.01
    const closed=!settled && latest?.outcome==='Closed'
    const nextDate=latest?.nextFollowUp || installment.dueDate
    const due=!settled && !closed && student.status==='Active' && nextDate<=today
    return {student,installment,history,latest,balance,settled,closed,nextDate,due,overdue:!settled&&installment.dueDate<today}
  })).filter(row=>row.history.length || row.student.status==='Active' && !row.settled).sort((a,b)=>Number(b.due)-Number(a.due)||a.nextDate.localeCompare(b.nextDate)||a.student.name.localeCompare(b.student.name))
}
