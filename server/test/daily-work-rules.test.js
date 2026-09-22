import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDailyWork, removeSubmittedDrafts } from '../src/domain/daily-work-rules.js'
import { sanitizeTeacherView } from '../src/services/state-service.js'
import { WORKSPACE_SECTIONS, readWorkspaceData, writeWorkspaceData } from '../src/services/workspace-store.js'
import { WorkspaceSection } from '../src/models/WorkspaceSection.js'
const draft={id:'d1',teacherId:'t1',academicYear:'2026-27',date:'2026-09-21',className:'8',section:'A',records:{s1:'Present'}}
const entry={id:'f1',studentId:'s1',installmentKey:'2026-09',academicYear:'2026-27',outcome:'Promised payment',note:'Called guardian',assignedTo:'Admin',recordedBy:'Admin',createdAt:1,nextFollowUp:'2026-09-25',promisedDate:'2026-09-25'}
const data={students:[{id:'s1',className:'8',section:'A'}],teachers:[{id:'t1'}],attendanceDrafts:[draft],feeFollowUps:[entry]}
test('daily work validates records and rejects malformed follow-ups/drafts',()=>{
  assert.doesNotThrow(()=>validateDailyWork(data))
  for(const change of [{note:''},{nextFollowUp:'2026-02-30'},{promisedDate:''},{outcome:'Invalid'},{studentId:'foreign'}]) assert.throws(()=>validateDailyWork({...data,feeFollowUps:[{...entry,...change}]}))
  assert.throws(()=>validateDailyWork({...data,attendanceDrafts:[{...draft,records:{foreign:'Present'}}]}))
  assert.throws(()=>validateDailyWork({...data,attendanceDrafts:[{...draft,records:{s1:'Unknown'}}]}))
})
test('submitting attendance removes only matching teacher drafts, without affecting reports',()=>{
  assert.deepEqual(removeSubmittedDrafts({...data,attendance:[{...draft,id:'submitted'}]}),[])
  assert.equal(removeSubmittedDrafts({...data,attendance:[{...draft,teacherId:'other'}]}).length,1)
  assert.equal(removeSubmittedDrafts({...data,attendance:[]}).length,1)
})
test('teacher state excludes fee follow-ups, financial audit/notifications and others drafts',()=>{
  const result=sanitizeTeacherView({...data,attendanceDrafts:[draft,{...draft,id:'d2',teacherId:'t2'}],audit:[{entity:'FeeFollowUp',action:'Private contact note'},{entity:'Attendance'}],notifications:[{section:'Fee Follow-ups'},{section:'Attendance'}]},'t1')
  assert.deepEqual(result.feeFollowUps,[]);assert.deepEqual(result.attendanceDrafts,[draft]);assert.equal(result.audit.length,1);assert.equal(result.notifications.length,1)
})
test('new sections round-trip through workspace storage and old workspaces get defaults',async t=>{
  assert.ok(WORKSPACE_SECTIONS.includes('feeFollowUps'));assert.ok(WORKSPACE_SECTIONS.includes('attendanceDrafts'))
  let docs=[{section:'students',data:data.students,checksum:'old'}]
  t.mock.method(WorkspaceSection,'find',()=>({select:()=>({lean:async()=>docs})}))
  t.mock.method(WorkspaceSection,'bulkWrite',async operations=>{for(const op of operations){const {section}=op.updateOne.filter;docs=docs.filter(d=>d.section!==section);docs.push({section,...op.updateOne.update.$set})}})
  const old=await readWorkspaceData('one');assert.deepEqual(old.feeFollowUps,[])
  await writeWorkspaceData('one',data)
  const stored=await readWorkspaceData('one');assert.deepEqual(stored.feeFollowUps,[entry]);assert.deepEqual(stored.attendanceDrafts,[draft])
})
