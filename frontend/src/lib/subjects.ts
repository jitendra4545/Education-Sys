import type { MarkRecord, SchoolData } from './eduflow-store'

const ALIASES: Record<string, string> = {
  ENG: 'ENGLISH', 'ENGLISH LANGUAGE': 'ENGLISH', MATH: 'MATHEMATICS', MATHS: 'MATHEMATICS',
  SCI: 'SCIENCE', SST: 'SOCIAL SCIENCE', 'SOCIAL STUDIES': 'SOCIAL SCIENCE',
  CHEM: 'CHEMISTRY', BIO: 'BIOLOGY', ORIYA: 'ODIA', IT: 'COMPUTER SCIENCE',
  COMPUTER: 'COMPUTER SCIENCE', EVS: 'ENVIRONMENTAL SCIENCE', GK: 'GENERAL KNOWLEDGE',
  PE: 'PHYSICAL EDUCATION', ACCOUNTS: 'ACCOUNTANCY',
}

export function canonicalSubjectName(value: string) {
  const clean = String(value || '').trim().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').toUpperCase()
  return ALIASES[clean] || clean
}

export function uniqueSubjects(values: string[]) {
  return [...new Set(values.map(canonicalSubjectName).filter(Boolean))].sort()
}

export function institutionSubjects(data: SchoolData) {
  return uniqueSubjects([
    ...(data.subjectCatalog || []),
    ...Object.values(data.subjects || {}).flat(),
    ...(data.teachers || []).flatMap((teacher) => teacher.subjects || []),
    ...(data.exams || []).flatMap((exam) => exam.subjects || []),
    ...(data.marks || []).flatMap((mark) => Object.keys(mark.scores || {})),
    ...(data.timetable || []).map((entry) => entry.subject),
  ])
}

export function normalizeSubjectData(data: SchoolData): SchoolData {
  const normalizeScores = (mark: MarkRecord): MarkRecord => {
    const scores: MarkRecord['scores'] = {}
    for (const [name, score] of Object.entries(mark.scores || {})) {
      const subject = canonicalSubjectName(name)
      if (subject && !scores[subject]) scores[subject] = score
    }
    return { ...mark, scores }
  }
  const next = {
    ...data,
    teachers: (data.teachers || []).map((teacher) => ({ ...teacher, subjects: uniqueSubjects(teacher.subjects || []) })),
    exams: (data.exams || []).map((exam) => ({ ...exam, subjects: uniqueSubjects(exam.subjects || []), classSections: exam.classSections || [] })),
    subjects: Object.fromEntries(Object.entries(data.subjects || {}).map(([group, subjects]) => [group, uniqueSubjects(subjects)])),
    marks: (data.marks || []).map(normalizeScores),
    timetable: (data.timetable || []).map((entry) => ({ ...entry, subject: canonicalSubjectName(entry.subject) })),
  }
  return { ...next, subjectCatalog: institutionSubjects(next) }
}
