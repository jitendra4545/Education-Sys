const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const {buildSync}=require('esbuild')
let work
const school={id:'one',activeAcademicYear:'2026-27',academicStartMonth:4}
const teacher={id:'t1',name:'Teacher One',status:'Active',assignedClasses:['8-A'],subjects:['Math']}
const student={id:'s1',name:'Anaya Rao',admissionNo:'S001',className:'8',section:'A',status:'Active',admissionDate:'2026-04-01',annualFee:1200,feePlan:'Yearly',feeStartMonth:4,parentPhone:'9000000000'}
const admin={role:'School Admin',schoolId:'one',name:'Admin'},session={role:'Teacher',schoolId:'one',teacherId:'t1'}
function fixture(){return {students:[student,{...student,id:'s2',name:'Arjun',admissionNo:'S002'}],teachers:[teacher],attendance:[],attendanceDrafts:[],feeFollowUps:[],payments:[],timetable:[]}}
test.before(async()=>{const result=buildSync({entryPoints:[path.join(__dirname,'../src/lib/daily-work.ts')],bundle:true,platform:'node',format:'esm',write:false});work=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))})
test('direct search resolves exact IDs and respects role and institution boundaries',()=>{
 const data=fixture();data.payments=[{id:'p1',receiptNo:'R001',studentId:'s1'}]
 const db={schools:[school],data:{one:data,two:{...fixture(),students:[{...student,id:'foreign',name:'Private Student'}]}}}
 assert.equal(work.searchRecords(db,admin,'Anaya')[0].id,'s1')
 assert.equal(work.searchRecords(db,admin,'R001')[0].kind,'receipt')
 assert.equal(work.searchRecords(db,session,'R001').length,0)
 assert.equal(work.searchRecords(db,admin,'Private Student').length,0)
 assert.equal(work.searchRecords(db,admin,' ').length,0)
})
test('attendance distinguishes missing, partial draft, and submitted without assuming absence',()=>{
 const data=fixture();let row=work.attendanceCompletion(data,school,admin,'2026-09-21')[0]
 assert.equal(row.status,'Not started');assert.equal(row.marked,0)
 const draft={id:'d1',academicYear:'2026-27',date:'2026-09-21',className:'8',section:'A',teacherId:'t1',records:{s1:'Present'},updatedAt:1}
 data.attendanceDrafts=[draft];row=work.attendanceCompletion(data,school,admin,'2026-09-21')[0];assert.equal(row.status,'Draft');assert.equal(row.marked,1)
 data.attendance=[{...draft,records:{s1:'Present',s2:'Absent'}}];row=work.attendanceCompletion(data,school,admin,'2026-09-21')[0];assert.equal(row.status,'Submitted');assert.equal(row.actionable,false)
})
test('holidays, unscheduled days, unknown calendar and future admissions do not create missing tasks',()=>{
 const data=fixture()
 assert.equal(work.attendanceCompletion(data,school,admin,'2026-09-20')[0].actionable,false)
 assert.equal(work.attendanceCompletion(data,school,admin,'2026-09-21',[{type:'Holiday',startDate:'2026-09-21',endDate:'2026-09-21'}])[0].status,'Holiday')
 assert.equal(work.attendanceCompletion(data,school,admin,'2026-09-21',[],false)[0].status,'Check calendar')
 data.timetable=[{academicYear:'2026-27',className:'8',section:'A',day:'Tuesday'}]
 assert.equal(work.attendanceCompletion(data,school,admin,'2026-09-21')[0].status,'Not scheduled')
 assert.equal(work.attendanceCompletion(data,school,admin,'2026-03-01').length,0)
})
test('teacher tasks only contain assigned groups and selected academic year',()=>{
 const data=fixture();data.students.push({...student,id:'s3',className:'9'})
 data.attendance=[{academicYear:'2025-26',date:'2026-09-21',className:'8',section:'A',records:{s1:'Present',s2:'Present'}}]
 const rows=work.attendanceCompletion(data,school,session,'2026-09-21');assert.equal(rows.length,1);assert.equal(rows[0].status,'Not started')
})
test('follow-ups honor promises, partial payments, closure, and settlement while keeping history',()=>{
 const data=fixture();data.students=[student]
 let row=work.feeFollowUpRows(data,school,'2026-09-21')[0];assert.equal(row.due,true);assert.equal(row.balance,1200)
 data.feeFollowUps=[{id:'f1',studentId:'s1',installmentKey:'2026-27-YEAR',academicYear:'2026-27',outcome:'Promised payment',nextFollowUp:'2026-09-25',promisedDate:'2026-09-25',createdAt:1}]
 row=work.feeFollowUpRows(data,school,'2026-09-21')[0];assert.equal(row.due,false)
 data.payments=[{studentId:'s1',installmentKey:'2026-27-YEAR',amount:200}]
 row=work.feeFollowUpRows(data,school,'2026-09-25')[0];assert.equal(row.balance,1000);assert.equal(row.due,true)
 data.payments.push({studentId:'s1',installmentKey:'2026-27-YEAR',amount:1000});row=work.feeFollowUpRows(data,school,'2026-09-25')[0];assert.equal(row.settled,true);assert.equal(row.due,false);assert.equal(row.history.length,1)
 data.payments=[];data.feeFollowUps[0].outcome='Closed';row=work.feeFollowUpRows(data,school,'2026-09-25')[0];assert.equal(row.due,false);assert.equal(row.balance,1200)
})
