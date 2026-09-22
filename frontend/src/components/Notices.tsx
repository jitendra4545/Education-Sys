import { Bell, CheckCircle2, Megaphone, Send, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { EduFlowDB, Notice, School, SchoolData, Session } from '../lib/eduflow-store'
import { uid } from '../lib/eduflow-store'

type Props = { school: School; data: SchoolData; session: Session; commit: (mutate: (next: EduFlowDB) => void, audit?: { action: string; entity: string; entityId?: string }) => Promise<boolean>; notify: (message: string) => void }

export function Notices({ school, data, session, commit, notify }: Props) {
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [audience, setAudience] = useState<Notice['audience']>('Teachers')
  const [priority, setPriority] = useState<Notice['priority']>('Normal')
  const [teacherIds, setTeacherIds] = useState<string[]>([])
  const [publishAt, setPublishAt] = useState(new Date().toISOString().slice(0, 16))
  const [expiresAt, setExpiresAt] = useState('')
  const [requiresAck, setRequiresAck] = useState(true)
  const teacherId = session.teacherId || ''
  const now = Date.now()
  const notices = useMemo(() => [...(data.notices || [])].filter((notice) => session.role === 'School Admin' || ((notice.audience !== 'Selected teachers' || notice.teacherIds.includes(teacherId)) && new Date(notice.publishAt).getTime() <= now && (!notice.expiresAt || new Date(notice.expiresAt).getTime() >= now))).sort((a, b) => b.createdAt - a.createdAt), [data.notices, session.role, teacherId, now])

  const publish = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!title.trim() || !message.trim()) return notify('Enter a notice title and message')
    if (audience === 'Selected teachers' && !teacherIds.length) return notify('Select at least one teacher')
    const notice: Notice = { id: uid('notice'), title: title.trim(), message: message.trim(), audience, teacherIds: audience === 'Selected teachers' ? teacherIds : [], priority, publishAt: new Date(publishAt).toISOString(), expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined, requiresAcknowledgement: requiresAck, createdBy: session.name, createdAt: Date.now(), acknowledgements: [] }
    const saved = await commit((next) => { (next.data[school.id].notices ||= []).unshift(notice) }, { action: `Published notice ${notice.title}`, entity: 'Notice', entityId: notice.id })
    if (saved) { setCreating(false); setTitle(''); setMessage(''); setTeacherIds([]); notify('Notice published') }
  }

  const acknowledge = async (notice: Notice) => {
    if (!teacherId) return
    const saved = await commit((next) => { const item = (next.data[school.id].notices || []).find((candidate) => candidate.id === notice.id); if (item && !item.acknowledgements.some((ack) => ack.teacherId === teacherId)) item.acknowledgements.push({ teacherId, userName: session.name, at: Date.now() }) }, { action: `Acknowledged notice ${notice.title}`, entity: 'Notice', entityId: notice.id })
    if (saved) notify('Notice acknowledged')
  }

  return <div className="module"><div className="module-hero"><div className="module-icon"><Megaphone size={24} /></div><div><p className="eyebrow">Connected staff communication</p><h2>Notices & acknowledgements</h2><p>Publish official updates and see exactly who has acknowledged them.</p></div>{session.role === 'School Admin' && <button className="button primary" onClick={() => setCreating((value) => !value)}><Send size={15} />{creating ? 'Close composer' : 'Create notice'}</button>}</div>
    {creating && <form className="panel notice-composer" onSubmit={publish}><div className="panel-head"><h2>New notice</h2></div><div className="form-grid"><label>Title<input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Staff meeting update" /></label><label>Priority<select value={priority} onChange={(event) => setPriority(event.target.value as Notice['priority'])}><option>Normal</option><option>Important</option><option>Urgent</option></select></label><label>Audience<select value={audience} onChange={(event) => setAudience(event.target.value as Notice['audience'])}><option>Teachers</option><option>All staff</option><option>Selected teachers</option></select></label><label>Publish at<input type="datetime-local" value={publishAt} onChange={(event) => setPublishAt(event.target.value)} /></label><label>Expires at (optional)<input type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label><label className="checkbox-line"><input type="checkbox" checked={requiresAck} onChange={(event) => setRequiresAck(event.target.checked)} /> Require acknowledgement</label></div>{audience === 'Selected teachers' && <div className="notice-teacher-picker">{data.teachers.filter((teacher) => teacher.status === 'Active').map((teacher) => <label key={teacher.id}><input type="checkbox" checked={teacherIds.includes(teacher.id)} onChange={(event) => setTeacherIds((all) => event.target.checked ? [...all, teacher.id] : all.filter((id) => id !== teacher.id))} />{teacher.name}</label>)}</div>}<label>Message<textarea required rows={4} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write the complete notice…" /></label><div className="modal-actions"><button className="button primary" type="submit"><Send size={15} />Publish notice</button></div></form>}
    <div className="notice-board">{notices.map((notice) => { const acknowledged = notice.acknowledgements.some((ack) => ack.teacherId === teacherId); const recipients = notice.audience === 'Selected teachers' ? notice.teacherIds.length : data.teachers.filter((teacher) => teacher.status === 'Active').length; return <article className={`panel notice-card priority-${notice.priority.toLowerCase()}`} key={notice.id}><div className="notice-card-head"><div><span className="status">{notice.priority}</span><h3>{notice.title}</h3><small>{new Date(notice.publishAt).toLocaleString('en-IN')} · {notice.audience} · {notice.createdBy}</small></div><Bell size={20} /></div><p>{notice.message}</p>{session.role === 'School Admin' ? <div className="notice-meta"><span><CheckCircle2 size={15} />{notice.acknowledgements.length} of {recipients} acknowledged</span><button className="icon-small danger-action" title="Delete notice" onClick={async () => { if (!window.confirm(`Delete ${notice.title}?`)) return; const saved = await commit((next) => { next.data[school.id].notices = (next.data[school.id].notices || []).filter((item) => item.id !== notice.id) }, { action: `Deleted notice ${notice.title}`, entity: 'Notice', entityId: notice.id }); if (saved) notify('Notice deleted') }}><Trash2 size={14} /></button></div> : notice.requiresAcknowledgement ? <button className={`button ${acknowledged ? 'secondary' : 'primary'}`} disabled={acknowledged} onClick={() => acknowledge(notice)}>{acknowledged ? <><CheckCircle2 size={15} />Acknowledged</> : 'Acknowledge notice'}</button> : <small>No acknowledgement required</small>}</article>})}</div>{!notices.length && <section className="panel empty"><Bell size={30} /><h3>No notices yet</h3><p>{session.role === 'School Admin' ? 'Create the first official notice for your staff.' : 'Published notices will appear here.'}</p></section>}
  </div>
}
