
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDispatch, useSelector } from 'react-redux'
import {
  Activity, BarChart3, Bell, BookOpen, CalendarCheck, CalendarDays, ChevronDown, ClipboardList,
  Download, Edit3, Eye, FileText, GraduationCap, LayoutDashboard, LogOut, Menu,
  Plus, Printer, RefreshCw, Search, Settings, Share2, ShieldCheck, Sparkles,
  Trash2, Upload, Users, WalletCards, Wifi, X,
} from 'lucide-react'
import {
  type AttendanceStatus, type CalendarEvent, type EduFlowDB, type Exam, type FeeInstallment, type MarkRecord,
  type Payment, type Role, type School, type SchoolData, type Section, type Session,
  type Student, type Teacher, type SubscriptionPayment, classKey, defaultSubscriptionEnd, emptySchoolData, feeInstallments, installmentPaid,
  installmentStatus, money, schoolAccessStatus, uid,
} from './lib/eduflow-store'
import { api, type ApiFailure } from './lib/api'
import { brandedHeaderHtml, brandedSignatureHtml, downloadBrandedPdf, escapeHtml, printStandaloneDocument, shareBrandedPdf } from './lib/document-utils'
import { cacheOfflineDb, clearOfflineDb } from './lib/offline-db'
import {
  type BulkImportPreview, type GeneratedTeacherCredential, type ImportMode,
  downloadBulkImportWorkbookTemplate, downloadStudentCsvTemplate, downloadTeacherCsvTemplate,
  downloadTeacherCredentialCsv, makeGeneratedTeacherPassword, parseBulkImportFile,
} from './lib/bulk-import'
import type { AppDispatch, RootState } from './store'
import { bootstrapApp, loginUser, persistDb, replaceDb, setSession as setReduxSession } from './store/eduflowSlice'

const navigation: Array<{ label: Section; icon: typeof Users; roles?: Role[] }> = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Schools', icon: GraduationCap, roles: ['Administrator'] },
  { label: 'Students', icon: Users, roles: ['School Admin', 'Teacher'] },
  { label: 'Teachers', icon: Users, roles: ['School Admin'] },
  { label: 'Attendance', icon: CalendarCheck, roles: ['School Admin', 'Teacher'] },
  { label: 'Calendar', icon: CalendarDays },
  { label: 'Fees', icon: WalletCards, roles: ['School Admin'] },
  { label: 'Analytics', icon: Activity, roles: ['School Admin'] },
  { label: 'Academics', icon: BookOpen, roles: ['School Admin', 'Teacher'] },
  { label: 'Reports', icon: BarChart3, roles: ['School Admin', 'Teacher'] },
  { label: 'History', icon: Activity, roles: ['School Admin', 'Teacher'] },
  { label: 'Audit', icon: ShieldCheck, roles: ['School Admin'] },
]


const subscriptionPlanPresets = {
  Starter: { studentLimit: 200, Monthly: 1999, Quarterly: 5499, 'Half-Yearly': 9999, Yearly: 17999 },
  Growth: { studentLimit: 500, Monthly: 3999, Quarterly: 10999, 'Half-Yearly': 19999, Yearly: 35999 },
  Pro: { studentLimit: 1000, Monthly: 6999, Quarterly: 18999, 'Half-Yearly': 34999, Yearly: 64999 },
} as const

function planPresetLimit(plan: School['subscriptionPlan']) {
  return plan === 'Custom' ? 1 : subscriptionPlanPresets[plan].studentLimit
}

function planPresetFee(plan: School['subscriptionPlan'], cycle: School['subscriptionCycle']) {
  if (plan === 'Custom' || cycle === 'Custom') return 0
  return subscriptionPlanPresets[plan][cycle]
}

type RootModal = 'install' | 'search' | 'notifications' | 'settings' | 'sync' | 'privacy' | null

type BeforeInstallPrompt = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const PUBLIC_BRAND = 'EduPro'
const DEFAULT_SUPPORT_PHONE = import.meta.env.VITE_SUPPORT_PHONE || '+91 90000 00000'

export default function App() {
  const dispatch = useDispatch<AppDispatch>()
  const { db, session, booted: ready, busy, apiConnected } = useSelector((state: RootState) => state.eduflow)
  const [active, setActive] = useState<Section>('Overview')
  const [toast, setToast] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [online, setOnline] = useState(true)
  const [modal, setModal] = useState<RootModal>(null)
  const [installEvent, setInstallEvent] = useState<BeforeInstallPrompt | null>(null)
  const [accessBlock, setAccessBlock] = useState<ApiFailure | null>(null)
  const [loginDialog, setLoginDialog] = useState<{ title: string; message: string } | null>(null)

  useEffect(() => {
    dispatch(bootstrapApp())
    setOnline(navigator.onLine)
    const sync = () => setOnline(navigator.onLine)
    const beforeInstall = (event: Event) => {
      event.preventDefault()
      setInstallEvent(event as BeforeInstallPrompt)
    }
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    window.addEventListener('beforeinstallprompt', beforeInstall)
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
      window.removeEventListener('beforeinstallprompt', beforeInstall)
    }
  }, [dispatch])

  const notify = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2400)
  }

  useEffect(() => {
    if (!session || session.role === 'Administrator') { setAccessBlock(null); return }
    const currentSchool = session.schoolId ? db.schools.find((item) => item.id === session.schoolId) : undefined
    if (session.schoolAccessRestricted) {
      setAccessBlock({
        code: session.schoolAccessCode || 'SUBSCRIPTION_REQUIRED',
        message: session.schoolAccessMessage || 'School service requires renewal. Please contact the EduPro Team.',
        schoolName: currentSchool?.name,
        accessStartsAt: currentSchool?.accessStartsAt,
        accessEndsAt: currentSchool?.accessEndsAt || session.schoolAccessEndsAt,
        subscriptionFee: currentSchool?.subscriptionFee,
        subscriptionCycle: currentSchool?.subscriptionCycle,
        supportPhone: session.schoolSupportPhone || DEFAULT_SUPPORT_PHONE,
      })
      return
    }
    if (!session.schoolAccessEndsAt) return
    const check = () => {
      const end = new Date(`${session.schoolAccessEndsAt}T23:59:59`)
      if (!Number.isNaN(end.getTime()) && end.getTime() < Date.now()) {
        const block = {
          code: 'SUBSCRIPTION_EXPIRED',
          message: `Your subscription expired on ${session.schoolAccessEndsAt}. Please contact the EduPro Team to renew service.`,
          schoolName: currentSchool?.name,
          accessEndsAt: session.schoolAccessEndsAt,
          subscriptionFee: currentSchool?.subscriptionFee,
          subscriptionCycle: currentSchool?.subscriptionCycle,
          supportPhone: DEFAULT_SUPPORT_PHONE,
        }
        setAccessBlock(block)
        dispatch(setReduxSession({ ...session, schoolAccessRestricted: true, schoolAccessCode: block.code, schoolAccessMessage: block.message, schoolSupportPhone: block.supportPhone }))
      }
    }
    check()
    const timer = window.setInterval(check, 60000)
    return () => window.clearInterval(timer)
  }, [session, db.schools, dispatch])

  useEffect(() => {
    if (!ready || !online || !session?.schoolId) return
    const current = db.data[session.schoolId]
    if (!current?.syncQueue.some((item) => item.status === 'Waiting' || item.status === 'Failed')) return
    const syncing = structuredClone(db)
    syncing.data[session.schoolId].syncQueue.forEach((item) => {
      if (item.status === 'Waiting' || item.status === 'Failed') item.status = 'Syncing'
    })
    dispatch(replaceDb(syncing))
    dispatch(persistDb(syncing)).unwrap().then(({ db: saved }) => {
      const next = structuredClone(saved)
      const data = next.data[session.schoolId!]
      data.syncQueue.forEach((item) => { if (item.status === 'Syncing') item.status = 'Synced' })
      data.attendance.forEach((record) => { record.synced = true })
      dispatch(replaceDb(next))
      dispatch(persistDb(next))
      clearOfflineDb().catch(() => undefined)
      notify('Offline changes synced')
    }).catch(() => {
      const failed = structuredClone(syncing)
      failed.data[session.schoolId!].syncQueue.forEach((item) => { if (item.status === 'Syncing') item.status = 'Failed' })
      dispatch(replaceDb(failed))
      notify('Sync failed — changes remain stored locally')
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, ready, session?.schoolId])

  const setSession = (next: Session | null) => {
    dispatch(setReduxSession(next))
    setActive('Overview')
  }

  const commit = (mutate: (next: EduFlowDB) => void, audit?: { action: string; entity: string; entityId?: string }) => {
    const next = structuredClone(db)
    mutate(next)
    if (audit && session?.schoolId && next.data[session.schoolId]) {
      next.data[session.schoolId].audit.unshift({
        id: uid('audit'), user: session.name, role: session.role, action: audit.action,
        entity: audit.entity, entityId: audit.entityId, time: Date.now(),
      })
    }
    dispatch(replaceDb(next))
    if (online) dispatch(persistDb(next))
    else cacheOfflineDb(next).catch(() => undefined)
  }

  const login = async (email: string, password: string) => {
    setAccessBlock(null)
    setLoginDialog(null)
    const result = await dispatch(loginUser({ email, password }))
    if (loginUser.rejected.match(result)) {
      const failure = result.payload as ApiFailure | undefined
      setLoginDialog({
        title: failure?.message?.toLowerCase().includes('password') ? 'Unable to sign in' : 'Login error',
        message: failure?.message || 'Invalid email or password',
      })
      return
    }
    const payload = result.payload
    if (payload.accessRestriction || payload.session.schoolAccessRestricted) {
      const restriction = payload.accessRestriction || {
        code: payload.session.schoolAccessCode,
        message: payload.session.schoolAccessMessage || 'School service requires renewal.',
        supportPhone: payload.session.schoolSupportPhone || DEFAULT_SUPPORT_PHONE,
      }
      setAccessBlock(restriction)
    }
    setActive('Overview')
    notify('Signed in')
  }

  const retrySchoolAccess = async () => {
    if (!session) return
    try {
      const { db: refreshed } = await api.loadState()
      dispatch(replaceDb(refreshed))
      dispatch(setReduxSession({ ...session, schoolAccessRestricted: false, schoolAccessCode: undefined, schoolAccessMessage: undefined, schoolSupportPhone: undefined }))
      setAccessBlock(null)
      notify('School access restored')
    } catch (error) {
      const failure = error && typeof error === 'object' && 'details' in error ? (error as { details?: ApiFailure }).details : undefined
      if (failure?.code) setAccessBlock(failure)
      else setLoginDialog({ title: 'Unable to verify access', message: error instanceof Error ? error.message : 'Please try again shortly.' })
    }
  }

  const resetPassword = async (email: string, password: string) => {
    try {
      await api.resetPassword(email, password)
      notify('Password reset successfully')
      return true
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Password recovery is currently unavailable')
      return false
    }
  }


  if (!ready) return <div className="boot-screen"><div className="brand-mark"><GraduationCap size={22} /></div><b>Loading EduFlow…</b></div>
  if (!session) return <LoginScreen onLogin={login} onReset={resetPassword} notify={notify} busy={busy} loginDialog={loginDialog} clearLoginDialog={() => setLoginDialog(null)} />

  const school = session.schoolId ? db.schools.find((item) => item.id === session.schoolId) : undefined
  const data = session.schoolId ? db.data[session.schoolId] : undefined
  const visible = navigation.filter((item) => !item.roles || item.roles.includes(session.role))
  const safeActive = visible.some((item) => item.label === active) ? active : 'Overview'
  const unread = data?.notifications.filter((item) => !item.read).length ?? 0
  const pendingSync = data?.syncQueue.filter((item) => item.status !== 'Synced').length ?? 0
  const workspace = session.role === 'Administrator' ? 'EduFlow Platform' : school?.name ?? 'School workspace'

  const renderModule = () => {
    if (safeActive === 'Overview') return <Dashboard db={db} session={session} school={school} data={data} setActive={setActive} notify={notify} />
    if (safeActive === 'Schools') return <SchoolsModule db={db} commit={commit} notify={notify} />
    if (safeActive === 'Calendar') return <CalendarModule db={db} school={school} session={session} notify={notify} />
    if (!school || !data) return <EmptyState title="No school selected" text="Open a school workspace to continue." />
    if (safeActive === 'Students') return <StudentsModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Teachers') return <TeachersModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Attendance') return <AttendanceModule school={school} data={data} session={session} online={online} commit={commit} notify={notify} />
    if (safeActive === 'Fees') return <FeesModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Analytics') return <AnalyticsModule school={school} data={data} session={session} />
    if (safeActive === 'Academics') return <AcademicsModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Reports') return <ReportsModule school={school} data={data} session={session} notify={notify} />
    if (safeActive === 'History') return <HistoryModule school={school} data={data} session={session} />
    return <AuditModule db={db} data={data} session={session} />
  }

  return <main className="app-shell">
    <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
      <div className="brand"><div className="brand-mark"><GraduationCap size={20} /></div><div><strong>EduFlow</strong><span>School operations</span></div><button className="mobile-close" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
      <div className="workspace"><small>WORKSPACE</small><button onClick={() => notify(workspace)}><i />{workspace}<ChevronDown size={15} /></button></div>
      <nav>{visible.map(({ label, icon: Icon }) => <button className={safeActive === label ? 'nav-item active' : 'nav-item'} key={label} onClick={() => { setActive(label); setMenuOpen(false) }}><Icon size={18} />{label}{label === 'Reports' && <em>Live</em>}</button>)}</nav>
      <div className="sidebar-bottom">
        <button className="nav-item" onClick={() => setModal('settings')}><Settings size={18} />Settings</button>
        <button className="nav-item" onClick={() => setModal('privacy')}><ShieldCheck size={18} />Privacy</button>
        <button className="sync sync-click" onClick={() => setModal('sync')}><Wifi size={15} /><div><b>{online ? (pendingSync ? `${pendingSync} change${pendingSync === 1 ? '' : 's'} syncing` : 'All changes synced') : 'Offline queue active'}</b><span>{online ? `${apiConnected ? 'Backend connected' : 'Offline cache'} · Offline ready` : 'Will sync on reconnect'}</span></div></button>
        <div className="profile"><div className="avatar avatar-indigo">{initials(session.name)}</div><div><b>{session.name}</b><span>{session.role}</span></div><button className="profile-logout" title="Logout" onClick={() => setSession(null)}><LogOut size={16} /></button></div>
      </div>
    </aside>
    {menuOpen && <button className="scrim" onClick={() => setMenuOpen(false)} />}
    <section className="content">
      <header>
        <button className="mobile-menu" onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
        <div className="crumb">{workspace} <span>/</span> <b>{safeActive}</b></div>
        <div className="actions">
          <button className="icon-button" title="Search" onClick={() => setModal('search')}><Search size={18} /></button>
          <button className="icon-button notification-button" title="Notifications" onClick={() => setModal('notifications')}><Bell size={18} />{unread > 0 && <i>{unread}</i>}</button>
          <div className="role"><span>Signed in as</span><select value={session.role} disabled><option>{session.role}</option></select></div>
          <div className="avatar avatar-indigo">{initials(session.name)}</div>
        </div>
      </header>
      <div className="page">
        <div className="heading">
          <div><p className="eyebrow">{safeActive === 'Overview' ? new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : workspace}</p><h1>{safeActive === 'Overview' ? `Good morning, ${session.name.split(' ')[0]}` : safeActive}</h1><p className="sub">{safeActive === 'Overview' ? roleSubtitle(session.role) : `Manage ${safeActive.toLowerCase()} with connected records.`}</p></div>
          <div className="heading-buttons"><button className="button secondary" onClick={() => setModal('install')}><Plus size={16} />Install app</button></div>
        </div>
        {renderModule()}
      </div>
    </section>
    {toast && <div className="toast"><span className="toast-check">✓</span>{toast}</div>}
    {modal === 'install' && <InstallModal close={() => setModal(null)} installEvent={installEvent} />}
    {modal === 'search' && <SearchModal db={db} session={session} setActive={setActive} close={() => setModal(null)} />}
    {modal === 'notifications' && <NotificationsModal data={data} session={session} commit={commit} setActive={setActive} close={() => setModal(null)} />}
    {modal === 'settings' && <SettingsModal school={school} session={session} commit={commit} close={() => setModal(null)} notify={notify} />}
    {modal === 'sync' && <SyncModal data={data} session={session} commit={commit} close={() => setModal(null)} />}
    {modal === 'privacy' && <PrivacyPolicyModal close={() => setModal(null)} />}
    {accessBlock && session.role !== 'Administrator' && <SchoolAccessBlockedModal block={accessBlock} logout={() => setSession(null)} retry={retrySchoolAccess} />}
    {loginDialog && <LoginMessageModal title={loginDialog.title} message={loginDialog.message} close={() => setLoginDialog(null)} />}
  </main>
}

function LoginScreen({ onLogin, onReset, notify, busy, loginDialog, clearLoginDialog }: { onLogin: (email: string, password: string) => Promise<void>; onReset: (email: string, password: string) => Promise<boolean>; notify: (message: string) => void; busy: boolean; loginDialog: { title: string; message: string } | null; clearLoginDialog: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)

  const login = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !password) return notify('Enter email and password')
    await onLogin(email.trim().toLowerCase(), password)
  }

  return <main className="login-screen login-landing login-simple">
    <section className="login-simple-copy">
      <div className="brand login-public-brand"><div className="brand-mark"><GraduationCap size={21} /></div><div><strong>{PUBLIC_BRAND}</strong><span>Modern School Operations Platform</span></div></div>
      <span className="login-kicker"><Sparkles size={14} /> One workspace for everyday school operations</span>
      <h1>School management, kept simple.</h1>
      <p>Students, teachers, attendance, fees, academics, calendars and reports—secured with role-based access and built for desktop, tablet and mobile.</p>
      <div className="login-simple-points">
        <span><Users size={16} /><b>Students & staff</b></span>
        <span><CalendarCheck size={16} /><b>Attendance & calendar</b></span>
        <span><WalletCards size={16} /><b>Fees & receipts</b></span>
        <span><BookOpen size={16} /><b>Academics & reports</b></span>
      </div>
      <p className="login-simple-foot"><ShieldCheck size={15} /> School workspaces stay separated and protected by role permissions.</p>
    </section>

    <section className="login-panel-wrap login-simple-panel">
      <section className="login-card">
        <div className="login-mini-brand"><div className="brand-mark"><GraduationCap size={18} /></div><div><b>{PUBLIC_BRAND}</b><span>Secure workspace access</span></div></div>
        <p className="eyebrow">WELCOME BACK</p><h2>Sign in to your workspace.</h2><p className="sub">Use the account created for your Administrator, School Admin or Teacher role.</p>
        <form className="login-form" onSubmit={login}><label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="username" inputMode="email" placeholder="you@school.com" required /></label><label>Password<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" placeholder="Enter your password" required /></label><button className="button primary wide" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form>
        <button className="text-button" type="button" onClick={() => setResetOpen(true)}>Forgot password?</button>
        <p className="login-support-note">Need help accessing your school? Contact the <b>EduPro Team</b> at <a href={`tel:${DEFAULT_SUPPORT_PHONE.replace(/\s/g, '')}`}>{DEFAULT_SUPPORT_PHONE}</a>.</p>
        <p className="login-legal">By signing in, you acknowledge {PUBLIC_BRAND}&apos;s <button type="button" onClick={() => setPrivacyOpen(true)}>Privacy Policy & Service Terms</button>.</p>
      </section>
    </section>
    {resetOpen && <ResetPasswordModal close={() => setResetOpen(false)} reset={async (resetEmail, nextPassword) => { const ok = await onReset(resetEmail, nextPassword); if (ok) setResetOpen(false) }} />}
    {privacyOpen && <PrivacyPolicyModal close={() => setPrivacyOpen(false)} />}
    {loginDialog && <LoginMessageModal title={loginDialog.title} message={loginDialog.message} close={clearLoginDialog} />}
  </main>
}
function Dashboard({ db, session, school, data, setActive, notify }: { db: EduFlowDB; session: Session; school?: School; data?: SchoolData; setActive: (section: Section) => void; notify: (message: string) => void }) {
  if (session.role === 'Administrator') {
    const studentCount = db.schools.reduce((sum, item) => sum + Number(item.studentCount || 0), 0)
    const teacherCount = db.schools.reduce((sum, item) => sum + Number(item.teacherCount || 0), 0)
    const activeCount = db.schools.filter((item) => schoolAccessStatus(item).allowed).length
    const paymentRequired = db.schools.filter((item) => item.active && !schoolAccessStatus(item).allowed).length
    const platformPayments = db.schools.flatMap((item) => item.subscriptionPayments.map((payment) => ({ ...payment, schoolName: item.name })))
    const totalRevenue = platformPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    const onboardingRevenue = platformPayments.filter((payment) => payment.type === 'Onboarding').reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    const renewalRevenue = platformPayments.filter((payment) => payment.type === 'Subscription').reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    const currentYear = new Date().getFullYear()
    const yearRevenue = platformPayments.filter((payment) => new Date(`${payment.paidAt}T12:00:00`).getFullYear() === currentYear).reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    const monthlyRevenue = rollingMonthBuckets(12).map((bucket) => ({ label: bucket.label, value: platformPayments.filter((payment) => payment.paidAt.slice(0, 7) === bucket.key).reduce((sum, payment) => sum + Number(payment.amount || 0), 0) }))
    const accessSegments = [
      { label: 'Active', value: activeCount, tone: 'indigo' },
      { label: 'Onboarding pending', value: db.schools.filter((item) => item.active && !item.onboardingPaid).length, tone: 'amber' },
      { label: 'Expired / renewal due', value: db.schools.filter((item) => item.active && item.onboardingPaid && schoolAccessStatus(item).status === 'Expired').length, tone: 'rose' },
      { label: 'Suspended / scheduled', value: db.schools.filter((item) => ['Suspended', 'Scheduled'].includes(schoolAccessStatus(item).status)).length, tone: 'green' },
    ]
    return <>
      <div className="metrics"><Metric label="Registered schools" value={String(db.schools.length).padStart(2, '0')} delta={`${activeCount} active`} icon={GraduationCap} tone="indigo" /><Metric label="Payments received" value={money(totalRevenue)} delta={`${money(yearRevenue)} in ${currentYear}`} icon={WalletCards} tone="green" /><Metric label="Renewal revenue" value={money(renewalRevenue)} delta={`${money(onboardingRevenue)} onboarding`} icon={BarChart3} tone="amber" /><Metric label="Payment / renewal due" value={String(paymentRequired).padStart(2, '0')} delta="Onboarding or subscription access" icon={ShieldCheck} tone="rose" /></div>
      <div className="analytics-grid admin-analytics"><section className="panel"><Head title="Platform revenue · last 12 months" /><SimpleBarChart data={monthlyRevenue} valueFormatter={money} emptyText="Record onboarding or renewal payments to see platform revenue here." /></section><section className="panel"><Head title="Revenue mix" /><DonutChart segments={[{ label: 'Onboarding', value: onboardingRevenue, tone: 'indigo' }, { label: 'Renewals', value: renewalRevenue, tone: 'green' }]} centerLabel={money(totalRevenue)} centerSub="received" /></section></div>
      <div className="grid-two"><section className="panel"><Head title="School network" action="Manage schools" click={() => setActive('Schools')} />{db.schools.map((item) => <div className="performer" key={item.id}><div className="avatar avatar-indigo">{initials(item.name)}</div><div><b>{item.name}</b><small>{item.city} · {item.adminEmail}</small></div><strong>{money(item.subscriptionPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))}<small>{item.studentCount || 0} students · received</small></strong></div>)}{!db.schools.length && <p className="empty-inline">No schools registered yet.</p>}</section><section className="panel"><Head title="School access status" /><DonutChart segments={accessSegments} centerLabel={String(db.schools.length)} centerSub="schools" /></section></div>
      <div className="grid-two lower"><section className="panel quick"><Head title="Administrator actions" /><div className="quick-grid"><Quick icon={GraduationCap} label="Register school" tone="indigo" click={() => setActive('Schools')} /><Quick icon={Search} label="Find school" tone="green" click={() => setActive('Schools')} /><Quick icon={ShieldCheck} label="School access" tone="amber" click={() => setActive('Schools')} /><Quick icon={FileText} label="Onboarding" tone="rose" click={() => setActive('Schools')} /></div><p className="tip"><Sparkles size={16} /><span><b>Live billing analytics</b> — totals are calculated directly from every onboarding and renewal payment recorded in Schools → Billing.</span></p></section><section className="panel"><Head title="Platform footprint" /><div className="summary-list"><SummaryLine label="Students across schools" value={String(studentCount)} /><SummaryLine label="Teachers across schools" value={String(teacherCount)} /><SummaryLine label="Onboarding received" value={money(onboardingRevenue)} /><SummaryLine label="Renewals received" value={money(renewalRevenue)} /></div></section></div>
    </>
  }

  if (!school || !data) return <EmptyState title="School data unavailable" text="Sign in again to select a school workspace." />
  const activeStudents = data.students.filter((student) => student.status === 'Active')
  const today = new Date().toISOString().slice(0, 10)
  const todayAttendance = data.attendance.filter((record) => record.date === today)
  const records = todayAttendance.flatMap((record) => Object.values(record.records))
  const present = records.filter((item) => item === 'Present').length
  const absent = records.filter((item) => item === 'Absent').length
  const attendancePct = records.length ? Math.round((present / records.length) * 1000) / 10 : 0
  const collected = data.payments.reduce((sum, payment) => sum + payment.amount, 0)
  const due = activeStudents.flatMap((student) => feeInstallments(student, school).map((installment) => ({ student, installment, detail: installmentStatus(data, student, installment) }))).filter((row) => row.detail.status === 'Pending' || row.detail.status === 'Overdue' || row.detail.status === 'Partial')
  const teacher = session.role === 'Teacher' ? data.teachers.find((item) => item.id === session.teacherId) : undefined
  const assigned = teacher?.assignedClasses.length ?? new Set(activeStudents.map(classKey)).size
  const metrics = session.role === 'Teacher'
    ? [
        { label: 'Assigned classes', value: String(assigned).padStart(2, '0'), delta: teacher?.subjects.join(', ') || 'Academic workspace', icon: BookOpen, tone: 'indigo' },
        { label: 'Attendance today', value: `${attendancePct}%`, delta: `${present} present · ${absent} absent`, icon: CalendarCheck, tone: 'green' },
        { label: 'Students visible', value: String(activeStudents.length), delta: 'Cached for offline use', icon: Users, tone: 'amber' },
        { label: 'Pending actions', value: String(data.notifications.filter((item) => !item.read).length).padStart(2, '0'), delta: 'Needs your attention', icon: ClipboardList, tone: 'rose' },
      ]
    : [
        { label: 'Total students', value: String(activeStudents.length).padStart(3, '0'), delta: `${data.teachers.filter((item) => item.status === 'Active').length} active teachers`, icon: Users, tone: 'indigo' },
        { label: 'Attendance today', value: `${attendancePct}%`, delta: `${present} present · ${absent} absent`, icon: CalendarCheck, tone: 'green' },
        { label: 'Fees collected', value: money(collected), delta: `${due.length} installments need attention`, icon: WalletCards, tone: 'amber' },
        { label: 'Offline queue', value: String(data.syncQueue.filter((item) => item.status !== 'Synced').length).padStart(2, '0'), delta: 'Auto-syncs on reconnect', icon: ClipboardList, tone: 'rose' },
      ]
  return <><div className="metrics">{metrics.map((metric) => <Metric key={metric.label} {...metric} />)}</div><div className="grid-two"><section className="panel"><Head title="Attendance overview" action="Open attendance" click={() => setActive('Attendance')} /><div className="chart-top"><div><strong>{attendancePct}%</strong><span>Today&apos;s attendance</span></div><small>● Present　<span>●</span> Absent</small></div><div className="summary-bars"><SummaryBar label="Present" value={present} total={Math.max(records.length, activeStudents.length)} tone="green" /><SummaryBar label="Absent" value={absent} total={Math.max(records.length, activeStudents.length)} tone="rose" /><SummaryBar label="Late / Leave" value={records.filter((item) => item === 'Late' || item === 'Leave').length} total={Math.max(records.length, activeStudents.length)} tone="amber" /></div></section><section className="panel quick"><Head title="Quick actions" /><div className="quick-grid"><Quick icon={Users} label="Students" tone="indigo" click={() => setActive('Students')} /><Quick icon={CalendarCheck} label="Mark attendance" tone="green" click={() => setActive('Attendance')} /><Quick icon={FileText} label="Reports" tone="amber" click={() => setActive('Reports')} />{session.role === 'School Admin' && <Quick icon={Upload} label="Bulk import" tone="green" click={() => setActive('Students')} />}{session.role === 'School Admin' && <Quick icon={Activity} label="Analytics" tone="indigo" click={() => setActive('Analytics')} />}{session.role === 'School Admin' ? <Quick icon={WalletCards} label="Record fee" tone="rose" click={() => setActive('Fees')} /> : <Quick icon={BookOpen} label="Enter marks" tone="rose" click={() => setActive('Academics')} />}</div><p className="tip"><Sparkles size={16} /><span><b>Smart suggestion</b> — {session.role === 'School Admin' ? `${due.length} fee installments need follow-up.` : `${data.exams.filter((exam) => exam.status === 'Published').length} exams are available for marks entry.`}</span></p></section></div><div className="grid-two lower"><section className="panel"><Head title={session.role === 'School Admin' ? 'Recent payments' : 'Recent students'} action="View all" click={() => setActive(session.role === 'School Admin' ? 'Fees' : 'Students')} />{session.role === 'School Admin' ? data.payments.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 4).map((payment) => <Person key={payment.id} name={studentName(data, payment.studentId)} sub={`${payment.installmentLabel} · ${money(payment.amount)}`} />) : activeStudents.slice(0, 4).map((student) => <Person key={student.id} name={student.name} sub={`${classKey(student)} · ${student.admissionNo}`} />)}</section><section className="panel"><Head title="Recent activity" action={session.role === 'School Admin' ? 'View audit' : 'View history'} click={() => setActive(session.role === 'School Admin' ? 'Audit' : 'History')} />{data.audit.slice(0, 4).map((item) => <div className="activity" key={item.id}><div className="activity-dot" /><div><b>{item.action}</b><span>{item.user} · {timeAgo(item.time)}</span></div></div>)}{!data.audit.length && <p className="empty-inline">No activity recorded yet.</p>}</section></div></>
}

function SchoolsModule({ db, commit, notify }: { db: EduFlowDB; commit: (mutate: (next: EduFlowDB) => void, audit?: { action: string; entity: string; entityId?: string }) => void; notify: (message: string) => void }) {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<School | 'new' | null>(null)
  const [onboarding, setOnboarding] = useState<School | null>(null)
  const [billingId, setBillingId] = useState<string | null>(null)
  const filtered = db.schools.filter((school) => `${school.name} ${school.code} ${school.city} ${school.adminEmail}`.toLowerCase().includes(query.toLowerCase()))
  const saveSchool = (school: School) => {
    if (!navigator.onLine) return notify('School and Administrator credential changes require an online connection')
    const duplicateCode = db.schools.some((item) => item.id !== school.id && item.code.toLowerCase() === school.code.toLowerCase())
    const duplicateAdmin = db.schools.some((item) => item.id !== school.id && item.adminEmail.toLowerCase() === school.adminEmail.toLowerCase())
    if (duplicateCode) return notify('School code already exists')
    if (duplicateAdmin) return notify('School Admin email is already assigned')
    const exists = db.schools.some((item) => item.id === school.id)
    commit((next) => {
      const index = next.schools.findIndex((item) => item.id === school.id)
      if (index >= 0) next.schools[index] = school
      else { next.schools.push(school); next.data[school.id] = emptySchoolData() }
    })
    setEditing(null)
    if (!exists && school.adminPassword) setOnboarding(school)
    notify(exists ? 'School updated' : 'School registered — onboarding payment is pending')
  }
  const activeAccess = db.schools.filter((school) => schoolAccessStatus(school).allowed).length
  const paymentRequired = db.schools.filter((school) => !schoolAccessStatus(school).allowed && school.active).length
  return <div className="module"><ModuleHero icon={GraduationCap} eyebrow="Administrator workspace" title="Schools" text="Register schools, record onboarding and subscription payments manually, and control exactly when each school can use EduFlow." /><div className="module-stats"><Stat value={String(db.schools.length)} label="Registered schools" /><Stat value={String(activeAccess)} label="Access active" /><Stat value={String(paymentRequired)} label="Payment / renewal required" /></div><section className="panel"><div className="panel-head"><h2>School register</h2><div className="table-tools"><input placeholder="Search schools" value={query} onChange={(event) => setQuery(event.target.value)} /><button className="button primary" onClick={() => setEditing('new')}><Plus size={15} />Register school</button></div></div><div className="table-scroll"><table><thead><tr><th>School</th><th>School Admin</th><th>Service</th><th>Access window</th><th>Subscription</th><th>Actions</th></tr></thead><tbody>{filtered.map((school) => { const access = schoolAccessStatus(school); return <tr key={school.id}><td><Person name={school.name} sub={`${school.code} · ${school.city}`} /></td><td>{school.adminEmail}<small className="table-sub">{school.studentCount || 0} students · {school.teacherCount || 0} teachers</small></td><td><Status value={access.status} /><small className="table-sub">{school.onboardingPaid ? 'Onboarding paid' : `Onboarding due · ${money(school.onboardingFee || 0)}`}</small></td><td>{school.accessStartsAt ? formatDate(school.accessStartsAt) : '—'}<small className="table-sub">to {school.accessEndsAt ? formatDate(school.accessEndsAt) : 'Not configured'}</small></td><td>{school.subscriptionPlan} · {school.subscriptionCycle}<small className="table-sub">{money(school.subscriptionFee || 0)} · cap {school.studentLimit || 200} students · {school.subscriptionPayments.length} payment(s)</small></td><td><div className="row-actions"><button className="icon-small" title="Edit school" onClick={() => setEditing(school)}><Edit3 size={14} /></button><button className="icon-small" title="Billing & access" onClick={() => setBillingId(school.id)}><WalletCards size={14} /></button><button className="icon-small" title={school.active ? 'Suspend school' : 'Restore school'} onClick={() => { commit((next) => { const target = next.schools.find((item) => item.id === school.id); if (target) target.active = !target.active }); notify(school.active ? 'School suspended' : 'School restored') }}><ShieldCheck size={14} /></button></div></td></tr> })}</tbody></table></div>{!filtered.length && <EmptyState title="No schools found" text="Register your first school or try a different search." />}</section>{editing && <SchoolForm existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} save={saveSchool} db={db} notify={notify} />}{onboarding && <OnboardingModal school={onboarding} close={() => setOnboarding(null)} notify={notify} />}{billingId && <SubscriptionModal school={db.schools.find((item) => item.id === billingId)!} commit={commit} close={() => setBillingId(null)} notify={notify} />}</div>
}

function StudentsModule({ school, data, session, commit, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [query, setQuery] = useState('')
  const [classFilter, setClassFilter] = useState('All')
  const [studentModal, setStudentModal] = useState<string | 'new' | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const [promoteId, setPromoteId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const classes = [...new Set(data.students.map(classKey))].sort()
  const filtered = data.students.filter((student) => `${student.name} ${student.admissionNo} ${student.roll} ${student.parentPhone}`.toLowerCase().includes(query.toLowerCase()) && (classFilter === 'All' || classKey(student) === classFilter))
  const canManage = session.role === 'School Admin'
  const studentLimit = Math.max(1, Number(school.studentLimit || 200))
  const activeStudentCount = data.students.filter((item) => item.status !== 'Archived').length
  const saveStudent = (student: Student) => {
    const isNew = !data.students.some((item) => item.id === student.id)
    if (isNew && student.status !== 'Archived' && activeStudentCount >= studentLimit) return notify(`Student limit reached (${studentLimit}). Contact the EduPro Administrator to upgrade this school plan.`)
    const duplicate = data.students.some((item) => item.admissionNo.toLowerCase() === student.admissionNo.toLowerCase() && item.id !== student.id)
    if (duplicate) return notify('Admission number already exists')
    const wasExisting = data.students.some((item) => item.id === student.id)
    commit((next) => {
      const list = next.data[school.id].students
      const index = list.findIndex((item) => item.id === student.id)
      if (index >= 0) list[index] = student
      else list.push(student)
    }, { action: `${wasExisting ? 'Edited' : 'Admitted'} student ${student.name}`, entity: 'Student', entityId: student.id })
    if (!wasExisting) downloadAdmissionReceipt(school, student)
    setStudentModal(null); notify(wasExisting ? 'Student saved' : 'Student admitted — receipt downloaded')
  }
  const removeStudent = (student: Student) => {
    if (!window.confirm(`Archive ${student.name}?`)) return
    commit((next) => { const target = next.data[school.id].students.find((item) => item.id === student.id); if (target) target.status = 'Archived' }, { action: `Archived student ${student.name}`, entity: 'Student', entityId: student.id })
    notify('Student archived')
  }
  return <div className="module"><ModuleHero icon={Users} eyebrow={`${session.role} workspace`} title="Students" text="Manage admissions, documents, fee plans, promotion, and complete student history." /><div className="module-stats"><Stat value={`${activeStudentCount} / ${studentLimit}`} label="Plan student usage" /><Stat value={String(classes.length)} label="Classes / sections" /><Stat value={String(data.students.filter((item) => item.documents.length > 0).length)} label="Profiles with documents" /></div><section className="panel"><div className="panel-head"><h2>Student register</h2><div className="table-tools"><input placeholder="Search students" value={query} onChange={(event) => setQuery(event.target.value)} /><select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option>All</option>{classes.map((item) => <option key={item}>{item}</option>)}</select>{canManage && <><button className="button secondary" onClick={() => setImportOpen(true)}><Upload size={15} />Import Excel / CSV</button><button className="button primary" onClick={() => activeStudentCount >= studentLimit ? notify(`Student limit reached (${studentLimit}). Contact the EduPro Administrator to upgrade the plan.`) : setStudentModal('new')}><Plus size={15} />Add student</button></>}</div></div><div className="table-scroll"><table><thead><tr><th>Student</th><th>Class</th>{canManage ? <th>Fee plan</th> : <th>Guardian</th>}<th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map((student) => { const nextDue = nextInstallment(data, school, student); return <tr key={student.id}><td><Person name={student.name} sub={`${student.admissionNo} · ${student.parentName}`} /></td><td>{classKey(student)}<small className="table-sub">Roll {student.roll}</small></td><td>{canManage ? <>{student.feePlan}<small className="table-sub">{nextDue ? `${nextDue.installment.label} · ${nextDue.status.status}` : 'No balance due'}</small></> : <>{student.parentName}<small className="table-sub">{student.parentPhone}</small></>}</td><td><Status value={student.status} /></td><td><div className="row-actions"><button className="icon-small" title="View profile" onClick={() => setProfileId(student.id)}><Eye size={14} /></button>{canManage && <><button className="icon-small" title="Edit" onClick={() => setStudentModal(student.id)}><Edit3 size={14} /></button><button className="icon-small" title="Promote" onClick={() => setPromoteId(student.id)}><GraduationCap size={14} /></button><button className="icon-small" title="Admission receipt" onClick={() => downloadAdmissionReceipt(school, student)}><FileText size={14} /></button><button className="icon-small danger-action" title="Archive" onClick={() => removeStudent(student)}><Trash2 size={14} /></button></>}</div></td></tr> })}</tbody></table></div>{!filtered.length && <EmptyState title="No students found" text="Change the filters or add a new student." />}</section>{studentModal && <StudentForm school={school} existing={studentModal === 'new' ? undefined : data.students.find((item) => item.id === studentModal)} close={() => setStudentModal(null)} save={saveStudent} />}{profileId && <StudentProfileModal school={school} data={data} student={data.students.find((item) => item.id === profileId)!} canManage={canManage} commit={commit} close={() => setProfileId(null)} notify={notify} />}{promoteId && <PromotionModal school={school} student={data.students.find((item) => item.id === promoteId)!} close={() => setPromoteId(null)} promote={(values) => { const student = data.students.find((item) => item.id === promoteId)!; commit((next) => { const target = next.data[school.id].students.find((item) => item.id === promoteId)!; target.academicHistory.push({ academicYear: school.activeAcademicYear, className: target.className, section: target.section, status: 'Promoted', date: values.date }); target.className = values.className; target.section = values.section }, { action: `Promoted ${student.name} to ${values.className}-${values.section}`, entity: 'Student', entityId: student.id }); setPromoteId(null); notify('Student promoted') }} />}{importOpen && <BulkImportModal school={school} data={data} session={session} commit={commit} close={() => setImportOpen(false)} notify={notify} />}</div>
}

function TeachersModule({ school, data, session, commit, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [query, setQuery] = useState('')
  const [editId, setEditId] = useState<string | 'new' | null>(null)
  const [salaryId, setSalaryId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const filtered = data.teachers.filter((teacher) => `${teacher.name} ${teacher.employeeId} ${teacher.email} ${teacher.subjects.join(' ')}`.toLowerCase().includes(query.toLowerCase()))
  const saveTeacher = (teacher: Teacher) => {
    const isNew = !data.teachers.some((item) => item.id === teacher.id)
    if (!navigator.onLine && (isNew || Boolean(teacher.password))) return notify('Teacher credential changes require an online connection')
    const duplicate = data.teachers.some((item) => item.id !== teacher.id && (item.email.toLowerCase() === teacher.email.toLowerCase() || item.employeeId.toLowerCase() === teacher.employeeId.toLowerCase()))
    if (duplicate) return notify('Teacher email or employee ID already exists')
    commit((next) => { const list = next.data[school.id].teachers; const index = list.findIndex((item) => item.id === teacher.id); if (index >= 0) list[index] = teacher; else list.push(teacher) }, { action: `${data.teachers.some((item) => item.id === teacher.id) ? 'Edited' : 'Created'} teacher ${teacher.name}`, entity: 'Teacher', entityId: teacher.id })
    setEditId(null); notify('Teacher saved — login credentials are active')
  }
  return <div className="module"><ModuleHero icon={Users} eyebrow={`${session.role} workspace`} title="Teachers" text="Manage teacher accounts, assignments, credentials, and salary records." /><div className="module-stats"><Stat value={String(data.teachers.filter((item) => item.status === 'Active').length)} label="Active teachers" /><Stat value={String(new Set(data.teachers.flatMap((item) => item.subjects)).size)} label="Subjects covered" /><Stat value={money(data.teachers.reduce((sum, item) => sum + item.salary, 0))} label="Monthly payroll" /></div><section className="panel"><div className="panel-head"><h2>Teacher register</h2><div className="table-tools"><input placeholder="Search teachers" value={query} onChange={(event) => setQuery(event.target.value)} /><button className="button secondary" onClick={() => setImportOpen(true)}><Upload size={15} />Import Excel / CSV</button><button className="button primary" onClick={() => setEditId('new')}><Plus size={15} />Add teacher</button></div></div><div className="table-scroll"><table><thead><tr><th>Teacher</th><th>Assignment</th><th>Salary</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map((teacher) => <tr key={teacher.id}><td><Person name={teacher.name} sub={`${teacher.employeeId} · ${teacher.email}`} /></td><td>{teacher.subjects.join(', ')}<small className="table-sub">{teacher.assignedClasses.join(', ') || 'No class assigned'}</small></td><td>{money(teacher.salary)}</td><td><Status value={teacher.status} /></td><td><div className="row-actions"><button className="icon-small" title="Edit teacher" onClick={() => setEditId(teacher.id)}><Edit3 size={14} /></button><button className="icon-small" title="Salary history" onClick={() => setSalaryId(teacher.id)}><WalletCards size={14} /></button><button className="icon-small" title={teacher.status === 'Active' ? 'Deactivate' : 'Activate'} onClick={() => { commit((next) => { const target = next.data[school.id].teachers.find((item) => item.id === teacher.id)!; target.status = target.status === 'Active' ? 'Inactive' : 'Active' }, { action: `${teacher.status === 'Active' ? 'Deactivated' : 'Activated'} teacher ${teacher.name}`, entity: 'Teacher', entityId: teacher.id }); notify('Teacher status updated') }}><ShieldCheck size={14} /></button></div></td></tr>)}</tbody></table></div></section>{editId && <TeacherForm existing={editId === 'new' ? undefined : data.teachers.find((item) => item.id === editId)} data={data} close={() => setEditId(null)} save={saveTeacher} notify={notify} />}{salaryId && <SalaryModal teacher={data.teachers.find((item) => item.id === salaryId)!} data={data} session={session} close={() => setSalaryId(null)} pay={(payment) => { commit((next) => { next.data[school.id].salaries.push(payment) }, { action: `Recorded salary payment for ${data.teachers.find((item) => item.id === salaryId)!.name}`, entity: 'Salary', entityId: payment.id }); notify('Salary payment recorded') }} />}{importOpen && <BulkImportModal school={school} data={data} session={session} commit={commit} close={() => setImportOpen(false)} notify={notify} />}</div>
}

function AttendanceModule({ school, data, session, online, commit, notify }: { school: School; data: SchoolData; session: Session; online: boolean; commit: Commit; notify: Notify }) {
  const classes = [...new Set(data.students.filter((item) => item.status === 'Active').map(classKey))].sort()
  const [tab, setTab] = useState<'Register' | 'History'>('Register')
  const [selectedClass, setSelectedClass] = useState(classes[0] ?? '')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [teacherId, setTeacherId] = useState(session.teacherId ?? data.teachers[0]?.id ?? '')
  const [records, setRecords] = useState<Record<string, AttendanceStatus>>({})
  const [historyQuery, setHistoryQuery] = useState('')
  useEffect(() => { if (!classes.includes(selectedClass)) setSelectedClass(classes[0] ?? '') }, [classes, selectedClass])
  useEffect(() => {
    const [className, section] = splitClassKey(selectedClass)
    const existing = data.attendance.find((item) => item.date === date && item.className === className && item.section === section)
    setRecords(existing ? { ...existing.records } : {})
    if (session.role === 'Teacher' && session.teacherId) setTeacherId(session.teacherId)
  }, [data.attendance, date, selectedClass, session.role, session.teacherId])
  const roster = data.students.filter((student) => classKey(student) === selectedClass && student.status === 'Active')
  const saveAttendance = () => {
    if (!selectedClass || !roster.length) return notify('Select a class with students')
    if (roster.some((student) => !records[student.id])) return notify('Mark attendance for every student')
    const teacher = data.teachers.find((item) => item.id === teacherId)
    if (!teacher) return notify('Select the teacher marking attendance')
    const [className, section] = splitClassKey(selectedClass)
    const existing = data.attendance.find((item) => item.date === date && item.className === className && item.section === section)
    const id = existing?.id ?? uid('att')
    commit((next) => {
      const schoolData = next.data[school.id]
      const current = schoolData.attendance.find((item) => item.id === id)
      const payload = { id, academicYear: school.activeAcademicYear, date, className, section, records: { ...records }, teacherId: teacher.id, teacherName: teacher.name, role: session.role, createdAt: current?.createdAt ?? Date.now(), updatedAt: Date.now(), synced: online }
      if (current) Object.assign(current, payload)
      else schoolData.attendance.push(payload)
      if (!online && !schoolData.syncQueue.some((item) => item.detail.includes(`${date} ${selectedClass}`) && item.status !== 'Synced')) schoolData.syncQueue.push({ id: uid('sync'), type: 'Attendance', detail: `${date} ${selectedClass}`, status: 'Waiting', createdAt: Date.now() })
      schoolData.notifications.unshift({ id: uid('notice'), title: online ? 'Attendance saved' : 'Attendance saved offline', detail: `${selectedClass} · ${teacher.name}`, section: 'Attendance', read: false, createdAt: Date.now() })
    }, { action: `Saved attendance for ${selectedClass} by ${teacher.name}`, entity: 'Attendance', entityId: id })
    notify(online ? 'Attendance saved' : 'Attendance saved offline — waiting to sync')
  }
  const filteredHistory = data.attendance.filter((record) => `${record.date} ${record.className}-${record.section} ${record.teacherName}`.toLowerCase().includes(historyQuery.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date))
  return <div className="module"><ModuleHero icon={CalendarCheck} eyebrow={`${session.role} workspace`} title="Attendance" text="Take class attendance, retain who submitted it, and review history without paper registers." /><Tabs value={tab} values={['Register', 'History']} setValue={(value) => setTab(value as 'Register' | 'History')} />{tab === 'Register' ? <><section className="panel"><div className="attendance-toolbar"><label>Academic year<select value={school.activeAcademicYear} disabled><option>{school.activeAcademicYear}</option></select></label><label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>Class / section<select value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)}>{classes.map((item) => <option key={item}>{item}</option>)}</select></label><label>Marked by<select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} disabled={session.role === 'Teacher'}>{data.teachers.filter((item) => item.status === 'Active').map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></label></div><div className="attendance-bulk"><span><b>{roster.length}</b> students in {selectedClass || 'selected class'}</span><div><button className="button secondary" onClick={() => setRecords(Object.fromEntries(roster.map((student) => [student.id, 'Present'])))} type="button">Mark all present</button><button className="button secondary" onClick={() => setRecords({})} type="button">Clear all</button></div></div><div className="attendance-register">{roster.map((student) => <div className="attendance-person" key={student.id}><Person name={student.name} sub={`${student.admissionNo} · Roll ${student.roll}`} /><div className="attendance-options">{(['Present', 'Absent', 'Late', 'Leave'] as AttendanceStatus[]).map((status) => <button type="button" key={status} className={`attendance-choice ${records[student.id] === status ? `selected ${status.toLowerCase()}` : ''}`} onClick={() => setRecords((current) => ({ ...current, [student.id]: status }))}>{status}</button>)}</div></div>)}{!roster.length && <EmptyState title="No students in this class" text="Add students or select another class/section." />}</div><div className="panel-footer-actions"><span className={online ? 'connection-note online-note' : 'connection-note offline-note'}><Wifi size={14} />{online ? 'Online · saves immediately' : 'Offline · saves locally and queues sync'}</span><button className="button primary" type="button" onClick={saveAttendance}>Save attendance</button></div></section></> : <section className="panel"><div className="panel-head"><h2>Attendance history</h2><div className="table-tools"><input placeholder="Search date, class or teacher" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} /></div></div><div className="table-scroll"><table><thead><tr><th>Date</th><th>Class</th><th>Summary</th><th>Attendance</th><th>Marked by</th><th>Sync</th><th>Action</th></tr></thead><tbody>{filteredHistory.map((record) => { const values = Object.values(record.records); const present = values.filter((item) => item === 'Present').length; const absent = values.filter((item) => item === 'Absent').length; const late = values.filter((item) => item === 'Late').length; const leave = values.filter((item) => item === 'Leave').length; const pct = values.length ? Math.round((present / values.length) * 100) : 0; return <tr key={record.id}><td>{formatDate(record.date)}</td><td>{record.className}-{record.section}</td><td>{present} P · {absent} A · {late} L · {leave} Leave</td><td>{pct}%</td><td>{record.teacherName}<small className="table-sub">{new Date(record.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small></td><td><Status value={record.synced ? 'Synced' : 'Waiting'} /></td><td><button className="small-action" onClick={() => { setSelectedClass(`${record.className}-${record.section}`); setDate(record.date); setTeacherId(record.teacherId ?? teacherId); setRecords({ ...record.records }); setTab('Register') }}>Open / edit</button></td></tr> })}</tbody></table></div>{!filteredHistory.length && <EmptyState title="No attendance history" text="Saved attendance sessions will appear here." />}</section>}</div>
}

function FeesModule({ school, data, session, commit, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [tab, setTab] = useState<'Ledger' | 'Payments'>('Ledger')
  const [query, setQuery] = useState('')
  const [payStudentId, setPayStudentId] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Payment | null>(null)
  const filteredStudents = data.students.filter((student) => `${student.name} ${student.admissionNo} ${classKey(student)}`.toLowerCase().includes(query.toLowerCase()))
  const recordPayment = (payment: Payment) => {
    commit((next) => {
      const schoolData = next.data[school.id]
      schoolData.payments.push(payment)
      const student = schoolData.students.find((item) => item.id === payment.studentId)!
      schoolData.notifications.unshift({ id: uid('notice'), title: 'Fee payment received', detail: `${student.name} · ${money(payment.amount)}`, section: 'Fees', read: false, createdAt: Date.now() })
    }, { action: `Recorded ${money(payment.amount)} fee payment for ${studentName(data, payment.studentId)}`, entity: 'Payment', entityId: payment.id })
    setPayStudentId(null); setReceipt(payment); notify('Payment recorded and receipt generated')
  }
  const filteredPayments = data.payments.filter((payment) => `${payment.receiptNo} ${studentName(data, payment.studentId)} ${payment.installmentLabel} ${payment.method}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.createdAt - a.createdAt)
  return <div className="module"><ModuleHero icon={WalletCards} eyebrow="School Admin workspace" title="Fees" text="Track monthly, half-yearly and yearly plans with installments, partial payments, and receipts." /><div className="module-stats"><Stat value={money(data.payments.reduce((sum, item) => sum + item.amount, 0))} label="Collected" /><Stat value={String(data.students.flatMap((student) => feeInstallments(student, school).filter((installment) => ['Pending', 'Overdue', 'Partial'].includes(installmentStatus(data, student, installment).status))).length)} label="Installments needing attention" /><Stat value={String(data.payments.length)} label="Receipts generated" /></div><Tabs value={tab} values={['Ledger', 'Payments']} setValue={(value) => setTab(value as 'Ledger' | 'Payments')} /><section className="panel"><div className="panel-head"><h2>{tab === 'Ledger' ? 'Fee ledger' : 'Payment history'}</h2><div className="table-tools"><input placeholder="Search fees" value={query} onChange={(event) => setQuery(event.target.value)} /><button className="button secondary" onClick={() => downloadCsv('fee-payments.csv', [['Receipt', 'Student', 'Period', 'Amount', 'Date', 'Method'], ...data.payments.map((payment) => [payment.receiptNo, studentName(data, payment.studentId), payment.installmentLabel, payment.amount, payment.date, payment.method])])}><Download size={15} />Export CSV</button></div></div>{tab === 'Ledger' ? <div className="table-scroll"><table><thead><tr><th>Student</th><th>Plan</th><th>Annual fee</th><th>Paid</th><th>Next installment</th><th>Action</th></tr></thead><tbody>{filteredStudents.map((student) => { const paid = data.payments.filter((item) => item.studentId === student.id).reduce((sum, item) => sum + item.amount, 0); const next = nextInstallment(data, school, student); return <tr key={student.id}><td><Person name={student.name} sub={`${student.admissionNo} · ${classKey(student)}`} /></td><td>{student.feePlan}</td><td>{money(student.annualFee)}</td><td>{money(paid)}</td><td>{next ? <><Status value={next.status.status} /><small className="table-sub">{next.installment.label} · {money(next.installment.amount - next.status.paid)}</small></> : <Status value="Paid" />}</td><td><button className="small-action" disabled={!next} onClick={() => setPayStudentId(student.id)}>Record payment</button></td></tr> })}</tbody></table></div> : <div className="table-scroll"><table><thead><tr><th>Receipt</th><th>Student</th><th>Period</th><th>Amount</th><th>Method</th><th>Action</th></tr></thead><tbody>{filteredPayments.map((payment) => <tr key={payment.id}><td>{payment.receiptNo}</td><td>{studentName(data, payment.studentId)}</td><td>{payment.installmentLabel}<small className="table-sub">{formatDate(payment.date)}</small></td><td>{money(payment.amount)}</td><td>{payment.method}</td><td><button className="icon-small" title="Open receipt" onClick={() => setReceipt(payment)}><FileText size={14} /></button></td></tr>)}</tbody></table></div>}</section>{payStudentId && <PaymentModal school={school} data={data} student={data.students.find((item) => item.id === payStudentId)!} session={session} close={() => setPayStudentId(null)} save={recordPayment} notify={notify} />}{receipt && <ReceiptModal school={school} data={data} payment={receipt} close={() => setReceipt(null)} notify={notify} />}</div>
}

function AcademicsModule({ school, data, session, commit, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [tab, setTab] = useState<'Exams' | 'Subjects' | 'Marks' | 'Report card'>('Exams')
  const [examOpen, setExamOpen] = useState(false)
  const [subjectOpen, setSubjectOpen] = useState(false)
  const [markOpen, setMarkOpen] = useState<{ studentId?: string; examId?: string } | null>(null)
  const [reportStudent, setReportStudent] = useState(data.students[0]?.id ?? '')
  const [reportExam, setReportExam] = useState(data.exams[0]?.id ?? '')
  const canConfigure = session.role === 'School Admin'
  const saveExam = (exam: Exam) => {
    if (data.exams.some((item) => item.name.toLowerCase() === exam.name.toLowerCase() && item.academicYear === exam.academicYear)) return notify('That exam already exists for this academic year')
    commit((next) => next.data[school.id].exams.push(exam), { action: `Created exam ${exam.name}`, entity: 'Exam', entityId: exam.id }); setExamOpen(false); notify('Exam created')
  }
  const saveMark = (mark: MarkRecord) => {
    commit((next) => { const list = next.data[school.id].marks; const index = list.findIndex((item) => item.studentId === mark.studentId && item.examId === mark.examId); if (index >= 0) list[index] = mark; else list.push(mark) }, { action: `Saved marks for ${studentName(data, mark.studentId)}`, entity: 'Marks', entityId: mark.id }); setMarkOpen(null); notify('Marks saved')
  }
  const reportMark = data.marks.find((item) => item.studentId === reportStudent && item.examId === reportExam)
  return <div className="module"><ModuleHero icon={BookOpen} eyebrow={`${session.role} workspace`} title="Academics" text="Configure exam cycles and subjects, enter marks, and generate report cards." /><div className="module-stats"><Stat value={String(data.exams.length)} label="Exam cycles" /><Stat value={String(Object.values(data.subjects).flat().length)} label="Subject assignments" /><Stat value={String(data.marks.length)} label="Student results" /></div><Tabs value={tab} values={['Exams', 'Subjects', 'Marks', 'Report card']} setValue={(value) => setTab(value as typeof tab)} />{tab === 'Exams' && <section className="panel"><div className="panel-head"><h2>Exam configuration</h2>{canConfigure && <button className="button primary" onClick={() => setExamOpen(true)}><Plus size={15} />Add exam</button>}</div><div className="table-scroll"><table><thead><tr><th>Exam</th><th>Frequency</th><th>Period</th><th>Academic year</th><th>Weight</th>{canConfigure && <th>Action</th>}</tr></thead><tbody>{data.exams.map((exam) => <tr key={exam.id}><td><b>{exam.name}</b></td><td>{exam.frequency}</td><td>{exam.period}</td><td>{exam.academicYear}</td><td>{exam.weightage}%</td>{canConfigure && <td><button className="icon-small danger-action" title="Delete exam" onClick={() => { if (!window.confirm(`Delete ${exam.name}? Marks for this exam will also be removed.`)) return; commit((next) => { next.data[school.id].exams = next.data[school.id].exams.filter((item) => item.id !== exam.id); next.data[school.id].marks = next.data[school.id].marks.filter((item) => item.examId !== exam.id) }, { action: `Deleted exam ${exam.name}`, entity: 'Exam', entityId: exam.id }); notify('Exam removed') }}><Trash2 size={14} /></button></td>}</tr>)}</tbody></table></div>{!data.exams.length && <EmptyState title="No exams configured" text="Create monthly, quarterly, half-yearly, annual or custom exams." />}</section>}{tab === 'Subjects' && <section className="panel"><div className="panel-head"><h2>Subjects by class</h2>{canConfigure && <button className="button primary" onClick={() => setSubjectOpen(true)}><Plus size={15} />Add subject</button>}</div><div className="subject-groups">{Object.entries(data.subjects).map(([key, subjects]) => <div className="subject-group" key={key}><b>{key}</b><div>{subjects.map((subject) => <span className="subject-pill" key={subject}>{subject}{canConfigure && <button title="Remove subject" onClick={() => { commit((next) => { next.data[school.id].subjects[key] = next.data[school.id].subjects[key].filter((item) => item !== subject) }, { action: `Removed ${subject} from ${key}`, entity: 'Subject' }); notify('Subject removed') }}>×</button>}</span>)}</div></div>)}</div>{!Object.keys(data.subjects).length && <EmptyState title="No subjects configured" text="Add subjects for each class and section." />}</section>}{tab === 'Marks' && <section className="panel"><div className="panel-head"><h2>Marks register</h2><button className="button primary" onClick={() => setMarkOpen({})}><Plus size={15} />Add / update marks</button></div><div className="table-scroll"><table><thead><tr><th>Student</th><th>Exam</th><th>Entered by</th><th>Score</th><th>Action</th></tr></thead><tbody>{data.marks.map((mark) => { const exam = data.exams.find((item) => item.id === mark.examId); const totals = markTotals(mark); return <tr key={mark.id}><td>{studentName(data, mark.studentId)}</td><td>{exam?.name ?? 'Exam'}</td><td>{mark.teacherName}</td><td>{totals.percentage.toFixed(1)}%<small className="table-sub">Grade {gradeFor(totals.percentage)}</small></td><td><button className="icon-small" onClick={() => setMarkOpen({ studentId: mark.studentId, examId: mark.examId })}><Edit3 size={14} /></button></td></tr> })}</tbody></table></div>{!data.marks.length && <EmptyState title="No marks entered" text="Select an exam and student to enter subject marks." />}</section>}{tab === 'Report card' && <section className="panel"><div className="report-selectors"><label>Student<select value={reportStudent} onChange={(event) => setReportStudent(event.target.value)}>{data.students.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label><label>Exam<select value={reportExam} onChange={(event) => setReportExam(event.target.value)}>{data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></label></div>{reportMark ? <ReportCard school={school} data={data} mark={reportMark} notify={notify} /> : <EmptyState title="No result available" text="Enter marks for this student and exam to generate the report card." />}</section>}{examOpen && <ExamForm school={school} close={() => setExamOpen(false)} save={saveExam} />}{subjectOpen && <SubjectForm data={data} close={() => setSubjectOpen(false)} save={(classSection, subject) => { if (data.subjects[classSection]?.includes(subject)) return notify('Subject already exists for this class'); commit((next) => { if (!next.data[school.id].subjects[classSection]) next.data[school.id].subjects[classSection] = []; next.data[school.id].subjects[classSection].push(subject) }, { action: `Added ${subject} to ${classSection}`, entity: 'Subject' }); setSubjectOpen(false); notify('Subject added') }} />}{markOpen && <MarksForm school={school} data={data} session={session} preset={markOpen} close={() => setMarkOpen(null)} save={saveMark} notify={notify} />}</div>
}


function AnalyticsModule({ school, data, session }: { school: School; data: SchoolData; session: Session }) {
  const years = analyticsYears(school, data)
  const [year, setYear] = useState(years[0] ?? school.activeAcademicYear)
  useEffect(() => { if (!years.includes(year)) setYear(years[0] ?? school.activeAcademicYear) }, [years.join('|'), year, school.activeAcademicYear])

  const attendance = data.attendance.filter((record) => record.academicYear === year)
  const attendanceValues = attendance.flatMap((record) => Object.values(record.records))
  const present = attendanceValues.filter((value) => value === 'Present').length
  const absent = attendanceValues.filter((value) => value === 'Absent').length
  const late = attendanceValues.filter((value) => value === 'Late').length
  const leave = attendanceValues.filter((value) => value === 'Leave').length
  const attendancePct = attendanceValues.length ? Math.round((present / attendanceValues.length) * 1000) / 10 : 0

  const marks = data.marks.filter((mark) => mark.academicYear === year)
  const markTotals = marks.flatMap((mark) => Object.values(mark.scores))
  const obtained = markTotals.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
  const maximum = markTotals.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
  const academicAverage = maximum ? Math.round((obtained / maximum) * 1000) / 10 : 0

  const yearPayments = data.payments.filter((payment) => academicYearForDate(payment.date, school.academicStartMonth) === year)
  const feeCollected = yearPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  const yearStudents = data.students.filter((student) => year === school.activeAcademicYear || student.academicHistory.some((record) => record.academicYear === year))

  const months = academicMonthBuckets(year, school.academicStartMonth)
  const monthlyAttendance = months.map((month) => {
    const values = attendance.filter((record) => record.date.slice(0, 7) === month.key).flatMap((record) => Object.values(record.records))
    const monthPresent = values.filter((value) => value === 'Present').length
    return { label: month.label, value: values.length ? Math.round((monthPresent / values.length) * 1000) / 10 : 0 }
  })
  const monthlyFees = months.map((month) => ({ label: month.label, value: yearPayments.filter((payment) => payment.date.slice(0, 7) === month.key).reduce((sum, payment) => sum + Number(payment.amount || 0), 0) }))
  const examPerformance = data.exams.filter((exam) => exam.academicYear === year).map((exam) => {
    const examMarks = marks.filter((mark) => mark.examId === exam.id).flatMap((mark) => Object.values(mark.scores))
    const examObtained = examMarks.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
    const examMaximum = examMarks.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
    return { label: exam.name, value: examMaximum ? Math.round((examObtained / examMaximum) * 1000) / 10 : 0 }
  })
  const yearComparison = years.slice().reverse().map((academicYear) => {
    const sessions = data.attendance.filter((record) => record.academicYear === academicYear).flatMap((record) => Object.values(record.records))
    const yearPresent = sessions.filter((value) => value === 'Present').length
    const yearAttendance = sessions.length ? Math.round((yearPresent / sessions.length) * 1000) / 10 : 0
    const yearMarks = data.marks.filter((mark) => mark.academicYear === academicYear).flatMap((mark) => Object.values(mark.scores))
    const yearObtained = yearMarks.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
    const yearMaximum = yearMarks.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
    return { label: academicYear, primary: yearAttendance, secondary: yearMaximum ? Math.round((yearObtained / yearMaximum) * 1000) / 10 : 0 }
  })

  return <div className="module"><ModuleHero icon={Activity} eyebrow={`${session.role} workspace`} title="Analytics" text="Review academic-year trends across attendance, fee collection and student performance." />
    <section className="panel analytics-filter"><div><span>Academic year</span><select value={year} onChange={(event) => setYear(event.target.value)}>{years.map((item) => <option key={item}>{item}</option>)}</select></div><small>Analytics are calculated from the live records already stored in EduFlow.</small></section>
    <div className="metrics"><Metric label="Students in year" value={String(yearStudents.length).padStart(3, '0')} delta={year} icon={Users} tone="indigo" /><Metric label="Attendance" value={`${attendancePct}%`} delta={`${present} present · ${absent} absent`} icon={CalendarCheck} tone="green" /><Metric label="Academic average" value={`${academicAverage}%`} delta={`${marks.length} result records`} icon={BookOpen} tone="amber" /><Metric label="Fees collected" value={money(feeCollected)} delta={`${yearPayments.length} payments`} icon={WalletCards} tone="rose" /></div>
    <div className="analytics-grid"><section className="panel"><Head title="Attendance composition" /><DonutChart segments={[{ label: 'Present', value: present, tone: 'green' }, { label: 'Absent', value: absent, tone: 'rose' }, { label: 'Late', value: late, tone: 'amber' }, { label: 'Leave', value: leave, tone: 'indigo' }]} centerLabel={`${attendancePct}%`} centerSub="attendance" /></section><section className="panel"><Head title="Monthly attendance" /><SimpleBarChart data={monthlyAttendance} valueFormatter={(value) => `${value}%`} maxValue={100} emptyText="Attendance sessions for this academic year will appear here." /></section></div>
    <div className="analytics-grid"><section className="panel"><Head title="Exam performance" /><SimpleBarChart data={examPerformance} valueFormatter={(value) => `${value}%`} maxValue={100} emptyText="Enter marks for exams to see academic performance." /></section><section className="panel"><Head title="Monthly fee collection" /><SimpleBarChart data={monthlyFees} valueFormatter={money} emptyText="Fee payments for this academic year will appear here." /></section></div>
    <section className="panel"><Head title="Year-wise performance" /><GroupedBarChart data={yearComparison} primaryLabel="Attendance" secondaryLabel="Academic average" /><p className="analytics-note">Attendance and academic bars use percentages, allowing direct year-over-year comparison. Financial totals remain separate because they use currency.</p></section>
  </div>
}

function analyticsYears(school: School, data: SchoolData) {
  const values = new Set<string>([school.activeAcademicYear])
  data.attendance.forEach((record) => values.add(record.academicYear))
  data.exams.forEach((exam) => values.add(exam.academicYear))
  data.marks.forEach((mark) => values.add(mark.academicYear))
  data.students.forEach((student) => student.academicHistory.forEach((record) => values.add(record.academicYear)))
  data.payments.forEach((payment) => values.add(academicYearForDate(payment.date, school.academicStartMonth)))
  return [...values].filter(Boolean).sort((a, b) => b.localeCompare(a))
}

function academicYearForDate(dateValue: string, startMonth = 4) {
  const date = new Date(`${dateValue}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const startYear = month >= startMonth ? year : year - 1
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

function academicMonthBuckets(academicYear: string, startMonth = 4) {
  const startYear = Number(academicYear.split('-')[0]) || new Date().getFullYear()
  return Array.from({ length: 12 }, (_, index) => {
    const raw = startMonth + index
    const month = ((raw - 1) % 12) + 1
    const year = startYear + Math.floor((raw - 1) / 12)
    const date = new Date(year, month - 1, 1)
    return { key: `${year}-${String(month).padStart(2, '0')}`, label: date.toLocaleString('en-IN', { month: 'short' }) }
  })
}

function rollingMonthBuckets(count: number) {
  const now = new Date()
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (count - 1 - index), 1)
    return { key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, label: date.toLocaleString('en-IN', { month: 'short', year: '2-digit' }) }
  })
}

function SimpleBarChart({ data, valueFormatter = (value) => String(value), maxValue, emptyText }: { data: Array<{ label: string; value: number }>; valueFormatter?: (value: number) => string; maxValue?: number; emptyText: string }) {
  const highest = maxValue ?? Math.max(0, ...data.map((item) => item.value))
  const hasData = data.some((item) => item.value > 0)
  if (!hasData) return <div className="analytics-empty"><BarChart3 size={24} /><span>{emptyText}</span></div>
  return <div className="simple-bar-chart">{data.map((item) => { const height = highest ? Math.max(item.value > 0 ? 6 : 0, Math.min(100, (item.value / highest) * 100)) : 0; return <div className="simple-bar-column" key={item.label} title={`${item.label}: ${valueFormatter(item.value)}`}><div className="simple-bar-value">{item.value ? valueFormatter(item.value) : '—'}</div><div className="simple-bar-well"><i style={{ height: `${height}%` }} /></div><span>{item.label}</span></div> })}</div>
}

function DonutChart({ segments, centerLabel, centerSub }: { segments: Array<{ label: string; value: number; tone: string }>; centerLabel: string; centerSub: string }) {
  const positive = segments.filter((segment) => segment.value > 0)
  const total = positive.reduce((sum, segment) => sum + segment.value, 0)
  const colors: Record<string, string> = { indigo: '#6577dc', green: '#59b98b', amber: '#e2aa55', rose: '#db7b72' }
  let cursor = 0
  const stops = positive.map((segment) => { const from = cursor; cursor += total ? segment.value / total * 100 : 0; return `${colors[segment.tone] || colors.indigo} ${from}% ${cursor}%` })
  const background = total ? `conic-gradient(${stops.join(',')})` : '#eef1f6'
  return <div className="donut-layout"><div className="donut-chart" style={{ background }}><div><strong>{centerLabel}</strong><span>{centerSub}</span></div></div><div className="donut-legend">{segments.map((segment) => <div key={segment.label}><i className={`legend-dot ${segment.tone}`} /><span>{segment.label}</span><b>{segment.value.toLocaleString('en-IN')}</b></div>)}</div></div>
}

function GroupedBarChart({ data, primaryLabel, secondaryLabel }: { data: Array<{ label: string; primary: number; secondary: number }>; primaryLabel: string; secondaryLabel: string }) {
  const hasData = data.some((item) => item.primary > 0 || item.secondary > 0)
  if (!hasData) return <div className="analytics-empty"><BarChart3 size={24} /><span>Historical attendance and marks will build this comparison automatically.</span></div>
  return <div><div className="grouped-legend"><span><i className="legend-dot indigo" />{primaryLabel}</span><span><i className="legend-dot green" />{secondaryLabel}</span></div><div className="grouped-chart">{data.map((item) => <div className="grouped-column" key={item.label}><div className="grouped-bars"><i className="primary" style={{ height: `${Math.min(100, item.primary)}%` }} title={`${primaryLabel}: ${item.primary}%`} /><i className="secondary" style={{ height: `${Math.min(100, item.secondary)}%` }} title={`${secondaryLabel}: ${item.secondary}%`} /></div><span>{item.label}</span></div>)}</div></div>
}

function ReportsModule({ school, data, session, notify }: { school: School; data: SchoolData; session: Session; notify: Notify }) {
  const reports = [
    session.role === 'School Admin' ? { name: 'Student list', detail: 'Admission, class, guardian and fee plan', action: () => downloadCsv('students.csv', [['Admission No', 'Name', 'Class', 'Roll', 'Parent', 'Phone', 'Fee Plan', 'Annual Fee'], ...data.students.map((student) => [student.admissionNo, student.name, classKey(student), student.roll, student.parentName, student.parentPhone, student.feePlan, student.annualFee])]) } : { name: 'Student list', detail: 'Admission, class and guardian details', action: () => downloadCsv('students.csv', [['Admission No', 'Name', 'Class', 'Roll', 'Parent', 'Phone'], ...data.students.map((student) => [student.admissionNo, student.name, classKey(student), student.roll, student.parentName, student.parentPhone])]) },
    { name: 'Attendance report', detail: 'Session summaries with teacher attribution', action: () => downloadCsv('attendance.csv', [['Date', 'Class', 'Present', 'Absent', 'Late', 'Leave', 'Marked By'], ...data.attendance.map((record) => { const values = Object.values(record.records); return [record.date, `${record.className}-${record.section}`, values.filter((item) => item === 'Present').length, values.filter((item) => item === 'Absent').length, values.filter((item) => item === 'Late').length, values.filter((item) => item === 'Leave').length, record.teacherName] })]) },
    { name: 'Result report', detail: 'Exam percentages and grades', action: () => downloadCsv('results.csv', [['Student', 'Exam', 'Percentage', 'Grade', 'Entered By'], ...data.marks.map((mark) => { const total = markTotals(mark); return [studentName(data, mark.studentId), data.exams.find((exam) => exam.id === mark.examId)?.name ?? '', total.percentage.toFixed(1), gradeFor(total.percentage), mark.teacherName] })]) },
  ]
  if (session.role === 'School Admin') reports.splice(2, 0, { name: 'Fee collection report', detail: 'Payments, receipts and methods', action: () => downloadCsv('fee-collection.csv', [['Receipt', 'Student', 'Period', 'Amount', 'Date', 'Method'], ...data.payments.map((payment) => [payment.receiptNo, studentName(data, payment.studentId), payment.installmentLabel, payment.amount, payment.date, payment.method])]) })
  return <div className="module"><ModuleHero icon={BarChart3} eyebrow={`${session.role} workspace`} title="Reports" text="Download CSV reports from the records stored in your school workspace." /><div className="report-grid">{reports.map((report) => <section className="panel report-card" key={report.name}><div className="metric-icon indigo"><FileText size={18} /></div><h3>{report.name}</h3><p>{report.detail}</p><button className="button secondary" onClick={() => { report.action(); notify(`${report.name} downloaded`) }}><Download size={15} />Download CSV</button></section>)}</div><section className="panel"><Head title="School summary" /><div className="summary-list"><SummaryLine label="School" value={school.name} /><SummaryLine label="Academic year" value={school.activeAcademicYear} /><SummaryLine label="Students" value={String(data.students.length)} /><SummaryLine label="Teachers" value={String(data.teachers.length)} /><SummaryLine label="Attendance sessions" value={String(data.attendance.length)} />{session.role === 'School Admin' && <SummaryLine label="Payments" value={String(data.payments.length)} />}</div></section></div>
}

function HistoryModule({ school, data, session }: { school: School; data: SchoolData; session: Session }) {
  const [query, setQuery] = useState('')
  const [studentId, setStudentId] = useState<string | null>(null)
  const filtered = data.students.filter((student) => `${student.name} ${student.admissionNo} ${classKey(student)}`.toLowerCase().includes(query.toLowerCase()))
  return <div className="module"><ModuleHero icon={Activity} eyebrow={`${session.role} workspace`} title="Student history" text="Open a student timeline spanning promotion, attendance, payments, marks, and documents." /><section className="panel"><div className="panel-head"><h2>Student histories</h2><div className="table-tools"><input placeholder="Search students" value={query} onChange={(event) => setQuery(event.target.value)} /></div></div>{filtered.map((student) => <div className="history-row" key={student.id}><Person name={student.name} sub={`${student.admissionNo} · Current ${classKey(student)}`} /><div className="history-badges"><span>{student.academicHistory.length} academic</span><span>{data.attendance.filter((record) => record.records[student.id]).length} attendance</span>{session.role === 'School Admin' && <span>{data.payments.filter((payment) => payment.studentId === student.id).length} payments</span>}<span>{data.marks.filter((mark) => mark.studentId === student.id).length} results</span></div><button className="small-action" onClick={() => setStudentId(student.id)}>Open history</button></div>)}</section>{studentId && <StudentProfileModal school={school} data={data} student={data.students.find((item) => item.id === studentId)!} canManage={false} showFinance={session.role === 'School Admin'} close={() => setStudentId(null)} />}</div>
}

function AuditModule({ db, data, session }: { db: EduFlowDB; data?: SchoolData; session: Session }) {
  const [query, setQuery] = useState('')
  const events = session.role === 'Administrator' ? db.schools.flatMap((school) => (db.data[school.id]?.audit ?? []).map((event) => ({ ...event, school: school.name }))) : (data?.audit ?? []).map((event) => ({ ...event, school: '' }))
  const filtered = events.filter((event) => `${event.user} ${event.role} ${event.action} ${event.entity} ${event.school}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.time - a.time)
  return <div className="module"><ModuleHero icon={ShieldCheck} eyebrow={`${session.role} workspace`} title="Audit" text="Accountability for student, attendance, finance, teacher and academic changes." /><section className="panel"><div className="panel-head"><h2>Audit events</h2><div className="table-tools"><input placeholder="Search audit" value={query} onChange={(event) => setQuery(event.target.value)} /></div></div><div className="table-scroll"><table><thead><tr><th>User</th><th>Role</th><th>Action</th><th>Entity</th><th>Time</th></tr></thead><tbody>{filtered.map((event) => <tr key={event.id}><td><Person name={event.user} sub={event.school || event.role} /></td><td>{event.role}</td><td>{event.action}</td><td>{event.entity}</td><td>{new Date(event.time).toLocaleString('en-IN')}</td></tr>)}</tbody></table></div>{!filtered.length && <EmptyState title="No audit events" text="Important changes will be recorded automatically." />}</section></div>
}


function CalendarModule({ db, school, session, notify }: { db: EduFlowDB; school?: School; session: Session; notify: Notify }) {
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CalendarEvent | null>(null)
  const canManage = session.role === 'Administrator' || session.role === 'School Admin'
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0)
  const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
  const load = async () => {
    setLoading(true)
    try { const result = await api.calendar(iso(monthStart), iso(monthEnd)); setEvents(result.events) }
    catch (error) { notify(error instanceof Error ? error.message : 'Unable to load calendar') }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [cursor.getFullYear(), cursor.getMonth()]) // eslint-disable-line react-hooks/exhaustive-deps
  const firstWeekday = monthStart.getDay()
  const days = monthEnd.getDate()
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = i - firstWeekday + 1
    return day >= 1 && day <= days ? day : null
  })
  const eventForDay = (day: number) => {
    const date = iso(new Date(cursor.getFullYear(), cursor.getMonth(), day))
    return events.filter((event) => event.startDate <= date && event.endDate >= date)
  }
  const remove = async (event: CalendarEvent) => {
    if (!window.confirm(`Delete “${event.title}”?`)) return
    try { await api.deleteCalendarEvent(event.id); notify('Calendar event deleted'); load() }
    catch (error) { notify(error instanceof Error ? error.message : 'Unable to delete event') }
  }
  const upcoming = events.filter((event) => event.endDate >= new Date().toISOString().slice(0,10)).slice(0,8)
  return <div className="module"><ModuleHero icon={CalendarDays} eyebrow={`${session.role} workspace`} title="Calendar" text="Plan holidays, examinations, meetings and school events in one shared calendar." />
    <div className="calendar-toolbar"><div><button className="icon-small" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth()-1, 1))}>‹</button><b>{cursor.toLocaleString('en-IN',{month:'long',year:'numeric'})}</b><button className="icon-small" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth()+1, 1))}>›</button></div>{canManage && <button className="button primary" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus size={15}/>Add event</button>}</div>
    <div className="calendar-layout"><section className="panel calendar-panel"><div className="calendar-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d)=><span key={d}>{d}</span>)}</div><div className="calendar-grid">{cells.map((day,index)=> day ? <div className={`calendar-cell ${iso(new Date(cursor.getFullYear(),cursor.getMonth(),day))===todayIso()?'today':''}`} key={index}><strong>{day}</strong><div className="calendar-events">{eventForDay(day).slice(0,3).map((event)=><button key={event.id} className={`calendar-chip ${event.type.toLowerCase()}`} onClick={() => canManage ? (setEditing(event),setFormOpen(true)) : notify(`${event.title} · ${formatDate(event.startDate)}`)}>{event.title}</button>)}{eventForDay(day).length>3 && <small>+{eventForDay(day).length-3} more</small>}</div></div> : <div className="calendar-cell muted-cell" key={index}/>)}</div></section>
      <section className="panel calendar-side"><Head title="This month"/><div className="calendar-upcoming">{loading ? <p className="empty-inline">Loading calendar…</p> : upcoming.length ? upcoming.map((event)=><div className="calendar-list-item" key={event.id}><div><span className={`event-dot ${event.type.toLowerCase()}`}/><div><b>{event.title}</b><small>{formatDate(event.startDate)}{event.endDate!==event.startDate?` – ${formatDate(event.endDate)}`:''} · {event.type}</small>{session.role==='Administrator' && <small>{event.schoolId ? db.schools.find((s)=>s.id===event.schoolId)?.name || 'School' : 'All schools'}</small>}</div></div>{canManage && <button className="icon-small danger-action" onClick={()=>remove(event)}><Trash2 size={13}/></button>}</div>) : <EmptyState title="No events" text="Add holidays, exams or meetings for this month." />}</div></section></div>
    {formOpen && <CalendarEventModal db={db} school={school} session={session} existing={editing || undefined} close={()=>setFormOpen(false)} save={async (payload)=>{ try { if(editing) await api.updateCalendarEvent(editing.id,payload); else await api.createCalendarEvent(payload); setFormOpen(false); notify(editing?'Calendar event updated':'Calendar event added'); load() } catch(error){ notify(error instanceof Error?error.message:'Unable to save event') } }} />}
  </div>
}

function CalendarEventModal({ db, school, session, existing, close, save }: { db: EduFlowDB; school?: School; session: Session; existing?: CalendarEvent; close:()=>void; save:(event:Partial<CalendarEvent>)=>Promise<void> }) {
  const [title,setTitle]=useState(existing?.title||'')
  const [description,setDescription]=useState(existing?.description||'')
  const [type,setType]=useState<CalendarEvent['type']>(existing?.type||'Holiday')
  const [startDate,setStartDate]=useState(existing?.startDate||todayIso())
  const [endDate,setEndDate]=useState(existing?.endDate||todayIso())
  const [schoolId,setSchoolId]=useState(existing?.schoolId||school?.id||'')
  return <div className="backdrop"><form className="modal" onSubmit={async(e)=>{e.preventDefault(); await save({title,description,type,startDate,endDate,allDay:true,schoolId:session.role==='Administrator'?(schoolId||undefined):school?.id})}}><ModalHead eyebrow="School calendar" title={existing?'Edit event':'Add event'} close={close}/><div className="form-grid"><Field label="Title"><input required value={title} onChange={(e)=>setTitle(e.target.value)}/></Field><Field label="Type"><select value={type} onChange={(e)=>setType(e.target.value as CalendarEvent['type'])}><option>Holiday</option><option>Event</option><option>Exam</option><option>Meeting</option><option>Reminder</option></select></Field><Field label="Start date"><input type="date" required value={startDate} onChange={(e)=>setStartDate(e.target.value)}/></Field><Field label="End date"><input type="date" required min={startDate} value={endDate} onChange={(e)=>setEndDate(e.target.value)}/></Field>{session.role==='Administrator' && <Field label="Applies to"><select value={schoolId} onChange={(e)=>setSchoolId(e.target.value)}><option value="">All schools</option>{db.schools.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}<Field label="Description"><input value={description} onChange={(e)=>setDescription(e.target.value)} placeholder="Optional notes"/></Field></div><ModalFooter close={close} submit={existing?'Save changes':'Add to calendar'}/></form></div>
}

function BulkImportModal({ school, data, session, commit, close, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; close: () => void; notify: Notify }) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [preview, setPreview] = useState<BulkImportPreview | null>(null)
  const [mode, setMode] = useState<ImportMode>('Skip')
  const [busy, setBusy] = useState(false)
  const [credentials, setCredentials] = useState<GeneratedTeacherCredential[]>([])
  const [complete, setComplete] = useState<{ students: number; teachers: number; skipped: number } | null>(null)

  const selectFile = async (file?: File) => {
    if (!file) return
    setBusy(true); setPreview(null); setComplete(null); setCredentials([])
    try {
      const parsed = await parseBulkImportFile(file, school)
      setPreview(parsed)
      notify(`Read ${parsed.students.length} student and ${parsed.teachers.length} teacher row${parsed.students.length + parsed.teachers.length === 1 ? '' : 's'}`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to read the spreadsheet')
    } finally { setBusy(false) }
  }

  const existingStudentCount = preview?.students.filter((student) => data.students.some((current) => current.admissionNo.toLowerCase() === student.admissionNo.toLowerCase())).length ?? 0
  const existingTeacherCount = preview?.teachers.filter((teacher) => data.teachers.some((current) => current.employeeId.toLowerCase() === teacher.employeeId.toLowerCase() || current.email.toLowerCase() === teacher.email.toLowerCase())).length ?? 0

  const runImport = () => {
    if (session.role !== 'School Admin') return notify('Only School Admin can import school records')
    if (!preview) return notify('Choose an Excel or CSV file first')
    if (!navigator.onLine) return notify('Bulk onboarding requires an online connection so records and teacher accounts are saved to the database')
    if (!preview.students.length && !preview.teachers.length) return notify('No valid rows are ready to import')
    const studentLimit = Math.max(1, Number(school.studentLimit || 200))
    const currentActive = data.students.filter((student) => student.status !== 'Archived').length
    const newActiveStudents = preview.students.filter((incoming) => incoming.status !== 'Archived' && !data.students.some((current) => current.admissionNo.toLowerCase() === incoming.admissionNo.toLowerCase())).length
    if (currentActive + newActiveStudents > studentLimit) return notify(`Import would exceed the ${studentLimit}-student plan cap. Upgrade the school plan or reduce the student rows.`)

    const generated: GeneratedTeacherCredential[] = []
    let importedStudents = 0
    let importedTeachers = 0
    let skipped = 0

    commit((next) => {
      const target = next.data[school.id]
      const seenStudent = new Set<string>()
      for (const incoming of preview.students) {
        const key = incoming.admissionNo.toLowerCase()
        if (seenStudent.has(key)) { skipped += 1; continue }
        seenStudent.add(key)
        const index = target.students.findIndex((current) => current.admissionNo.toLowerCase() === key)
        if (index >= 0) {
          if (mode === 'Skip') { skipped += 1; continue }
          const current = target.students[index]
          target.students[index] = {
            ...current,
            ...incoming,
            id: current.id,
            documents: current.documents,
            academicHistory: current.academicHistory.length ? current.academicHistory : incoming.academicHistory,
          }
          importedStudents += 1
        } else {
          target.students.push(incoming)
          importedStudents += 1
        }
      }

      const seenTeacherEmails = new Set<string>()
      const seenTeacherIds = new Set<string>()
      for (const imported of preview.teachers) {
        const emailKey = imported.email.toLowerCase()
        const idKey = imported.employeeId.toLowerCase()
        if (seenTeacherEmails.has(emailKey) || seenTeacherIds.has(idKey)) { skipped += 1; continue }
        seenTeacherEmails.add(emailKey); seenTeacherIds.add(idKey)
        const index = target.teachers.findIndex((current) => current.employeeId.toLowerCase() === idKey || current.email.toLowerCase() === emailKey)
        if (index >= 0) {
          if (mode === 'Skip') { skipped += 1; continue }
          const current = target.teachers[index]
          const password = imported.password || current.password || ''
          target.teachers[index] = { ...current, ...imported, id: current.id, password }
          if (imported.password) generated.push({ employeeId: imported.employeeId, name: imported.name, email: imported.email, password: imported.password })
          importedTeachers += 1
        } else {
          const password = imported.password || makeGeneratedTeacherPassword()
          target.teachers.push({ ...imported, password })
          generated.push({ employeeId: imported.employeeId, name: imported.name, email: imported.email, password })
          importedTeachers += 1
        }
      }
      target.audit.unshift({ id: uid('audit'), user: session.name, role: session.role, action: `Bulk imported ${importedStudents} students and ${importedTeachers} teachers`, entity: 'Bulk Import', time: Date.now() })
      target.notifications.unshift({ id: uid('notice'), title: 'School data import completed', detail: `${importedStudents} students and ${importedTeachers} teachers imported${skipped ? ` · ${skipped} skipped` : ''}`, section: importedStudents ? 'Students' : 'Teachers', read: false, createdAt: Date.now() })
    })

    setCredentials(generated)
    setComplete({ students: importedStudents, teachers: importedTeachers, skipped })
    notify(`Bulk import complete · ${importedStudents} students · ${importedTeachers} teachers${skipped ? ` · ${skipped} skipped` : ''}`)
  }

  return <div className="backdrop"><div className="modal modal-wide bulk-import-modal"><ModalHead eyebrow="School onboarding" title="Import students & teachers" close={close} />
    <div className="bulk-import-intro"><div><b>Move an existing school into EduFlow in minutes.</b><p>Upload one Excel workbook with <strong>Students</strong> and <strong>Teachers</strong> sheets, or upload a separate Student/Teacher CSV. EduFlow validates the rows before anything is saved.</p></div><div className="bulk-template-actions"><button className="button secondary" type="button" onClick={() => downloadBulkImportWorkbookTemplate(school)}><Download size={15} />Excel format</button><button className="button secondary" type="button" onClick={() => downloadStudentCsvTemplate(school)}><Download size={15} />Student CSV</button><button className="button secondary" type="button" onClick={() => downloadTeacherCsvTemplate(school)}><Download size={15} />Teacher CSV</button></div></div>
    <input ref={inputRef} hidden type="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={(event) => selectFile(event.target.files?.[0])} />
    <button className="bulk-drop" type="button" onClick={() => inputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); selectFile(event.dataTransfer.files?.[0]) }}><Upload size={24} /><b>{busy ? 'Reading file…' : preview ? preview.filename : 'Choose or drop Excel / CSV file'}</b><span>.xlsx, .xls or .csv · file is parsed in the browser before import</span></button>
    {preview && <>
      <div className="bulk-summary"><div><b>{preview.students.length}</b><span>Student rows ready</span></div><div><b>{preview.teachers.length}</b><span>Teacher rows ready</span></div><div><b>{preview.issues.filter((issue) => issue.level === 'Warning').length}</b><span>Warnings</span></div><div><b>{preview.issues.filter((issue) => issue.level === 'Error').length}</b><span>Invalid rows</span></div></div>
      <div className="bulk-options"><div><b>Duplicate handling</b><span>{existingStudentCount + existingTeacherCount} uploaded record(s) already match EduFlow.</span></div><select value={mode} onChange={(event) => setMode(event.target.value as ImportMode)}><option value="Skip">Skip existing records</option><option value="Update">Update matching records</option></select></div>
      {!!preview.detectedSheets.length && <div className="bulk-detected"><b>Detected</b>{preview.detectedSheets.map((item) => <span key={item}>{item}</span>)}</div>}
      <div className="bulk-preview-grid">
        <section><div className="section-title-row"><div><small className="eyebrow">STUDENTS</small><h3>Preview</h3></div></div>{preview.students.slice(0, 5).map((student) => <div className="bulk-preview-row" key={student.id}><div><b>{student.name}</b><span>{student.admissionNo} · {classKey(student)}</span></div><span>{student.feePlan} · {money(student.annualFee)}</span></div>)}{!preview.students.length && <p className="empty-inline">No student sheet detected.</p>}{preview.students.length > 5 && <p className="empty-inline">+ {preview.students.length - 5} more student rows</p>}</section>
        <section><div className="section-title-row"><div><small className="eyebrow">TEACHERS</small><h3>Preview</h3></div></div>{preview.teachers.slice(0, 5).map((teacher) => <div className="bulk-preview-row" key={teacher.id}><div><b>{teacher.name}</b><span>{teacher.employeeId} · {teacher.email}</span></div><span>{teacher.subjects.join(', ') || 'No subjects'}</span></div>)}{!preview.teachers.length && <p className="empty-inline">No teacher sheet detected.</p>}{preview.teachers.length > 5 && <p className="empty-inline">+ {preview.teachers.length - 5} more teacher rows</p>}</section>
      </div>
      {!!preview.issues.length && <div className="bulk-issues"><b>Validation notes</b>{preview.issues.slice(0, 12).map((issue, index) => <div className={issue.level === 'Error' ? 'bulk-issue error' : 'bulk-issue warning'} key={`${issue.entity}-${issue.row || 0}-${index}`}><span>{issue.level}</span><p>{issue.entity}{issue.row ? ` row ${issue.row}` : ''}: {issue.message}</p></div>)}{preview.issues.length > 12 && <small>+ {preview.issues.length - 12} additional validation notes</small>}</div>}
    </>}
    {complete && <div className="bulk-complete"><ShieldCheck size={20} /><div><b>Import saved to EduFlow</b><span>{complete.students} students · {complete.teachers} teachers · {complete.skipped} skipped</span>{credentials.length > 0 && <button className="text-button" type="button" onClick={() => downloadTeacherCredentialCsv(credentials, school)}>Download {credentials.length} teacher login credential{credentials.length === 1 ? '' : 's'}</button>}</div></div>}
    <div className="modal-footer"><button className="button secondary" type="button" onClick={close}>{complete ? 'Done' : 'Cancel'}</button><button className="button primary" type="button" disabled={!preview || busy || Boolean(complete)} onClick={runImport}><Upload size={15} />{complete ? 'Imported' : 'Import valid records'}</button></div>
  </div></div>
}

function StudentForm({ school, existing, close, save }: { school: School; existing?: Student; close: () => void; save: (student: Student) => void }) {
  const [form, setForm] = useState<Student>(existing ?? { id: uid('stu'), admissionNo: `${school.code}-${String(Date.now()).slice(-5)}`, name: '', dob: '', gender: 'Male', className: 'Grade 8', section: 'A', roll: '', admissionDate: new Date().toISOString().slice(0, 10), parentName: '', parentPhone: '', parentEmail: '', address: '', feePlan: 'Monthly', annualFee: 0, feeStartMonth: school.academicStartMonth, installmentMode: 'Auto', customInstallmentAmount: 0, status: 'Active', documents: [], academicHistory: [] })
  const patch = (key: keyof Student, value: Student[keyof Student]) => setForm((current) => ({ ...current, [key]: value }))
  return <div className="backdrop"><form className="modal modal-large" onSubmit={(event) => { event.preventDefault(); save(form) }}><ModalHead eyebrow={existing ? 'Edit record' : 'New admission'} title={existing ? 'Edit student' : 'Add student'} close={close} /><div className="form-grid"><Field label="Admission number"><input required value={form.admissionNo} onChange={(event) => patch('admissionNo', event.target.value)} /></Field><Field label="Student name"><input required value={form.name} onChange={(event) => patch('name', event.target.value)} /></Field><Field label="Date of birth"><input type="date" value={form.dob} onChange={(event) => patch('dob', event.target.value)} /></Field><Field label="Gender"><select value={form.gender} onChange={(event) => patch('gender', event.target.value)}><option>Male</option><option>Female</option><option>Other</option></select></Field><Field label="Class"><input required value={form.className} onChange={(event) => patch('className', event.target.value)} placeholder="Grade 8" /></Field><Field label="Section"><input required value={form.section} onChange={(event) => patch('section', event.target.value)} placeholder="A" /></Field><Field label="Roll number"><input required value={form.roll} onChange={(event) => patch('roll', event.target.value)} /></Field><Field label="Admission date"><input type="date" value={form.admissionDate} onChange={(event) => patch('admissionDate', event.target.value)} /></Field><Field label="Parent / guardian"><input required value={form.parentName} onChange={(event) => patch('parentName', event.target.value)} /></Field><Field label="Parent phone"><input required value={form.parentPhone} onChange={(event) => patch('parentPhone', event.target.value)} /></Field><Field label="Parent email"><input type="email" value={form.parentEmail} onChange={(event) => patch('parentEmail', event.target.value)} /></Field><Field label="Address"><input value={form.address} onChange={(event) => patch('address', event.target.value)} /></Field><Field label="Fee plan"><select value={form.feePlan} onChange={(event) => patch('feePlan', event.target.value as Student['feePlan'])}><option>Monthly</option><option>Half-Yearly</option><option>Yearly</option></select></Field><Field label="Annual total fee"><input type="number" min="1" required placeholder="Enter the school's fee for this student" value={form.annualFee || ''} onChange={(event) => patch('annualFee', Number(event.target.value))} /></Field><Field label="Installment calculation"><select value={form.installmentMode ?? 'Auto'} onChange={(event) => patch('installmentMode', event.target.value as Student['installmentMode'])}><option value="Auto">Auto from annual fee</option><option value="Custom">Custom planned installment</option></select></Field>{(form.installmentMode ?? 'Auto') === 'Custom' && form.feePlan !== 'Yearly' && <Field label="Planned installment amount"><input type="number" min="1" required max={form.feePlan === 'Monthly' ? Math.max(1, form.annualFee / 11) : form.annualFee} placeholder="Any planned amount, e.g. 1750" value={form.customInstallmentAmount || ''} onChange={(event) => patch('customInstallmentAmount', Number(event.target.value))} /></Field>}<Field label="Fee cycle start month"><select value={form.feeStartMonth} onChange={(event) => patch('feeStartMonth', Number(event.target.value))}>{monthOptions().map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></Field><Field label="Status"><select value={form.status} onChange={(event) => patch('status', event.target.value as Student['status'])}><option>Active</option><option>Archived</option></select></Field></div><ModalFooter close={close} submit={existing ? 'Save changes' : 'Admit student'} /></form></div>
}

function StudentProfileModal({ school, data, student, canManage, showFinance = canManage, commit, close, notify }: { school: School; data: SchoolData; student: Student; canManage: boolean; showFinance?: boolean; commit?: Commit; close: () => void; notify?: Notify }) {
  const [tab, setTab] = useState<'Profile' | 'Attendance' | 'Fees' | 'Academics' | 'Documents'>('Profile')
  const fileRef = useRef<HTMLInputElement | null>(null)
  const attendance = data.attendance.filter((record) => record.records[student.id]).sort((a, b) => b.date.localeCompare(a.date))
  const payments = data.payments.filter((payment) => payment.studentId === student.id).sort((a, b) => b.date.localeCompare(a.date))
  const marks = data.marks.filter((mark) => mark.studentId === student.id)
  const upload = async (file?: File) => {
    if (!file || !commit) return
    if (!navigator.onLine) return notify?.('Document uploads require an internet connection')
    if (file.size > 8_000_000) return notify?.('Upload files smaller than 8 MB')
    try {
      const uploaded = await api.uploadFile(file, `students/${student.id}`)
      commit((next) => { next.data[school.id].students.find((item) => item.id === student.id)!.documents.push({ id: uid('doc'), name: file.name, type: file.type || 'Document', url: uploaded.url, publicId: uploaded.publicId, resourceType: uploaded.resourceType, uploadedAt: Date.now() }) }, { action: `Uploaded ${file.name} for ${student.name}`, entity: 'Document', entityId: student.id })
      notify?.('Document uploaded to Cloudinary')
    } catch (error) { notify?.(error instanceof Error ? error.message : 'Document upload failed') }
  }
  return createPortal(<div className="backdrop student-profile-backdrop"><div className="modal modal-wide student-profile-modal"><ModalHead eyebrow={`${student.admissionNo} · ${classKey(student)}`} title={student.name} close={close} /><Tabs value={tab} values={showFinance ? ['Profile', 'Attendance', 'Fees', 'Academics', 'Documents'] : ['Profile', 'Attendance', 'Academics', 'Documents']} setValue={(value) => setTab(value as typeof tab)} />{tab === 'Profile' && <div className="profile-grid"><SummaryLine label="Parent / guardian" value={student.parentName} /><SummaryLine label="Phone" value={student.parentPhone} /><SummaryLine label="Email" value={student.parentEmail || '—'} /><SummaryLine label="Admission date" value={formatDate(student.admissionDate)} />{showFinance && <SummaryLine label="Fee plan" value={`${student.feePlan} · ${money(student.annualFee)}/year`} />}<SummaryLine label="Status" value={student.status} /><div className="profile-history-block"><b>Academic history</b>{student.academicHistory.length ? student.academicHistory.map((item, index) => <div className="history-item" key={`${item.academicYear}-${index}`}><span>{item.academicYear}</span><strong>{item.className}-{item.section}</strong><small>{item.status} · {formatDate(item.date)}</small></div>) : <p className="empty-inline">No previous academic records.</p>}</div></div>}{tab === 'Attendance' && <div><div className="mini-metrics"><MiniMetric label="Present" value={String(attendance.filter((record) => record.records[student.id] === 'Present').length)} /><MiniMetric label="Absent" value={String(attendance.filter((record) => record.records[student.id] === 'Absent').length)} /><MiniMetric label="Late" value={String(attendance.filter((record) => record.records[student.id] === 'Late').length)} /><MiniMetric label="Leave" value={String(attendance.filter((record) => record.records[student.id] === 'Leave').length)} /></div>{attendance.map((record) => <div className="history-item" key={record.id}><span>{formatDate(record.date)}</span><strong>{record.records[student.id]}</strong><small>Marked by {record.teacherName}</small></div>)}{!attendance.length && <EmptyState title="No attendance history" text="Attendance sessions will appear here." />}</div>}{tab === 'Fees' && <div>{payments.map((payment) => <div className="history-item" key={payment.id}><span>{payment.receiptNo}</span><strong>{payment.installmentLabel} · {money(payment.amount)}</strong><small>{formatDate(payment.date)} · {payment.method}</small></div>)}{!payments.length && <EmptyState title="No fee history" text="Payments will appear here." />}</div>}{tab === 'Academics' && <div>{marks.map((mark) => { const exam = data.exams.find((item) => item.id === mark.examId); const total = markTotals(mark); return <div className="history-item" key={mark.id}><span>{exam?.name ?? 'Exam'}</span><strong>{total.percentage.toFixed(1)}% · Grade {gradeFor(total.percentage)}</strong><small>{Object.entries(mark.scores).map(([subject, score]) => `${subject} ${score.obtained}/${score.maximum}`).join(' · ')}</small></div> })}{!marks.length && <EmptyState title="No exam history" text="Saved marks will appear here." />}</div>}{tab === 'Documents' && <div>{canManage && <div className="document-actions"><input ref={fileRef} type="file" hidden onChange={(event) => upload(event.target.files?.[0])} /><button className="button primary" onClick={() => fileRef.current?.click()}><Upload size={15} />Upload document</button></div>}{student.documents.map((document) => <div className="doc-row" key={document.id}><div><b>{document.name}</b><span>{document.type} · {new Date(document.uploadedAt).toLocaleDateString('en-IN')}</span></div><div className="row-actions">{(document.url || document.dataUrl) && <a className="icon-small" title="View" href={document.url || document.dataUrl} target="_blank" rel="noreferrer"><Eye size={14} /></a>}{canManage && commit && <button className="icon-small danger-action" title="Delete" onClick={async () => { try { if (document.publicId) await api.deleteFile(document.publicId, document.resourceType || 'image'); commit((next) => { const target = next.data[school.id].students.find((item) => item.id === student.id)!; target.documents = target.documents.filter((item) => item.id !== document.id) }, { action: `Removed ${document.name} from ${student.name}`, entity: 'Document', entityId: student.id }); notify?.('Document removed') } catch (error) { notify?.(error instanceof Error ? error.message : 'Unable to remove document') } }}><Trash2 size={14} /></button>}</div></div>)}{!student.documents.length && <EmptyState title="No documents uploaded" text="Upload student ID, birth certificate, transfer certificate or other records." />}</div>}</div></div>, document.body)
}

function PromotionModal({ school, student, close, promote }: { school: School; student: Student; close: () => void; promote: (values: { className: string; section: string; date: string }) => void }) {
  const gradeNumber = Number(student.className.match(/\d+/)?.[0] ?? 0)
  const [className, setClassName] = useState(gradeNumber ? `Grade ${gradeNumber + 1}` : student.className)
  const [section, setSection] = useState(student.section)
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  return <div className="backdrop"><form className="modal" onSubmit={(event) => { event.preventDefault(); promote({ className, section, date }) }}><ModalHead eyebrow={`Current ${classKey(student)} · ${school.activeAcademicYear}`} title={`Promote ${student.name}`} close={close} /><div className="form-grid"><Field label="New class"><input value={className} onChange={(event) => setClassName(event.target.value)} required /></Field><Field label="New section"><input value={section} onChange={(event) => setSection(event.target.value)} required /></Field><Field label="Promotion date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></Field><Field label="Current academic year"><input value={school.activeAcademicYear} disabled /></Field></div><ModalFooter close={close} submit="Promote student" /></form></div>
}

function TeacherForm({ existing, data, close, save, notify }: { existing?: Teacher; data: SchoolData; close: () => void; save: (teacher: Teacher) => void; notify: Notify }) {
  const [form, setForm] = useState<Teacher>(existing ? { ...existing, password: '' } : { id: uid('tea'), employeeId: `T-${100 + data.teachers.length + 1}`, name: '', email: '', password: randomPassword(), phone: '', joiningDate: new Date().toISOString().slice(0, 10), subjects: [], assignedClasses: [], salary: 0, status: 'Active' })
  const [subjects, setSubjects] = useState(form.subjects.join(', '))
  const [classes, setClasses] = useState(form.assignedClasses.join(', '))
  const patch = (key: keyof Teacher, value: Teacher[keyof Teacher]) => setForm((current) => ({ ...current, [key]: value }))
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!existing && form.password.length < 8) return notify('Temporary password must be at least 8 characters')
    if (form.password && form.password.length < 8) return notify('New password must be at least 8 characters')
    save({ ...form, email: form.email.trim().toLowerCase(), employeeId: form.employeeId.trim(), name: form.name.trim(), subjects: subjects.split(',').map((item) => item.trim()).filter(Boolean), assignedClasses: classes.split(',').map((item) => item.trim()).filter(Boolean) })
  }
  return <div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow={existing ? 'Edit staff account' : 'New staff account'} title={existing ? 'Edit teacher' : 'Add teacher'} close={close} /><div className="form-grid"><Field label="Employee ID"><input required value={form.employeeId} onChange={(event) => patch('employeeId', event.target.value)} /></Field><Field label="Teacher name"><input required value={form.name} onChange={(event) => patch('name', event.target.value)} /></Field><Field label="Email"><input required type="email" value={form.email} onChange={(event) => patch('email', event.target.value)} /></Field><Field label="Phone"><input required value={form.phone} onChange={(event) => patch('phone', event.target.value)} /></Field><Field label={existing ? 'New login password (optional)' : 'Login password'}><div className="inline-input"><input required={!existing} minLength={form.password ? 8 : undefined} value={form.password} onChange={(event) => patch('password', event.target.value)} placeholder={existing ? 'Leave blank to keep current password' : ''} /><button type="button" onClick={() => patch('password', randomPassword())}>Generate</button></div></Field><Field label="Joining date"><input type="date" value={form.joiningDate} onChange={(event) => patch('joiningDate', event.target.value)} /></Field><Field label="Subjects"><input value={subjects} onChange={(event) => setSubjects(event.target.value)} placeholder="Mathematics, Science" /></Field><Field label="Assigned classes"><input value={classes} onChange={(event) => setClasses(event.target.value)} placeholder="Grade 8-A, Grade 7-B" /></Field><Field label="Monthly salary"><input type="number" min="0" value={form.salary || ''} onChange={(event) => patch('salary', Number(event.target.value))} /></Field><Field label="Status"><select value={form.status} onChange={(event) => patch('status', event.target.value as Teacher['status'])}><option>Active</option><option>Inactive</option></select></Field></div><div className="credential-preview"><span>{existing ? 'Credential update' : 'Teacher login'}</span><b>{form.password ? `${form.email || 'teacher@email'} / ${form.password}` : 'Current password will remain unchanged'}</b>{form.password && <button type="button" onClick={() => { navigator.clipboard?.writeText(`${form.email}\n${form.password}`); notify('Credentials copied') }}>Copy credentials</button>}</div><ModalFooter close={close} submit="Save teacher" /></form></div>
}


function SalaryModal({ teacher, data, session, close, pay }: { teacher: Teacher; data: SchoolData; session: Session; close: () => void; pay: (payment: SchoolData['salaries'][number]) => void }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [amount, setAmount] = useState(teacher.salary)
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [method, setMethod] = useState('Bank Transfer')
  const [reference, setReference] = useState('')
  const history = data.salaries.filter((item) => item.teacherId === teacher.id).sort((a, b) => b.month.localeCompare(a.month))
  return <div className="backdrop"><div className="modal modal-wide"><ModalHead eyebrow={`${teacher.employeeId} · ${money(teacher.salary)}/month`} title={`${teacher.name} · Salary`} close={close} /><div className="salary-layout"><form onSubmit={(event) => { event.preventDefault(); pay({ id: uid('salary'), teacherId: teacher.id, month, amount, date, method, reference, recordedBy: session.name }) }}><div className="form-grid"><Field label="Month"><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></Field><Field label="Amount"><input type="number" value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></Field><Field label="Payment date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Method"><select value={method} onChange={(event) => setMethod(event.target.value)}><option>Bank Transfer</option><option>Cash</option><option>UPI</option></select></Field><Field label="Reference"><input value={reference} onChange={(event) => setReference(event.target.value)} /></Field></div><button className="button primary salary-save">Record salary payment</button></form><div className="salary-history"><b>Payment history</b>{history.map((item) => <div className="history-item" key={item.id}><span>{item.month}</span><strong>{money(item.amount)}</strong><small>{formatDate(item.date)} · {item.method}</small></div>)}{!history.length && <p className="empty-inline">No salary payments yet.</p>}</div></div></div></div>
}

function PaymentModal({ school, data, student, session, close, save, notify }: { school: School; data: SchoolData; student: Student; session: Session; close: () => void; save: (payment: Payment) => void; notify: Notify }) {
  const installments = feeInstallments(student, school).map((installment) => ({ installment, paid: installmentPaid(data, student.id, installment.key) })).filter((row) => row.paid < row.installment.amount - 0.01)
  const [key, setKey] = useState(installments[0]?.installment.key ?? '')
  const selected = installments.find((row) => row.installment.key === key)
  const remaining = selected ? selected.installment.amount - selected.paid : 0
  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [method, setMethod] = useState('UPI')
  const [reference, setReference] = useState('')
  useEffect(() => { setAmount(0) }, [key])
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!selected) return notify('No pending installment')
    if (amount <= 0 || amount > remaining + 0.01) return notify(`Payment must be between ₹1 and ${money(remaining)}`)
    const receiptNo = `${school.receiptPrefix}-${String(data.payments.length + 1).padStart(4, '0')}`
    save({ id: uid('pay'), receiptNo, studentId: student.id, installmentKey: selected.installment.key, installmentLabel: selected.installment.label, amount, date, method, reference, recordedBy: session.name, createdAt: Date.now() })
  }
  return <div className="backdrop"><form className="modal" onSubmit={submit}><ModalHead eyebrow={`${student.admissionNo} · ${student.feePlan}`} title={`Record payment · ${student.name}`} close={close} />{selected ? <div className="form-grid"><Field label="Installment"><select value={key} onChange={(event) => setKey(event.target.value)}>{installments.map((row) => <option key={row.installment.key} value={row.installment.key}>{row.installment.label} · {money(row.installment.amount - row.paid)} due</option>)}</select></Field><Field label="Custom payment amount"><div className="inline-input"><input type="number" min="1" max={remaining} placeholder={`Enter up to ${money(remaining)}`} value={amount || ''} onChange={(event) => setAmount(Number(event.target.value))} /><button type="button" onClick={() => setAmount(remaining)}>Pay full due</button></div></Field><Field label="Date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Method"><select value={method} onChange={(event) => setMethod(event.target.value)}><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option><option>Other</option></select></Field><Field label="Reference"><input value={reference} onChange={(event) => setReference(event.target.value)} /></Field><Field label="Remaining after payment"><input value={money(Math.max(0, remaining - amount))} disabled /></Field></div> : <EmptyState title="All installments paid" text="There is no pending installment for this student." />}<ModalFooter close={close} submit="Save & generate receipt" disabled={!selected} /></form></div>
}

function ReceiptModal({ school, data, payment, close, notify }: { school: School; data: SchoolData; payment: Payment; close: () => void; notify: Notify }) {
  const student = data.students.find((item) => item.id === payment.studentId)!
  const paymentsBefore = data.payments.filter((item) => item.studentId === student.id && item.createdAt < payment.createdAt).reduce((sum, item) => sum + item.amount, 0)
  const paidTotal = data.payments.filter((item) => item.studentId === student.id).reduce((sum, item) => sum + item.amount, 0)
  const remaining = Math.max(0, student.annualFee - paidTotal)
  const lines = [`Receipt: ${payment.receiptNo}`, `Date: ${formatDate(payment.date)}`, `Student: ${student.name}`, `Admission No: ${student.admissionNo}`, `Class: ${classKey(student)}`, `Fee Period: ${payment.installmentLabel}`, `Annual Fee: ${money(student.annualFee)}`, `Previously Paid: ${money(paymentsBefore)}`, `Current Payment: ${money(payment.amount)}`, `Method: ${payment.method}`, `Reference: ${payment.reference || '—'}`, `Remaining Annual Balance: ${money(remaining)}`, `Recorded By: ${payment.recordedBy}`]
  const branding = { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature }
  const pdfInput = { branding, title: 'Fee Payment Receipt', subtitle: payment.receiptNo, lines }
  const shareText = `${school.name}\nFee Payment Receipt ${payment.receiptNo}\nStudent: ${student.name}\nClass: ${classKey(student)}\nFee period: ${payment.installmentLabel}\nAmount: ${money(payment.amount)}\nRemaining balance: ${money(remaining)}`
  const printHtml = `<div class="sheet"><div class="doc-head">${brandedHeaderHtml(branding)}<div class="doc-title"><b>Fee Payment Receipt</b><span>${escapeHtml(payment.receiptNo)}</span></div></div><div class="details"><div class="item"><span>Student</span><b>${escapeHtml(student.name)}</b></div><div class="item"><span>Admission no.</span><b>${escapeHtml(student.admissionNo)}</b></div><div class="item"><span>Class / section</span><b>${escapeHtml(classKey(student))}</b></div><div class="item"><span>Fee period</span><b>${escapeHtml(payment.installmentLabel)}</b></div><div class="item"><span>Payment date</span><b>${escapeHtml(formatDate(payment.date))}</b></div><div class="item"><span>Method</span><b>${escapeHtml(payment.method)}</b></div><div class="item"><span>Reference</span><b>${escapeHtml(payment.reference || '—')}</b></div><div class="item"><span>Recorded by</span><b>${escapeHtml(payment.recordedBy)}</b></div></div><div class="summary"><div><span>Annual fee</span><b>${escapeHtml(money(student.annualFee))}</b></div><div><span>Previously paid</span><b>${escapeHtml(money(paymentsBefore))}</b></div><div><span>Current payment</span><b>${escapeHtml(money(payment.amount))}</b></div><div><span>Balance</span><b>${escapeHtml(money(remaining))}</b></div></div><div class="total"><span>Amount received</span><strong>${escapeHtml(money(payment.amount))}</strong></div>${brandedSignatureHtml(branding)}<p class="footer">Generated by EduFlow · This print contains only this payment receipt.</p></div>`
  return <div className="backdrop"><div className="modal modal-wide"><ModalHead eyebrow="Payment receipt" title={payment.receiptNo} close={close} /><div className="receipt-sheet"><div className="receipt-school">{school.logo ? <img className="receipt-logo" src={school.logo} alt="School logo" /> : <div className="brand-mark"><GraduationCap size={20} /></div>}<div><h2>{school.name}</h2><p>{school.address}</p></div><b>{payment.receiptNo}</b></div><div className="receipt-grid"><SummaryLine label="Student" value={student.name} /><SummaryLine label="Class" value={classKey(student)} /><SummaryLine label="Admission no." value={student.admissionNo} /><SummaryLine label="Fee period" value={payment.installmentLabel} /><SummaryLine label="Payment date" value={formatDate(payment.date)} /><SummaryLine label="Method" value={payment.method} /><SummaryLine label="Reference" value={payment.reference || '—'} /><SummaryLine label="Recorded by" value={payment.recordedBy} /></div><div className="receipt-total"><span>Amount paid</span><strong>{money(payment.amount)}</strong><small>Remaining annual balance · {money(remaining)}</small></div>{school.principalSignature && <div className="receipt-signature"><img src={school.principalSignature} alt="Principal signature" /><span>{school.principalName || 'Principal / Authorized Signatory'}</span></div>}</div><div className="receipt-actions"><button className="button secondary" onClick={() => downloadBrandedPdf(`${payment.receiptNo}.pdf`, pdfInput)}><Download size={15} />Download PDF</button><button className="button secondary" onClick={() => { if (!printStandaloneDocument(`${payment.receiptNo} · ${student.name}`, printHtml)) notify('Allow pop-ups to print this receipt') }}><Printer size={15} />Print receipt</button><button className="button secondary" onClick={async () => { try { const result = await shareBrandedPdf({ filename: `${payment.receiptNo}.pdf`, title: `${school.name} receipt`, text: shareText, input: pdfInput }); if (result === 'copied') notify('Receipt summary copied') } catch { notify('Sharing was cancelled or unavailable') } }}><Share2 size={15} />Share receipt</button><button className="button primary" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank')}><Share2 size={15} />WhatsApp</button></div></div></div>
}

function ExamForm({ school, close, save }: { school: School; close: () => void; save: (exam: Exam) => void }) {
  const [frequency, setFrequency] = useState<Exam['frequency']>('Monthly')
  const [period, setPeriod] = useState('August')
  const [custom, setCustom] = useState('')
  const [weightage, setWeightage] = useState(10)
  const periods = frequency === 'Monthly' ? monthOptions().map((item) => item.label) : frequency === 'Quarterly' ? ['Q1', 'Q2', 'Q3', 'Q4'] : frequency === 'Half-Yearly' ? ['First Half', 'Second Half'] : frequency === 'Annual' ? ['Full Academic Year'] : []
  useEffect(() => { if (periods.length) setPeriod(periods[0]); else setPeriod('Custom') }, [frequency]) // eslint-disable-line react-hooks/exhaustive-deps
  const name = frequency === 'Custom' ? custom : frequency === 'Annual' ? `Annual Exam ${school.activeAcademicYear}` : `${frequency === 'Monthly' ? 'Monthly Test' : frequency === 'Quarterly' ? 'Quarterly Test' : 'Half-Yearly Exam'} - ${period}`
  return <div className="backdrop"><form className="modal" onSubmit={(event) => { event.preventDefault(); save({ id: uid('exam'), name, frequency, period: frequency === 'Custom' ? custom : period, academicYear: school.activeAcademicYear, weightage, status: 'Published' }) }}><ModalHead eyebrow={school.activeAcademicYear} title="Add exam" close={close} /><div className="form-grid"><Field label="Exam frequency"><select value={frequency} onChange={(event) => setFrequency(event.target.value as Exam['frequency'])}><option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Annual</option><option>Custom</option></select></Field>{frequency === 'Custom' ? <Field label="Custom exam name"><input required value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="Pre-Board" /></Field> : <Field label={frequency === 'Monthly' ? 'Month' : frequency === 'Quarterly' ? 'Quarter' : frequency === 'Half-Yearly' ? 'Half' : 'Academic year'}><select value={period} onChange={(event) => setPeriod(event.target.value)}>{periods.map((item) => <option key={item}>{item}</option>)}</select></Field>}<Field label="Academic year"><input value={school.activeAcademicYear} disabled /></Field><Field label="Weightage %"><input type="number" min="0" max="100" value={weightage} onChange={(event) => setWeightage(Number(event.target.value))} /></Field></div><div className="exam-preview"><span>Exam name</span><b>{name || 'Enter exam details'}</b></div><ModalFooter close={close} submit="Create exam" disabled={!name} /></form></div>
}

function SubjectForm({ data, close, save }: { data: SchoolData; close: () => void; save: (classSection: string, subject: string) => void }) {
  const classes = [...new Set(data.students.map(classKey))].sort()
  const [classSection, setClassSection] = useState(classes[0] ?? '')
  const [subject, setSubject] = useState('')
  return <div className="backdrop"><form className="modal" onSubmit={(event) => { event.preventDefault(); save(classSection, subject.trim()) }}><ModalHead eyebrow="Class curriculum" title="Add subject" close={close} /><div className="form-grid"><Field label="Class / section"><select value={classSection} onChange={(event) => setClassSection(event.target.value)}>{classes.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Subject"><input required value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Computer Science" /></Field></div><ModalFooter close={close} submit="Add subject" /></form></div>
}

function MarksForm({ school, data, session, preset, close, save, notify }: { school: School; data: SchoolData; session: Session; preset: { studentId?: string; examId?: string }; close: () => void; save: (mark: MarkRecord) => void; notify: Notify }) {
  const [studentId, setStudentId] = useState(preset.studentId ?? data.students[0]?.id ?? '')
  const [examId, setExamId] = useState(preset.examId ?? data.exams[0]?.id ?? '')
  const [teacherId, setTeacherId] = useState(session.teacherId ?? data.teachers[0]?.id ?? '')
  const student = data.students.find((item) => item.id === studentId)
  const subjects = student ? data.subjects[classKey(student)] ?? [] : []
  const existing = data.marks.find((item) => item.studentId === studentId && item.examId === examId)
  const [scores, setScores] = useState<Record<string, { obtained: number; maximum: number }>>(existing?.scores ?? {})
  useEffect(() => { const current = data.marks.find((item) => item.studentId === studentId && item.examId === examId); setScores(current?.scores ?? {}) }, [studentId, examId, data.marks])
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!student || !examId || !teacherId) return notify('Select student, exam and teacher')
    if (!subjects.length) return notify('No subjects configured for this class')
    if (subjects.some((subject) => (scores[subject]?.obtained ?? 0) > (scores[subject]?.maximum ?? 100))) return notify('Marks obtained cannot exceed maximum marks')
    const teacher = data.teachers.find((item) => item.id === teacherId)!
    save({ id: existing?.id ?? uid('mark'), studentId, examId, academicYear: school.activeAcademicYear, scores: Object.fromEntries(subjects.map((subject) => [subject, scores[subject] ?? { obtained: 0, maximum: 100 }])), teacherId: teacher.id, teacherName: teacher.name, updatedAt: Date.now() })
  }
  return <div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow={school.activeAcademicYear} title="Enter marks" close={close} /><div className="form-grid marks-selectors"><Field label="Student"><select value={studentId} onChange={(event) => setStudentId(event.target.value)}>{data.students.filter((item) => item.status === 'Active').map((item) => <option key={item.id} value={item.id}>{item.name} · {classKey(item)}</option>)}</select></Field><Field label="Exam"><select value={examId} onChange={(event) => setExamId(event.target.value)}>{data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></Field><Field label="Entered by"><select value={teacherId} disabled={session.role === 'Teacher'} onChange={(event) => setTeacherId(event.target.value)}>{data.teachers.filter((item) => item.status === 'Active').map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></Field></div><div className="marks-grid">{subjects.map((subject) => { const current = scores[subject] ?? { obtained: 0, maximum: 100 }; return <div className="marks-row" key={subject}><b>{subject}</b><label>Obtained<input type="number" min="0" value={current.obtained} onChange={(event) => setScores((all) => ({ ...all, [subject]: { ...current, obtained: Number(event.target.value) } }))} /></label><label>Maximum<input type="number" min="1" value={current.maximum} onChange={(event) => setScores((all) => ({ ...all, [subject]: { ...current, maximum: Number(event.target.value) } }))} /></label></div> })}{!subjects.length && <p className="notice-inline">Configure subjects for {student ? classKey(student) : 'this class'} before entering marks.</p>}</div><ModalFooter close={close} submit="Save marks" disabled={!subjects.length} /></form></div>
}

function ReportCard({ school, data, mark, notify }: { school: School; data: SchoolData; mark: MarkRecord; notify: Notify }) {
  const student = data.students.find((item) => item.id === mark.studentId)!
  const exam = data.exams.find((item) => item.id === mark.examId)!
  const total = markTotals(mark)
  const attendanceRecords = data.attendance.filter((record) => record.records[student.id])
  const attendancePresent = attendanceRecords.filter((record) => record.records[student.id] === 'Present').length
  const attendancePct = attendanceRecords.length ? Math.round(attendancePresent / attendanceRecords.length * 1000) / 10 : 0
  const lines = [`Student: ${student.name}`, `Admission: ${student.admissionNo}`, `Class: ${classKey(student)}`, `Exam: ${exam.name}`, `Academic Year: ${mark.academicYear}`, ...Object.entries(mark.scores).map(([subject, score]) => `${subject}: ${score.obtained}/${score.maximum} · ${gradeFor(score.maximum ? score.obtained / score.maximum * 100 : 0)}`), `Total: ${total.obtained}/${total.maximum}`, `Percentage: ${total.percentage.toFixed(1)}%`, `Overall Grade: ${gradeFor(total.percentage)}`, `Attendance: ${attendancePct}%`]
  const branding = { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature }
  const pdfInput = { branding, title: 'Student Report Card', subtitle: `${exam.name} · ${mark.academicYear}`, lines }
  const shareText = `${school.name}\n${exam.name} Report Card\nStudent: ${student.name}\nClass: ${classKey(student)}\nPercentage: ${total.percentage.toFixed(1)}%\nGrade: ${gradeFor(total.percentage)}`
  const rows = Object.entries(mark.scores).map(([subject, score]) => `<tr><td>${escapeHtml(subject)}</td><td>${score.obtained}</td><td>${score.maximum}</td><td>${escapeHtml(gradeFor(score.maximum ? score.obtained / score.maximum * 100 : 0))}</td></tr>`).join('')
  const printHtml = `<div class="sheet"><div class="doc-head">${brandedHeaderHtml(branding)}<div class="doc-title"><b>Student Report Card</b><span>${escapeHtml(exam.name)} · ${escapeHtml(mark.academicYear)}</span></div></div><div class="details"><div class="item"><span>Student</span><b>${escapeHtml(student.name)}</b></div><div class="item"><span>Admission no.</span><b>${escapeHtml(student.admissionNo)}</b></div><div class="item"><span>Class / section</span><b>${escapeHtml(classKey(student))}</b></div><div class="item"><span>Exam</span><b>${escapeHtml(exam.name)}</b></div></div><table><thead><tr><th>Subject</th><th>Obtained</th><th>Maximum</th><th>Grade</th></tr></thead><tbody>${rows}</tbody></table><div class="summary"><div><span>Total</span><b>${total.obtained} / ${total.maximum}</b></div><div><span>Percentage</span><b>${total.percentage.toFixed(1)}%</b></div><div><span>Overall grade</span><b>${escapeHtml(gradeFor(total.percentage))}</b></div><div><span>Attendance</span><b>${attendancePct}%</b></div></div>${brandedSignatureHtml(branding)}<p class="footer">Generated by EduFlow · This print contains only ${escapeHtml(student.name)}'s report card.</p></div>`
  return <div className="report-sheet"><div className="report-head">{school.logo ? <img className="report-logo" src={school.logo} alt="School logo" /> : <div className="brand-mark"><GraduationCap size={20} /></div>}<div><h2>{school.name}</h2><p>{exam.name} · {mark.academicYear}</p></div></div><div className="report-student"><b>{student.name}</b><span>{student.admissionNo} · {classKey(student)}</span></div><table><thead><tr><th>Subject</th><th>Obtained</th><th>Maximum</th><th>Grade</th></tr></thead><tbody>{Object.entries(mark.scores).map(([subject, score]) => <tr key={subject}><td>{subject}</td><td>{score.obtained}</td><td>{score.maximum}</td><td>{gradeFor(score.maximum ? score.obtained / score.maximum * 100 : 0)}</td></tr>)}</tbody></table><div className="report-total"><div><span>Total</span><b>{total.obtained} / {total.maximum}</b></div><div><span>Percentage</span><b>{total.percentage.toFixed(1)}%</b></div><div><span>Overall grade</span><b>{gradeFor(total.percentage)}</b></div><div><span>Attendance</span><b>{attendancePct}%</b></div></div>{school.principalSignature && <div className="receipt-signature"><img src={school.principalSignature} alt="Principal signature" /><span>{school.principalName || 'Principal / Authorized Signatory'}</span></div>}<div className="receipt-actions"><button className="button secondary" onClick={() => downloadBrandedPdf(`report-${student.admissionNo}-${exam.id}.pdf`, pdfInput)}><Download size={15} />Download PDF</button><button className="button secondary" onClick={() => { if (!printStandaloneDocument(`${student.name} · ${exam.name}`, printHtml)) notify('Allow pop-ups to print this report card') }}><Printer size={15} />Print report</button><button className="button primary" onClick={async () => { try { const result = await shareBrandedPdf({ filename: `report-${student.admissionNo}-${exam.id}.pdf`, title: `${school.name} report card`, text: shareText, input: pdfInput }); if (result === 'copied') notify('Report card summary copied') } catch { notify('Sharing was cancelled or unavailable') } }}><Share2 size={15} />Share report</button></div></div>
}

function SearchModal({ db, session, setActive, close }: { db: EduFlowDB; session: Session; setActive: (section: Section) => void; close: () => void }) {
  const [query, setQuery] = useState('')
  const data = session.schoolId ? db.data[session.schoolId] : undefined
  const results = useMemo(() => {
    if (!query.trim()) return []
    const q = query.toLowerCase()
    const items: Array<{ label: string; detail: string; section: Section }> = []
    data?.students.filter((student) => `${student.name} ${student.admissionNo} ${student.parentPhone}`.toLowerCase().includes(q)).slice(0, 5).forEach((student) => items.push({ label: student.name, detail: `${student.admissionNo} · ${classKey(student)}`, section: 'Students' }))
    if (session.role === 'School Admin') data?.teachers.filter((teacher) => `${teacher.name} ${teacher.email} ${teacher.employeeId}`.toLowerCase().includes(q)).slice(0, 5).forEach((teacher) => items.push({ label: teacher.name, detail: `${teacher.employeeId} · Teacher`, section: 'Teachers' }))
    if (session.role === 'School Admin') data?.payments.filter((payment) => `${payment.receiptNo} ${studentName(data, payment.studentId)}`.toLowerCase().includes(q)).slice(0, 5).forEach((payment) => items.push({ label: payment.receiptNo, detail: `${studentName(data, payment.studentId)} · ${money(payment.amount)}`, section: 'Fees' }))
    if (session.role === 'Administrator') db.schools.filter((school) => `${school.name} ${school.code}`.toLowerCase().includes(q)).forEach((school) => items.push({ label: school.name, detail: `${school.code} · ${school.city}`, section: 'Schools' }))
    return items
  }, [query, data, db.schools, session.role])
  return <div className="backdrop"><div className="modal"><ModalHead eyebrow="Global search" title="Find anything" close={close} /><input autoFocus className="search-large" placeholder="Student, teacher, receipt…" value={query} onChange={(event) => setQuery(event.target.value)} /><div className="search-results">{results.map((result, index) => <button key={`${result.label}-${index}`} onClick={() => { setActive(result.section); close() }}><b>{result.label}</b><span>{result.detail}</span></button>)}{query && !results.length && <EmptyState title="No matching records" text="Try another name, admission number, email or receipt." />}</div></div></div>
}

function NotificationsModal({ data, session, commit, setActive, close }: { data?: SchoolData; session: Session; commit: Commit; setActive: (section: Section) => void; close: () => void }) {
  if (!data || !session.schoolId) return <div className="backdrop"><div className="modal"><ModalHead eyebrow="Notifications" title="Platform alerts" close={close} /><EmptyState title="No school notifications" text="Open a school workspace to see alerts." /></div></div>
  return <div className="backdrop"><div className="modal"><ModalHead eyebrow="Notifications" title="What needs attention" close={close} /><div className="notifications-list">{data.notifications.map((item) => <button className={item.read ? 'notification-row read' : 'notification-row'} key={item.id} onClick={() => { commit((next) => { const target = next.data[session.schoolId!].notifications.find((notice) => notice.id === item.id); if (target) target.read = true }); setActive(item.section); close() }}><i /><div><b>{item.title}</b><span>{item.detail}</span><small>{timeAgo(item.createdAt)}</small></div></button>)}{!data.notifications.length && <EmptyState title="You're all caught up" text="Important attendance, fee and sync updates appear here." />}</div>{data.notifications.some((item) => !item.read) && <button className="button secondary wide" onClick={() => commit((next) => next.data[session.schoolId!].notifications.forEach((item) => { item.read = true }))}>Mark all read</button>}</div></div>
}

function SettingsModal({ school, session, commit, close, notify }: { school?: School; session: Session; commit: Commit; close: () => void; notify: Notify }) {
  if (session.role === 'Administrator' || !school) return <div className="backdrop"><div className="modal"><ModalHead eyebrow="Administrator settings" title="EduFlow platform" close={close} /><p className="modal-copy">The Administrator manages school tenants and School Admin access. Student, teacher, finance and academic operations remain inside each school account.</p><AccountPasswordPanel notify={notify} /></div></div>
  if (session.role === 'Teacher') return <div className="backdrop"><div className="modal"><ModalHead eyebrow="Teacher settings" title={session.name} close={close} /><div className="profile-grid"><SummaryLine label="Email" value={session.email} /><SummaryLine label="Role" value="Teacher" /><SummaryLine label="School" value={school.name} /></div><AccountPasswordPanel notify={notify} /></div></div>
  return <SchoolAdminSettings school={school} commit={commit} close={close} notify={notify} />
}

function SchoolAdminSettings({ school, commit, close, notify }: { school: School; commit: Commit; close: () => void; notify: Notify }) {
  const [name, setName] = useState(school.name)
  const [address, setAddress] = useState(school.address)
  const [year, setYear] = useState(school.activeAcademicYear)
  const [month, setMonth] = useState(school.academicStartMonth)
  const [prefix, setPrefix] = useState(school.receiptPrefix)
  const [logo, setLogo] = useState(school.logo || '')
  const [logoPublicId, setLogoPublicId] = useState(school.logoPublicId || '')
  const [principalName, setPrincipalName] = useState(school.principalName || '')
  const [principalSignature, setPrincipalSignature] = useState(school.principalSignature || '')
  const [principalSignaturePublicId, setPrincipalSignaturePublicId] = useState(school.principalSignaturePublicId || '')
  const uploadImage = async (file: File | undefined, setter: (value: string) => void, publicIdSetter: (value: string) => void, label: string, purpose: string) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return notify(`${label} must be an image file`)
    if (!navigator.onLine) return notify(`${label} upload requires an internet connection`)
    if (file.size > 5_000_000) return notify(`${label} must be smaller than 5 MB`)
    try { const uploaded = await api.uploadFile(file, purpose); setter(uploaded.url); publicIdSetter(uploaded.publicId); notify(`${label} uploaded`) }
    catch (error) { notify(error instanceof Error ? error.message : `${label} upload failed`) }
  }
  return <div className="backdrop"><form className="modal modal-large" onSubmit={(event) => { event.preventDefault(); commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.name = name; target.address = address; target.activeAcademicYear = year; target.academicStartMonth = month; target.receiptPrefix = prefix; target.logo = logo || undefined; target.logoPublicId = logoPublicId || undefined; target.principalName = principalName.trim() || undefined; target.principalSignature = principalSignature || undefined; target.principalSignaturePublicId = principalSignaturePublicId || undefined }); notify('School settings saved') }}><ModalHead eyebrow="School settings" title={school.name} close={close} /><div className="branding-settings"><div className="branding-upload-card"><div className="branding-preview logo-preview">{logo ? <img src={logo} alt="School logo" /> : <GraduationCap size={28} />}</div><div><b>School logo</b><span>Shown on receipts, report cards and official printouts.</span><label className="upload-button"><Upload size={15} />Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadImage(event.target.files?.[0], setLogo, setLogoPublicId, 'School logo', 'branding/logo')} /></label>{logo && <button className="text-button" type="button" onClick={() => { setLogo(''); setLogoPublicId('') }}>Remove logo</button>}</div></div><div className="branding-upload-card"><div className="branding-preview signature-preview">{principalSignature ? <img src={principalSignature} alt="Principal signature" /> : <Edit3 size={28} />}</div><div><b>Principal signature</b><span>Optional signature for official PDFs and printed documents.</span><label className="upload-button"><Upload size={15} />Upload signature<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadImage(event.target.files?.[0], setPrincipalSignature, setPrincipalSignaturePublicId, 'Principal signature', 'branding/signature')} /></label>{principalSignature && <button className="text-button" type="button" onClick={() => { setPrincipalSignature(''); setPrincipalSignaturePublicId('') }}>Remove signature</button>}</div></div></div><div className="form-grid"><Field label="School name"><input value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="Address"><input value={address} onChange={(event) => setAddress(event.target.value)} /></Field><Field label="Principal / authorized signatory name"><input value={principalName} onChange={(event) => setPrincipalName(event.target.value)} placeholder="Principal name" /></Field><Field label="Active academic year"><input value={year} onChange={(event) => setYear(event.target.value)} /></Field><Field label="Academic start month"><select value={month} onChange={(event) => setMonth(Number(event.target.value))}>{monthOptions().map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></Field><Field label="Receipt prefix"><input value={prefix} onChange={(event) => setPrefix(event.target.value.toUpperCase())} /></Field></div><AccountPasswordPanel notify={notify} /><ModalFooter close={close} submit="Save settings" /></form></div>
}

function AccountPasswordPanel({ notify }: { notify: Notify }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [changing, setChanging] = useState(false)
  const change = async () => {
    if (!currentPassword || newPassword.length < 8) return notify('Enter your current password and a new password of at least 8 characters')
    setChanging(true)
    try {
      await api.changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      notify('Password changed successfully')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to change password')
    } finally { setChanging(false) }
  }
  return <section className="account-password"><b>Account security</b><p>Change the password for the currently signed-in account.</p><div className="form-grid"><Field label="Current password"><input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></Field><Field label="New password"><input type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></Field></div><button className="button secondary" type="button" disabled={changing} onClick={change}>{changing ? 'Changing…' : 'Change password'}</button></section>
}

function SyncModal({ data, session, commit, close }: { data?: SchoolData; session: Session; commit: Commit; close: () => void }) {
  return <div className="backdrop"><div className="modal"><ModalHead eyebrow="Offline ready" title="Sync status" close={close} />{data?.syncQueue.length ? <div className="sync-list">{data.syncQueue.slice().sort((a, b) => b.createdAt - a.createdAt).map((item) => <div className="sync-row" key={item.id}><div><b>{item.type}</b><span>{item.detail}</span></div><Status value={item.status} />{item.status === 'Failed' && session.schoolId && <button className="small-action" onClick={() => commit((next) => { const target = next.data[session.schoolId!].syncQueue.find((entry) => entry.id === item.id); if (target) target.status = 'Waiting' })}>Retry</button>}</div>)}</div> : <EmptyState title="Everything synced" text="Offline changes will appear here and automatically process when connectivity returns." />}</div></div>
}

function InstallModal({ close, installEvent }: { close: () => void; installEvent: BeforeInstallPrompt | null }) {
  const install = async () => { if (installEvent) await installEvent.prompt(); close() }
  return <div className="backdrop"><div className="modal install"><div className="install-art"><div className="brand-mark"><GraduationCap size={24} /></div></div><small className="eyebrow">EduFlow for your team</small><h2>Keep school operations close.</h2><p>Install EduFlow for faster access, offline-ready records, and a focused workspace your whole team can trust.</p><div className="steps"><span><b>1</b>{installEvent ? 'Choose Install below' : 'Open browser menu'}</span><span><b>2</b>{installEvent ? 'Launch from your app icon' : 'Choose “Add to Home Screen”'}</span></div><button className="button primary wide" onClick={install}>{installEvent ? 'Install EduFlow' : 'Got it'}</button><button className="text-button" onClick={close}>Maybe later</button></div></div>
}

function SchoolForm({ existing, close, save, db, notify }: { existing?: School; close: () => void; save: (school: School) => void; db: EduFlowDB; notify: Notify }) {
  const [name, setName] = useState(existing?.name || '')
  const [code, setCode] = useState(existing?.code || '')
  const [city, setCity] = useState(existing?.city || '')
  const [address, setAddress] = useState(existing?.address || '')
  const [phone, setPhone] = useState(existing?.phone || '')
  const [email, setEmail] = useState(existing?.email || '')
  const [logo, setLogo] = useState(existing?.logo || '')
  const [logoPublicId, setLogoPublicId] = useState(existing?.logoPublicId || '')
  const [adminName, setAdminName] = useState(existing?.adminName || '')
  const [adminEmail, setAdminEmail] = useState(existing?.adminEmail || '')
  const [adminPassword, setAdminPassword] = useState('')
  const [academicYear, setAcademicYear] = useState(existing?.activeAcademicYear || '2026-27')
  const [startMonth, setStartMonth] = useState(existing?.academicStartMonth || 4)
  const [receiptPrefix, setReceiptPrefix] = useState(existing?.receiptPrefix || '')
  const [onboardingFee, setOnboardingFee] = useState(existing?.onboardingFee || 0)
  const [freeDays, setFreeDays] = useState(existing?.onboardingFreeDays || 0)
  const [subscriptionPlan, setSubscriptionPlan] = useState<School['subscriptionPlan']>(existing?.subscriptionPlan || 'Starter')
  const [studentLimit, setStudentLimit] = useState(existing?.studentLimit || 200)
  const [subscriptionCycle, setSubscriptionCycle] = useState<School['subscriptionCycle']>(existing?.subscriptionCycle || 'Yearly')
  const [subscriptionFee, setSubscriptionFee] = useState(existing?.subscriptionFee || 0)
  const [customTenureDays, setCustomTenureDays] = useState(existing?.customTenureDays || 30)
  const [privacyAccepted, setPrivacyAccepted] = useState(Boolean(existing?.privacyAcceptedAt))
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const uploadLogo = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return notify('School logo must be an image file')
    if (!navigator.onLine) return notify('School logo upload requires an internet connection')
    if (file.size > 5_000_000) return notify('School logo must be smaller than 5 MB')
    try { const uploaded = await api.uploadFile(file, 'school-registration/logo'); setLogo(uploaded.url); setLogoPublicId(uploaded.publicId); notify('School logo uploaded to Cloudinary') }
    catch (error) { notify(error instanceof Error ? error.message : 'School logo upload failed') }
  }
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const normalizedCode = code.trim().toUpperCase()
    const normalizedAdminEmail = adminEmail.trim().toLowerCase()
    if (!existing && !privacyAccepted) return notify('Accept the Privacy Policy & Service Terms to register the school')
    if (existing && Number(existing.studentCount || 0) > Math.max(1, studentLimit)) return notify(`This school already has ${existing.studentCount} students. Choose a cap of at least ${existing.studentCount} before saving.`)
    if (db.schools.some((item) => item.id !== existing?.id && item.code.toLowerCase() === normalizedCode.toLowerCase())) return notify('School code already exists')
    if (db.schools.some((item) => item.id !== existing?.id && item.adminEmail.toLowerCase() === normalizedAdminEmail)) return notify('School Admin email is already assigned')
    save({
      id: existing?.id || uid('school'), name: name.trim(), code: normalizedCode, city: city.trim(), address: address.trim(), phone: phone.trim(), email: email.trim().toLowerCase(), logo: logo || undefined, logoPublicId: logoPublicId || undefined, principalName: existing?.principalName, principalSignature: existing?.principalSignature, principalSignaturePublicId: existing?.principalSignaturePublicId,
      adminName: adminName.trim(), adminEmail: normalizedAdminEmail, adminPassword, activeAcademicYear: academicYear.trim(), academicStartMonth: startMonth,
      receiptPrefix: (receiptPrefix.trim() || normalizedCode.slice(0, 3) || 'EDU').toUpperCase(), active: existing?.active ?? true,
      onboardingFee: Math.max(0, onboardingFee), onboardingPaid: existing?.onboardingPaid ?? false, onboardingPaidAt: existing?.onboardingPaidAt,
      onboardingFreeDays: Math.max(0, freeDays), subscriptionPlan, studentLimit: Math.max(1, studentLimit), subscriptionCycle, subscriptionFee: Math.max(0, subscriptionFee), customTenureDays: Math.max(1, customTenureDays || 1),
      accessStartsAt: existing?.accessStartsAt, accessEndsAt: existing?.accessEndsAt, subscriptionPayments: existing?.subscriptionPayments || [],
      privacyAcceptedAt: existing?.privacyAcceptedAt || new Date().toISOString(), privacyVersion: '2026-08-16', studentCount: existing?.studentCount, teacherCount: existing?.teacherCount,
    })
  }
  return <div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow="School onboarding" title={existing ? 'Edit school' : 'Register school'} close={close} /><div className="school-logo-onboarding"><div className="branding-preview logo-preview">{logo ? <img src={logo} alt="School logo" /> : <GraduationCap size={28} />}</div><div><b>School logo</b><span>Optional now. School Admin can update it later from Settings.</span><label className="upload-button"><Upload size={15} />Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadLogo(event.target.files?.[0])} /></label>{logo && <button className="text-button" type="button" onClick={() => { setLogo(''); setLogoPublicId('') }}>Remove</button>}</div></div><div className="form-grid"><Field label="School name"><input required value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="School code"><input required value={code} onChange={(event) => setCode(event.target.value)} /></Field><Field label="City"><input required value={city} onChange={(event) => setCity(event.target.value)} /></Field><Field label="Address"><input value={address} onChange={(event) => setAddress(event.target.value)} /></Field><Field label="School phone"><input value={phone} onChange={(event) => setPhone(event.target.value)} /></Field><Field label="School email"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label="School Admin name"><input required value={adminName} onChange={(event) => setAdminName(event.target.value)} /></Field><Field label="School Admin email"><input required type="email" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} /></Field><Field label={existing ? 'New temporary password (optional)' : 'Temporary password'}><div className="inline-input"><input required={!existing} minLength={adminPassword ? 8 : undefined} value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} placeholder={existing ? 'Leave blank to keep current password' : ''} /><button type="button" onClick={() => setAdminPassword(randomPassword())}>Generate</button></div></Field><Field label="Academic year"><input required value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} /></Field><Field label="Academic start month"><select value={startMonth} onChange={(event) => setStartMonth(Number(event.target.value))}>{monthOptions().map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></Field><Field label="Receipt prefix"><input value={receiptPrefix} onChange={(event) => setReceiptPrefix(event.target.value)} placeholder={code.slice(0, 3).toUpperCase() || 'EDU'} /></Field><Field label="Manual onboarding fee"><input type="number" min="0" value={onboardingFee || ''} onChange={(event) => setOnboardingFee(Number(event.target.value))} placeholder="Enter agreed onboarding amount" /></Field><Field label="Free access after onboarding (days)"><input type="number" min="0" value={freeDays} onChange={(event) => setFreeDays(Number(event.target.value))} /></Field><Field label="Subscription plan"><select value={subscriptionPlan} onChange={(event) => { const plan = event.target.value as School['subscriptionPlan']; setSubscriptionPlan(plan); if (plan !== 'Custom') { setStudentLimit(planPresetLimit(plan)); const fee = planPresetFee(plan, subscriptionCycle); if (fee) setSubscriptionFee(fee) } }}><option>Starter</option><option>Growth</option><option>Pro</option><option>Custom</option></select></Field><Field label="Student cap"><input type="number" min="1" value={studentLimit} disabled={subscriptionPlan !== 'Custom'} onChange={(event) => setStudentLimit(Math.max(1, Number(event.target.value)))} /></Field><Field label="Recurring billing cycle"><select value={subscriptionCycle} onChange={(event) => { const nextCycle = event.target.value as School['subscriptionCycle']; setSubscriptionCycle(nextCycle); const fee = planPresetFee(subscriptionPlan, nextCycle); if (fee) setSubscriptionFee(fee) }}><option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Yearly</option><option>Custom</option></select></Field><Field label="Recurring subscription fee"><input type="number" min="0" value={subscriptionFee || ''} onChange={(event) => setSubscriptionFee(Number(event.target.value))} placeholder="Editable placeholder price" /></Field>{subscriptionCycle === 'Custom' && <Field label="Custom tenure days"><input type="number" min="1" value={customTenureDays} onChange={(event) => setCustomTenureDays(Number(event.target.value))} /></Field>}</div>{!existing && <label className="policy-consent"><input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I confirm the school is authorized to provide student/staff information to EduFlow and accepts the <button type="button" onClick={() => setPrivacyOpen(true)}>Privacy Policy & Service Terms</button>.</span></label>}<p className="modal-copy">Registration creates the School Admin account, but school login remains blocked until the Administrator records the onboarding payment and an active access window.</p><ModalFooter close={close} submit={existing ? 'Save school' : 'Register school'} /></form>{privacyOpen && <PrivacyPolicyModal close={() => setPrivacyOpen(false)} />}</div>
}

function SubscriptionModal({ school, commit, close, notify }: { school: School; commit: Commit; close: () => void; notify: Notify }) {
  const today = new Date().toISOString().slice(0, 10)
  const [onboardingFee, setOnboardingFee] = useState(school.onboardingFee || 0)
  const [freeDays, setFreeDays] = useState(school.onboardingFreeDays || 0)
  const [plan, setPlan] = useState<School['subscriptionPlan']>(school.subscriptionPlan || 'Starter')
  const [studentLimit, setStudentLimit] = useState(school.studentLimit || 200)
  const [cycle, setCycle] = useState<School['subscriptionCycle']>(school.subscriptionCycle || 'Yearly')
  const [subscriptionFee, setSubscriptionFee] = useState(school.subscriptionFee || 0)
  const [customDays, setCustomDays] = useState(school.customTenureDays || 30)
  const [accessFrom, setAccessFrom] = useState(school.accessStartsAt || today)
  const [accessUntil, setAccessUntil] = useState(school.accessEndsAt || '')
  const [onboardDate, setOnboardDate] = useState(today)
  const [onboardMethod, setOnboardMethod] = useState('Manual')
  const [onboardReference, setOnboardReference] = useState('')
  const [renewDate, setRenewDate] = useState(today)
  const defaultRenewFrom = (() => { if (!school.accessEndsAt) return today; const date = new Date(`${school.accessEndsAt}T12:00:00`); date.setDate(date.getDate() + 1); const next = date.toISOString().slice(0, 10); return next < today ? today : next })()
  const [renewFrom, setRenewFrom] = useState(defaultRenewFrom)
  const [renewUntil, setRenewUntil] = useState(defaultSubscriptionEnd(defaultRenewFrom, cycle, customDays))
  const [renewAmount, setRenewAmount] = useState(school.subscriptionFee || 0)
  const [renewMethod, setRenewMethod] = useState('Manual')
  const [renewReference, setRenewReference] = useState('')
  const [notes, setNotes] = useState('')
  useEffect(() => { setRenewUntil(defaultSubscriptionEnd(renewFrom || today, cycle, customDays)) }, [cycle, customDays, renewFrom])
  const status = schoolAccessStatus(school)
  const saveConfiguration = () => {
    if (!navigator.onLine) return notify('Subscription changes require an online connection')
    if (Number(school.studentCount || 0) > Math.max(1, studentLimit)) return notify(`This school currently has ${school.studentCount} students. The cap cannot be reduced below current usage.`)
    commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.onboardingFee = Math.max(0, onboardingFee); target.onboardingFreeDays = Math.max(0, freeDays); target.subscriptionPlan = plan; target.studentLimit = Math.max(1, studentLimit); target.subscriptionPlan = plan; target.studentLimit = Math.max(1, studentLimit); target.subscriptionCycle = cycle; target.subscriptionFee = Math.max(0, subscriptionFee); target.customTenureDays = Math.max(1, customDays); target.accessStartsAt = accessFrom || undefined; target.accessEndsAt = accessUntil || undefined })
    notify('Billing and access configuration saved')
  }
  const recordOnboarding = () => {
    if (!navigator.onLine) return notify('Subscription payments require an online connection')
    if (onboardingFee < 0) return notify('Onboarding fee cannot be negative')
    const suggestedEnd = (() => { const d = new Date(`${onboardDate}T12:00:00`); d.setDate(d.getDate() + Math.max(1, freeDays || 1) - 1); return d.toISOString().slice(0, 10) })()
    const payment: SubscriptionPayment = { id: uid('subpay'), type: 'Onboarding', amount: onboardingFee, paidAt: onboardDate, method: onboardMethod, reference: onboardReference, accessFrom: onboardDate, accessUntil: freeDays > 0 ? suggestedEnd : (accessUntil || undefined), notes: 'Manual onboarding payment', recordedBy: 'Administrator' }
    commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.onboardingFee = Math.max(0, onboardingFee); target.onboardingPaid = true; target.onboardingPaidAt = onboardDate; target.onboardingFreeDays = Math.max(0, freeDays); target.accessStartsAt = onboardDate; target.accessEndsAt = payment.accessUntil; target.subscriptionPayments.push(payment); target.active = true })
    setAccessFrom(onboardDate); setAccessUntil(payment.accessUntil || ''); notify(payment.accessUntil ? `Onboarding payment recorded · access through ${formatDate(payment.accessUntil)}` : 'Onboarding payment recorded · record a subscription or access end date to enable service')
  }
  const recordRenewal = () => {
    if (!navigator.onLine) return notify('Subscription payments require an online connection')
    if (!school.onboardingPaid) return notify('Record onboarding payment before subscription renewal')
    if (Number(school.studentCount || 0) > Math.max(1, studentLimit)) return notify(`This school currently has ${school.studentCount} students. Upgrade the student cap before recording this renewal.`)
    if (!renewFrom || !renewUntil) return notify('Choose the subscription access dates')
    if (new Date(renewUntil) < new Date(renewFrom)) return notify('Access end must be after access start')
    if (renewAmount < 0) return notify('Subscription amount cannot be negative')
    const payment: SubscriptionPayment = { id: uid('subpay'), type: 'Subscription', amount: renewAmount, paidAt: renewDate, method: renewMethod, reference: renewReference, accessFrom: renewFrom, accessUntil: renewUntil, notes, recordedBy: 'Administrator' }
    commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.subscriptionPlan = plan; target.studentLimit = Math.max(1, studentLimit); target.subscriptionCycle = cycle; target.subscriptionFee = Math.max(0, subscriptionFee); target.customTenureDays = Math.max(1, customDays); target.accessStartsAt = target.accessStartsAt || renewFrom; target.accessEndsAt = renewUntil; target.subscriptionPayments.push(payment); target.active = true })
    setAccessUntil(renewUntil); notify(`Subscription payment recorded · access through ${formatDate(renewUntil)}`)
  }
  return <div className="backdrop"><div className="modal modal-large"><ModalHead eyebrow="Administrator billing" title={`${school.name} · Access`} close={close} /><div className="subscription-summary"><div><span>Service status</span><Status value={status.status} /></div><div><span>Access from</span><b>{school.accessStartsAt ? formatDate(school.accessStartsAt) : 'Not configured'}</b></div><div><span>Access until</span><b>{school.accessEndsAt ? formatDate(school.accessEndsAt) : 'Not configured'}</b></div><div><span>Onboarding</span><b>{school.onboardingPaid ? 'Paid' : 'Payment pending'}</b></div><div><span>Plan</span><b>{school.subscriptionPlan} · {school.studentCount || 0}/{school.studentLimit || 200} students</b></div></div><section className="billing-section"><div className="section-title-row"><div><small className="eyebrow">CONFIGURATION</small><h3>Manual pricing & tenure</h3></div><button className="button secondary" type="button" onClick={saveConfiguration}>Save configuration</button></div><div className="form-grid"><Field label="Onboarding fee"><input type="number" min="0" value={onboardingFee || ''} onChange={(event) => setOnboardingFee(Number(event.target.value))} /></Field><Field label="Free onboarding access days"><input type="number" min="0" value={freeDays} onChange={(event) => setFreeDays(Number(event.target.value))} /></Field><Field label="Subscription plan"><select value={plan} onChange={(event) => { const nextPlan = event.target.value as School['subscriptionPlan']; setPlan(nextPlan); if (nextPlan !== 'Custom') { setStudentLimit(planPresetLimit(nextPlan)); const fee = planPresetFee(nextPlan, cycle); if (fee) { setSubscriptionFee(fee); setRenewAmount(fee) } } }}><option>Starter</option><option>Growth</option><option>Pro</option><option>Custom</option></select></Field><Field label="Student cap"><input type="number" min="1" value={studentLimit} disabled={plan !== 'Custom'} onChange={(event) => setStudentLimit(Math.max(1, Number(event.target.value)))} /></Field><Field label="Recurring cycle"><select value={cycle} onChange={(event) => { const nextCycle = event.target.value as School['subscriptionCycle']; setCycle(nextCycle); const fee = planPresetFee(plan, nextCycle); if (fee) { setSubscriptionFee(fee); setRenewAmount(fee) } }}><option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Yearly</option><option>Custom</option></select></Field><Field label="Recurring fee"><input type="number" min="0" value={subscriptionFee || ''} onChange={(event) => { const value = Number(event.target.value); setSubscriptionFee(value); setRenewAmount(value) }} /></Field>{cycle === 'Custom' && <Field label="Custom tenure days"><input type="number" min="1" value={customDays} onChange={(event) => setCustomDays(Number(event.target.value))} /></Field>}<Field label="Manual access start"><input type="date" value={accessFrom} onChange={(event) => setAccessFrom(event.target.value)} /></Field><Field label="Manual access end"><input type="date" value={accessUntil} onChange={(event) => setAccessUntil(event.target.value)} /></Field></div></section><section className="billing-section"><small className="eyebrow">ONBOARDING PAYMENT</small><h3>{school.onboardingPaid ? 'Record another onboarding adjustment if needed' : 'Activate after manual onboarding payment'}</h3><div className="form-grid"><Field label="Payment date"><input type="date" value={onboardDate} onChange={(event) => setOnboardDate(event.target.value)} /></Field><Field label="Amount received"><input type="number" min="0" value={onboardingFee || ''} onChange={(event) => setOnboardingFee(Number(event.target.value))} /></Field><Field label="Method"><select value={onboardMethod} onChange={(event) => setOnboardMethod(event.target.value)}><option>Manual</option><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option></select></Field><Field label="Reference"><input value={onboardReference} onChange={(event) => setOnboardReference(event.target.value)} /></Field></div><button className="button primary" type="button" onClick={recordOnboarding}>Record onboarding payment & activate free period</button></section><section className="billing-section"><small className="eyebrow">SUBSCRIPTION RENEWAL</small><h3>Record monthly, quarterly, half-yearly, yearly or custom renewal</h3><div className="form-grid"><Field label="Payment date"><input type="date" value={renewDate} onChange={(event) => setRenewDate(event.target.value)} /></Field><Field label="Amount received"><input type="number" min="0" value={renewAmount || ''} onChange={(event) => setRenewAmount(Number(event.target.value))} /></Field><Field label="Access from"><input type="date" value={renewFrom} onChange={(event) => setRenewFrom(event.target.value)} /></Field><Field label="Access until"><input type="date" value={renewUntil} onChange={(event) => setRenewUntil(event.target.value)} /></Field><Field label="Method"><select value={renewMethod} onChange={(event) => setRenewMethod(event.target.value)}><option>Manual</option><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option></select></Field><Field label="Reference"><input value={renewReference} onChange={(event) => setRenewReference(event.target.value)} /></Field><Field label="Notes"><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional billing note" /></Field></div><button className="button primary" type="button" onClick={recordRenewal}>Record subscription payment & extend access</button></section><section className="billing-section"><small className="eyebrow">PAYMENT HISTORY</small><h3>Administrator records</h3><div className="subscription-history">{school.subscriptionPayments.slice().reverse().map((payment) => <div className="history-item" key={payment.id}><span>{payment.type} · {formatDate(payment.paidAt)}</span><strong>{money(payment.amount)}</strong><small>{payment.method}{payment.reference ? ` · ${payment.reference}` : ''}{payment.accessUntil ? ` · access to ${formatDate(payment.accessUntil)}` : ''}</small></div>)}{!school.subscriptionPayments.length && <p className="empty-inline">No onboarding or subscription payments recorded.</p>}</div></section></div></div>
}

function OnboardingModal({ school, close, notify }: { school: School; close: () => void; notify: Notify }) {
  const text = `Welcome to EduFlow\nSchool: ${school.name}\nLogin URL: ${typeof window !== 'undefined' ? window.location.origin : 'EduFlow app'}\nEmail: ${school.adminEmail}\nTemporary Password: ${school.adminPassword}`
  return <div className="backdrop"><div className="modal"><ModalHead eyebrow="School created" title="Share onboarding" close={close} /><div className="onboarding-card"><div className="brand-mark"><GraduationCap size={22} /></div><b>{school.name}</b><span>{school.adminEmail}</span><code>{school.adminPassword}</code></div><p className="modal-copy">Plan: <b>{school.subscriptionPlan}</b> · student cap <b>{school.studentLimit}</b> · {school.subscriptionCycle} renewal <b>{money(school.subscriptionFee || 0)}</b>. Onboarding fee: <b>{money(school.onboardingFee || 0)}</b>. These credentials are created now, but school access remains locked until the Administrator records the onboarding payment and access period.</p><div className="quick-grid onboarding-actions"><button className="quick-action" onClick={async () => { await navigator.clipboard?.writeText(window.location.href); notify('Login link copied') }}><div className="quick-icon indigo"><FileText size={18} /></div>Copy link</button><button className="quick-action" onClick={async () => { await navigator.clipboard?.writeText(text); notify('Credentials copied') }}><div className="quick-icon green"><ShieldCheck size={18} /></div>Copy credentials</button><button className="quick-action" onClick={async () => { if (navigator.share) await navigator.share({ title: `${school.name} EduFlow`, text }); else { await navigator.clipboard?.writeText(text); notify('Onboarding copied') } }}><div className="quick-icon amber"><Share2 size={18} /></div>Share</button><button className="quick-action" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')}><div className="quick-icon rose"><Share2 size={18} /></div>WhatsApp</button></div></div></div>
}

function PrivacyPolicyModal({ close }: { close: () => void }) {
  return <div className="backdrop"><div className="modal modal-large privacy-modal"><ModalHead eyebrow="Effective 16 August 2026" title="Privacy Policy & Service Terms" close={close} /><div className="privacy-copy"><p>EduFlow is a school operations platform used by registered schools to manage students, staff, attendance, fees, examinations, documents, reports, and related administrative records. The school remains responsible for having a lawful basis and appropriate authorization to enter and manage its community&apos;s information.</p><h3>Information processed</h3><p>Depending on features used, EduFlow may process school contact details; Administrator, School Admin and Teacher account information; student identity and admission details; guardian contact information; attendance; fee and receipt records; marks and report cards; staff salary records; and files uploaded by authorized school users.</p><h3>Purpose and access</h3><p>Information is used only to provide school-management functionality, authentication, reporting, offline synchronization, security/audit records, and account/subscription administration. Role-based access is used so the platform Administrator manages school tenants and subscriptions, School Admins manage their own school, and Teachers receive only permitted academic access.</p><h3>School subscriptions</h3><p>Onboarding and recurring subscription payments are recorded manually by the EduFlow Administrator. School access may be paused when onboarding is unpaid, an access period expires, or the Administrator suspends the tenant. School operational records are not transferred to another school.</p><h3>Storage, offline use and security</h3><p>Production records are stored in the configured MongoDB database. The PWA can cache selected information on authorized devices for offline workflows such as attendance. Passwords are stored as secure hashes on the server; access tokens and cached data should only be used on trusted devices. Deployments should use HTTPS, backups, access monitoring and managed secret storage.</p><h3>Documents, receipts and report cards</h3><p>Generated receipts and report cards contain only the selected student/payment/result details. Printing and sharing use dedicated document output rather than capturing the surrounding dashboard. Users are responsible for sharing these records only with authorized recipients.</p><h3>Retention and deletion</h3><p>Schools should retain student, attendance, finance and academic records only for periods required by their policies and applicable law. Authorized administrators may archive records in the application. Production operators should establish backup-retention and deletion procedures appropriate to their jurisdiction.</p><h3>Third parties</h3><p>EduFlow uses the deployment&apos;s configured service providers. Uploaded logos, signatures and school/student documents are stored in Cloudinary when file storage is enabled; MongoDB stores the related secure file URL/public identifier rather than embedding the file itself. Browser sharing, WhatsApp links, hosting, email recovery and database hosting may involve additional providers and are subject to those providers&apos; terms.</p><h3>Service terms</h3><p>Schools must use EduFlow only for authorized school operations, protect account credentials, verify exported records before official use, and maintain appropriate parental/student/staff notices or consent where required. Subscription dates, fees, free-access periods and renewals are agreed and maintained manually by the EduFlow Administrator.</p><h3>Contact and policy updates</h3><p>The deployment owner should publish its legal entity/contact details before public rollout. Material policy changes should be communicated to registered schools and the policy version/effective date should be updated.</p><div className="privacy-note">This in-app policy is a product template and should be reviewed for the laws and contractual requirements of the countries/states where EduFlow is deployed.</div></div><div className="modal-footer"><button className="button primary" type="button" onClick={close}>Close</button></div></div></div>
}

function ResetPasswordModal({ close, reset }: { close: () => void; reset: (email: string, password: string) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  return <div className="backdrop"><form className="modal" onSubmit={(event) => { event.preventDefault(); reset(email, password) }}><ModalHead eyebrow="Account recovery" title="Reset password" close={close} /><div className="form-grid single-grid"><Field label="Account email"><input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label="New password"><input required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} /></Field></div><p className="modal-copy">Password recovery must be enabled by the server administrator. For a public deployment, connect this action to verified email or OTP recovery.</p><ModalFooter close={close} submit="Reset password" /></form></div>
}

function ModuleHero({ icon: Icon, eyebrow, title, text }: { icon: typeof Users; eyebrow: string; title: string; text: string }) { return <div className="module-hero"><div className="metric-icon indigo"><Icon size={18} /></div><div><small>{eyebrow}</small><h2>{title}</h2><p>{text}</p></div></div> }
function Metric({ label, value, delta, icon: Icon, tone }: { label: string; value: string; delta: string; icon: typeof Users; tone: string }) { return <div className="metric"><div className={`metric-icon ${tone}`}><Icon size={18} /></div><span>{label}</span><strong>{value}</strong><small>{delta}</small></div> }
function Stat({ value, label }: { value: string; label: string }) { return <div><b>{value}</b><span>{label}</span></div> }
function Head({ title, action, click }: { title: string; action?: string; click?: () => void }) { return <div className="panel-head"><h2>{title}</h2>{action && <button onClick={click}>{action} →</button>}</div> }
function Quick({ icon: Icon, label, tone, click }: { icon: typeof Users; label: string; tone: string; click: () => void }) { return <button className="quick-action" onClick={click}><div className={`quick-icon ${tone}`}><Icon size={19} /></div>{label}</button> }
function Person({ name, sub }: { name: string; sub: string }) { return <div className="person"><div className="avatar avatar-indigo">{initials(name)}</div><div><b>{name}</b><span>{sub}</span></div></div> }
function Status({ value }: { value: string }) { const key = value.toLowerCase().replaceAll(' ', '').replaceAll('-', ''); return <span className={`status ${key}`}><i />{value}</span> }
function Tabs({ value, values, setValue }: { value: string; values: string[]; setValue: (value: string) => void }) { return <div className="section-tabs">{values.map((item) => <button className={value === item ? 'active' : ''} key={item} onClick={() => setValue(item)}>{item}</button>)}</div> }
function SummaryBar({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) { const pct = total ? Math.min(100, value / total * 100) : 0; return <div className="summary-bar"><div><span>{label}</span><b>{value}</b></div><div className="summary-track"><i className={tone} style={{ width: `${pct}%` }} /></div></div> }
function SummaryLine({ label, value }: { label: string; value: string }) { return <div className="summary-line"><span>{label}</span><b>{value}</b></div> }
function MiniMetric({ label, value }: { label: string; value: string }) { return <div><span>{label}</span><b>{value}</b></div> }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty compact-empty"><Sparkles size={24} /><h3>{title}</h3><p>{text}</p></div> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label>{label}{children}</label> }
function LoginMessageModal({ title, message, close }: { title: string; message: string; close: () => void }) {
  return <div className="backdrop auth-feedback-backdrop"><section className="modal auth-feedback-modal"><div className="auth-feedback-icon"><X size={20} /></div><p className="eyebrow">SIGN IN</p><h2>{title}</h2><p>{message}</p><button className="button primary wide" type="button" onClick={close}>Try again</button></section></div>
}

function SchoolAccessBlockedModal({ block, logout, retry }: { block: ApiFailure; logout: () => void; retry: () => Promise<void> }) {
  const phone = block.supportPhone || DEFAULT_SUPPORT_PHONE
  const phoneHref = phone.replace(/[^+\d]/g, '')
  const title = block.code === 'SUBSCRIPTION_EXPIRED' ? 'School subscription has ended' : block.code === 'ONBOARDING_PAYMENT_REQUIRED' ? 'School onboarding is pending' : block.code === 'SCHOOL_SUSPENDED' ? 'School access is paused' : 'School service needs attention'
  return <div className="backdrop subscription-lock-backdrop"><section className="modal subscription-lock-modal"><div className="subscription-lock-mark"><ShieldCheck size={25} /></div><p className="eyebrow">EDUPRO SERVICE ACCESS</p><h2>{title}</h2><p className="subscription-lock-copy">{block.message || 'Please contact the EduPro Team to restore school service.'}</p>{block.schoolName && <div className="subscription-school-name">{block.schoolName}</div>}<div className="subscription-lock-details">{block.accessEndsAt && <div><span>Previous access ended</span><b>{formatDate(block.accessEndsAt)}</b></div>}{Number(block.subscriptionFee || 0) > 0 && <div><span>Configured renewal</span><b>{money(Number(block.subscriptionFee))} · {block.subscriptionCycle || 'Subscription'}</b></div>}<div><span>Support</span><b>{phone}</b></div></div><div className="subscription-contact"><b>Please contact the EduPro Team</b><span>Payments and renewals are handled manually right now. After the team updates your access, use “Check access again”.</span></div><div className="subscription-lock-actions"><a className="button primary" href={`tel:${phoneHref}`}>Contact EduPro Team</a><button className="button secondary" type="button" onClick={() => retry()}>Check access again</button><button className="text-button danger-text" type="button" onClick={logout}>Logout</button></div></section></div>
}

function ModalHead({ eyebrow, title, close }: { eyebrow: string; title: string; close: () => void }) { return <div className="modal-head"><div><small className="eyebrow">{eyebrow}</small><h2>{title}</h2></div><button type="button" className="icon-button" onClick={close}><X size={18} /></button></div> }
function ModalFooter({ close, submit, disabled = false }: { close: () => void; submit: string; disabled?: boolean }) { return <div className="modal-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button><button className="button primary" type="submit" disabled={disabled}>{submit}</button></div> }

type Commit = (mutate: (next: EduFlowDB) => void, audit?: { action: string; entity: string; entityId?: string }) => void
type Notify = (message: string) => void

function studentName(data: SchoolData, id: string) { return data.students.find((student) => student.id === id)?.name ?? 'Student' }
function initials(name: string) { return name.split(' ').filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('') || 'EF' }
function splitClassKey(value: string) { const index = value.lastIndexOf('-'); return index >= 0 ? [value.slice(0, index), value.slice(index + 1)] : [value, ''] }
function roleSubtitle(role: Role) { return role === 'Administrator' ? 'Manage registered schools and School Admin access.' : role === 'Teacher' ? 'Your classes, attendance and academics are ready.' : 'Here is what is happening across your school today.' }
function todayIso() { return new Date().toISOString().slice(0, 10) }
function formatDate(value: string) { if (!value) return '—'; return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }
function timeAgo(time: number) { const minutes = Math.max(1, Math.round((Date.now() - time) / 60000)); if (minutes < 60) return `${minutes}m ago`; const hours = Math.round(minutes / 60); if (hours < 24) return `${hours}h ago`; return `${Math.round(hours / 24)}d ago` }
function monthOptions() { return ['January','February','March','April','May','June','July','August','September','October','November','December'].map((label, index) => ({ label, value: index + 1 })) }
function randomPassword() { return `Edu${Math.random().toString(36).slice(2, 7)}!` }
function nextInstallment(data: SchoolData, school: School, student: Student) { for (const installment of feeInstallments(student, school)) { const status = installmentStatus(data, student, installment); if (status.status !== 'Paid') return { installment, status } } return null }
function markTotals(mark: MarkRecord) { const entries = Object.values(mark.scores); const obtained = entries.reduce((sum, item) => sum + Number(item.obtained), 0); const maximum = entries.reduce((sum, item) => sum + Number(item.maximum), 0); return { obtained, maximum, percentage: maximum ? obtained / maximum * 100 : 0 } }
function gradeFor(percent: number) { if (percent >= 90) return 'A+'; if (percent >= 80) return 'A'; if (percent >= 70) return 'B'; if (percent >= 60) return 'C'; if (percent >= 50) return 'D'; return 'F' }
function readFile(file: File) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file) }) }
function downloadCsv(filename: string, rows: Array<Array<string | number>>) { const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\n'); const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url) }

function downloadAdmissionReceipt(school: School, student: Student) {
  downloadBrandedPdf(`admission-${student.admissionNo}.pdf`, {
    branding: { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature },
    title: 'Admission Receipt',
    subtitle: student.admissionNo,
    lines: [
      `Student: ${student.name}`,
      `Admission No: ${student.admissionNo}`,
      `Class: ${classKey(student)}`,
      `Roll: ${student.roll}`,
      `Parent / Guardian: ${student.parentName}`,
      `Phone: ${student.parentPhone}`,
      `Admission Date: ${formatDate(student.admissionDate)}`,
      `Fee Plan: ${student.feePlan}`,
      `Annual Fee: ${money(student.annualFee)}`,
    ],
  })
}
