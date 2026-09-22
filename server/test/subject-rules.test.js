import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalSubjectName, mergeTeacherNoticeAcknowledgements, normalizeSubjectWorkspace } from '../src/domain/subject-rules.js'

test('subject aliases normalize to one institution-wide name', () => {
  assert.equal(canonicalSubjectName('eng'), 'ENGLISH')
  assert.equal(canonicalSubjectName('Maths'), 'MATHEMATICS')
  const data = normalizeSubjectWorkspace({ subjects: { '8-A': ['English', 'ENG', 'math'] }, teachers: [{ subjects: ['maths'] }], exams: [], marks: [], timetable: [] })
  assert.deepEqual(data.subjects['8-A'], ['ENGLISH', 'MATHEMATICS'])
  assert.deepEqual(data.subjectCatalog, ['ENGLISH', 'MATHEMATICS'])
})

test('teacher acknowledgement merge adds only their own acknowledgement', () => {
  const notice = { id: 'n1', audience: 'Teachers', requiresAcknowledgement: true, acknowledgements: [] }
  const result = mergeTeacherNoticeAcknowledgements([notice], [{ ...notice, title: 'tampered', acknowledgements: [{ teacherId: 't1', userName: 'Asha', at: 1 }, { teacherId: 't2', userName: 'Other', at: 1 }] }], { id: 't1', name: 'Asha' })
  assert.equal(result[0].title, undefined)
  assert.deepEqual(result[0].acknowledgements.map(item => item.teacherId), ['t1'])
})
