function fail(message) { const error = new Error(message); error.status = 400; throw error }
function date(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value }
export function validateDailyWork(data, { draftsOnly = false } = {}) {
  const drafts=data.attendanceDrafts || []
  if (!Array.isArray(drafts)) fail('Attendance drafts must be a list')
  const ids=new Set()
  for(const draft of drafts) {
    if(!draft.id||ids.has(draft.id)) fail('Attendance drafts require unique IDs')
    ids.add(draft.id)
    if(!date(draft.date)||!draft.academicYear||!draft.className||!draft.section||!data.teachers?.some(t=>t.id===draft.teacherId)) fail('Attendance draft requires a valid date, group, academic year and teacher')
    if(!draft.records||Array.isArray(draft.records)||typeof draft.records!=='object') fail('Attendance draft records must be an object')
    for(const [studentId,status] of Object.entries(draft.records)) {
      if(!['Present','Absent','Late','Leave'].includes(status)||!data.students?.some(s=>s.id===studentId)) fail('Attendance draft contains an invalid student or attendance status')
    }
  }
  if(draftsOnly)return
  const followUps=data.feeFollowUps || []
  if(!Array.isArray(followUps)) fail('Fee follow-ups must be a list')
  ids.clear()
  for(const entry of followUps) {
    if(!entry.id||ids.has(entry.id)) fail('Fee follow-ups require unique IDs')
    ids.add(entry.id)
    if(!data.students?.some(s=>s.id===entry.studentId)||!entry.installmentKey||!entry.academicYear) fail('Follow-up requires a student, installment and academic year')
    if(!['Contacted','No response','Promised payment','Closed'].includes(entry.outcome)) fail('Invalid follow-up outcome')
    if(typeof entry.note!=='string'||!entry.note.trim()||entry.note.length>2000) fail('Follow-up note must contain 1–2000 characters')
    if(typeof entry.assignedTo!=='string'||!entry.assignedTo.trim()||entry.assignedTo.length>120) fail('Follow-up requires responsible staff')
    if(!Number.isFinite(entry.createdAt)||!entry.recordedBy) fail('Follow-up requires a recorded time and author')
    if(entry.outcome!=='Closed'&&!date(entry.nextFollowUp)) fail('Next follow-up date is required')
    if(entry.outcome==='Promised payment'&&!date(entry.promisedDate)) fail('Promised payment date is required')
  }
}

export function removeSubmittedDrafts(data) {
  return (data.attendanceDrafts || []).filter(draft=>!(data.attendance || []).some(record=>record.academicYear===draft.academicYear&&record.date===draft.date&&record.className===draft.className&&record.section===draft.section&&record.teacherId===draft.teacherId))
}
