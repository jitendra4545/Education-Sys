import { useEffect, useState } from 'react'
import { ArrowUpRight, CalendarCheck, CheckCircle2, Clock3, WalletCards, RefreshCw, Search } from 'lucide-react'
import { api } from '../lib/api'
import { attendanceCompletion, feeFollowUpRows, localDate, type AttendanceJump, type RecordTarget } from '../lib/daily-work'
import { money, type CalendarEvent, type EduFlowDB, type School, type SchoolData, type Section, type Session } from '../lib/eduflow-store'

export function useDayCalendar(date: string) {
  const [state,setState]=useState<{events:CalendarEvent[]; loading:boolean; error:boolean}>({events:[],loading:true,error:false})
  const [retry,setRetry]=useState(0)
  useEffect(()=>{let active=true;setState({events:[],loading:true,error:false});api.calendar(date,date).then(result=>{if(active)setState({events:result.events,loading:false,error:false})}).catch(()=>{if(active)setState({events:[],loading:false,error:true})});return()=>{active=false}},[date,retry])
  return {...state,retry:()=>setRetry(n=>n+1)}
}
function useToday() {
  const [today,setToday]=useState(localDate())
  useEffect(()=>{const timer=window.setInterval(()=>setToday(localDate()),60000);return()=>window.clearInterval(timer)},[])
  return today
}
type Props = {school:School;data:SchoolData;session:Session;go:(section:Section,jump?:AttendanceJump)=>void}
export function MyDay({school,data,session,go}:{school:School;data:SchoolData;session:Session;go:Props['go']}) {
  const today=useToday(), calendar=useDayCalendar(today)
  const rows=attendanceCompletion(data,school,session,today,calendar.events,!calendar.loading&&!calendar.error)
  const pending=rows.filter(row=>row.actionable)
  const completed=rows.filter(row=>row.status==='Submitted').length
  const followUps=session.role==='School Admin'?feeFollowUpRows(data,school,today).filter(row=>row.due):[]
  const weekday=new Date(`${today}T12:00:00`).toLocaleDateString('en-US',{weekday:'long'})
  const periods=(data.timetable||[]).filter(p=>p.academicYear===school.activeAcademicYear&&p.day===weekday&&(session.role!=='Teacher'||p.teacherId===session.teacherId)).sort((a,b)=>a.startTime.localeCompare(b.startTime))
  const holiday=calendar.events.some(e=>e.type==='Holiday')||weekday==='Sunday'
  return <section className="my-day" aria-label="My Day">
    <div className="my-day-heading"><div><span className="work-eyebrow">YOUR DAILY WORKSPACE</span><h2>My Day <span>{new Date(`${today}T12:00:00`).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</span></h2><p>A clear view of what needs your attention.</p></div><button className="button secondary" onClick={()=>go('Calendar')}>View calendar <ArrowUpRight size={16}/></button></div>
    <div className="day-summary"><div><CalendarCheck size={20}/><b>{completed}<small>groups submitted</small></b></div><div><Clock3 size={20}/><b>{calendar.loading?'—':pending.length}<small>attendance tasks</small></b></div><div>{session.role==='School Admin'?<WalletCards size={20}/>:<CheckCircle2 size={20}/>}<b>{session.role==='School Admin'?followUps.length:periods.length}<small>{session.role==='School Admin'?'fee follow-ups due':'scheduled periods'}</small></b></div></div>
    {calendar.loading && <p className="work-note" role="status">Checking today’s calendar…</p>}
    {calendar.error && <p className="work-note">Calendar could not be checked. Attendance reminders are paused. <button className="text-button" onClick={calendar.retry}>Retry</button></p>}
    {holiday && <p className="work-note">Today is a holiday. Attendance reminders are paused; registers remain available for special classes.</p>}
    <div className="day-columns"><div><h3>Needs attention</h3><div className="day-tasks">
      {pending.slice(0,4).map(row=><button key={row.group} onClick={()=>go('Attendance',{group:row.group,date:today})}><span className="task-icon"><CalendarCheck size={17}/></span><span><b>{row.status==='Draft'?'Finish attendance':'Take attendance'} · {row.group}</b><small>{row.marked} / {row.roster} marked · {row.responsible}</small></span><ArrowUpRight size={17}/></button>)}
      {session.role==='School Admin'&&followUps.length>0&&<button onClick={()=>go('Fee Follow-ups')}><span className="task-icon amber"><WalletCards size={17}/></span><span><b>{followUps.length} fee follow-up{followUps.length===1?'':'s'} due</b><small>{money(followUps.reduce((sum,row)=>sum+row.balance,0))} outstanding across these installments</small></span><ArrowUpRight size={17}/></button>}
      {!calendar.loading&&!calendar.error&&!pending.length&&!followUps.length&&<div className="work-empty"><CheckCircle2 size={23}/><b>You’re up to date</b><span>No attendance or fee follow-up tasks need action right now.</span></div>}
    </div><button className="text-button" onClick={()=>go('Attendance')}>View all attendance groups →</button></div>
    <div><h3>Today’s timetable {holiday&&<small>· holiday</small>}</h3><div className="day-schedule">{periods.slice(0,5).map(period=><div key={period.id}><time>{period.startTime}<small>{period.endTime}</small></time><span><b>{period.subject}</b><small>{period.className}–{period.section} · {period.teacherName}{period.room?` · ${period.room}`:''}</small></span></div>)}{!periods.length&&<p className="work-note">No periods scheduled for today.</p>}</div><button className="text-button" onClick={()=>go('Timetable')}>Open timetable →</button></div></div>
  </section>
}

export function PlatformDay({db,open}:{db:EduFlowDB;open:(target:RecordTarget)=>void}) {
  const today=useToday()
  const attention=db.schools.filter(s=>s.active&&(!s.onboardingPaid||!s.accessEndsAt||s.accessEndsAt<today))
  return <section className="my-day platform-day"><div className="my-day-heading"><div><span className="work-eyebrow">PLATFORM WORKSPACE</span><h2>My Day</h2><p>{attention.length} institution{attention.length===1?'':'s'} need onboarding or access review.</p></div><CheckCircle2 size={28}/></div><div className="day-tasks">{attention.slice(0,5).map(s=><button key={s.id} onClick={()=>open({kind:'institution',id:s.id,section:'Schools',label:s.name,detail:s.code})}><span><b>{s.name}</b><small>{!s.onboardingPaid?'Onboarding payment pending':'Subscription access needs review'} · {s.adminName}</small></span><ArrowUpRight size={18}/></button>)}{!attention.length&&<p className="work-note">All active institutions have onboarding and subscription access recorded.</p>}</div></section>
}

export function AttendanceOverview({school,data,session,date,open}:{school:School;data:SchoolData;session:Session;date:string;open:(group:string)=>void}) {
  const calendar=useDayCalendar(date)
  const [filter,setFilter]=useState('All')
  const rows=attendanceCompletion(data,school,session,date,calendar.events,!calendar.loading&&!calendar.error)
  const shown=rows.filter(r=>filter==='All'||(filter==='Needs attention'?r.actionable:r.status===filter))
  return <section className="panel completion-panel"><div className="panel-head"><div><h2>Attendance completion</h2><p className="work-note">{rows.filter(r=>r.status==='Submitted').length} of {rows.length} groups submitted · {date}</p></div><label className="work-filter">Show<select value={filter} onChange={e=>setFilter(e.target.value)}>{['All','Needs attention','Draft','Submitted'].map(v=><option key={v}>{v}</option>)}</select></label></div>
    {calendar.loading&&<p role="status">Checking calendar…</p>}{calendar.error&&<p className="work-note">Calendar unavailable. Missing groups are not marked overdue. <button className="text-button" onClick={calendar.retry}><RefreshCw size={12}/> Retry</button></p>}
    <div className="completion-grid">{shown.map(row=><button key={row.group} className="completion-card" onClick={()=>open(row.group)}><div><b>{row.group}</b><span className={`work-status ${row.status.toLowerCase().replaceAll(' ','-')}`}>{row.status}</span></div><span>{row.marked} / {row.roster} students marked</span><progress value={row.marked} max={Math.max(row.roster,1)} aria-label={`${row.group} attendance completion`}/><small>{row.submittedBy?`Submitted by ${row.submittedBy}`:`Responsible: ${row.responsible}`}{row.updatedAt?` · ${new Date(row.updatedAt).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}`:''}</small><span className="completion-open">Open register <ArrowUpRight size={14}/></span></button>)}</div>
    {!shown.length&&<p className="work-note">No groups match this view.</p>}<p className="work-note">Drafts never count as submitted attendance or absence. Holidays and unscheduled days do not create pending tasks.</p>
  </section>
}
