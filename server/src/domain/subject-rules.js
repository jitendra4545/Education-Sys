const ALIASES = { ENG: 'ENGLISH', 'ENGLISH LANGUAGE': 'ENGLISH', MATH: 'MATHEMATICS', MATHS: 'MATHEMATICS', SCI: 'SCIENCE', SST: 'SOCIAL SCIENCE', 'SOCIAL STUDIES': 'SOCIAL SCIENCE', CHEM: 'CHEMISTRY', BIO: 'BIOLOGY', ORIYA: 'ODIA', IT: 'COMPUTER SCIENCE', COMPUTER: 'COMPUTER SCIENCE', EVS: 'ENVIRONMENTAL SCIENCE', GK: 'GENERAL KNOWLEDGE', PE: 'PHYSICAL EDUCATION', ACCOUNTS: 'ACCOUNTANCY' }

export function canonicalSubjectName(value) {
  const clean = String(value || '').trim().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').toUpperCase()
  return ALIASES[clean] || clean
}

export function uniqueSubjects(values = []) {
  return [...new Set(values.map(canonicalSubjectName).filter(Boolean))].sort()
}

export function normalizeSubjectWorkspace(data = {}) {
  const subjects = Object.fromEntries(Object.entries(data.subjects || {}).map(([group, values]) => [group, uniqueSubjects(values)]))
  const teachers = (data.teachers || []).map(teacher => ({ ...teacher, subjects: uniqueSubjects(teacher.subjects || []) }))
  const exams = (data.exams || []).map(exam => ({ ...exam, subjects: uniqueSubjects(exam.subjects || []), classSections: exam.classSections || [] }))
  const marks = (data.marks || []).map(mark => {
    const scores = {}
    for (const [raw, score] of Object.entries(mark.scores || {})) {
      const subject = canonicalSubjectName(raw)
      if (subject && !scores[subject]) scores[subject] = score
    }
    return { ...mark, scores }
  })
  const timetable = (data.timetable || []).map(entry => ({ ...entry, subject: canonicalSubjectName(entry.subject) }))
  const subjectCatalog = uniqueSubjects([...(data.subjectCatalog || []), ...Object.values(subjects).flat(), ...teachers.flatMap(item => item.subjects), ...exams.flatMap(item => item.subjects), ...marks.flatMap(item => Object.keys(item.scores)), ...timetable.map(item => item.subject)])
  return { ...data, subjects, teachers, exams, marks, timetable, subjectCatalog }
}

export function mergeTeacherNoticeAcknowledgements(existing = [], proposed = [], teacher) {
  if (!teacher) return existing
  const proposedById = new Map(proposed.map(notice => [notice.id, notice]))
  return existing.map(notice => {
    const visible = notice.audience !== 'Selected teachers' || (notice.teacherIds || []).includes(teacher.id)
    const incoming = proposedById.get(notice.id)
    if (!visible || !incoming || !notice.requiresAcknowledgement) return notice
    const ack = (incoming.acknowledgements || []).find(item => item.teacherId === teacher.id)
    if (!ack || (notice.acknowledgements || []).some(item => item.teacherId === teacher.id)) return notice
    return { ...notice, acknowledgements: [...(notice.acknowledgements || []), { teacherId: teacher.id, userName: teacher.name, at: Number(ack.at || Date.now()) }] }
  })
}
