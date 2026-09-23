import { MyDay, PlatformDay, AttendanceOverview } from './components/DailyWork'
import { FeeFollowUps } from './components/FeeFollowUps'
import { Notices } from './components/Notices'
import { localDate, searchRecords, type RecordTarget, type AttendanceJump } from './lib/daily-work'
import { canonicalSubjectName, institutionSubjects, uniqueSubjects } from './lib/subjects'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDispatch, useSelector } from 'react-redux'
import {
  Activity, Clock3, BarChart3, Bell, BookOpen, CalendarCheck, CalendarDays, ChevronDown,
  Download, Edit3, Eye, FileText, GraduationCap, LayoutDashboard, LogOut, Menu,
  Plus, Printer, RefreshCw, Search, Settings, Share2, ShieldCheck, Sparkles,
  Trash2, Upload, Users, WalletCards, Wifi, X, Moon, Sun,
} from 'lucide-react'
import {
  type AttendanceStatus, type CalendarEvent, type EduFlowDB, type Exam, type FeeInstallment, type MarkRecord,
  type Payment, type Role, type School, type SchoolData, type Section, type Session,
  type SalesLead, type SalesLostReason, type SalesStage, type Student, type Teacher, type TimetableEntry, type SubscriptionPayment, classKey, defaultSubscriptionEnd, emptySchoolData, feeInstallments, installmentPaid,
  installmentStatus, money, scheduledFeeTotal, scheduledPaidTotal, schoolAccessStatus, uid,
} from './lib/eduflow-store'
import { api, getTokenExpiryMs, type ApiFailure, type PlatformAnalyticsResponse, type PlatformAnalyticsSchool } from './lib/api'
import { brandedHeaderHtml, brandedSignatureHtml, downloadBrandedPdf, escapeHtml, printStandaloneDocument, shareBrandedPdf, type BrandedPdfInput } from './lib/document-utils'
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
  { label: 'Sales CRM', icon: Activity, roles: ['Administrator'] },
  { label: 'Students', icon: Users, roles: ['School Admin', 'Teacher'] },
  { label: 'Teachers', icon: Users, roles: ['School Admin'] },
  { label: 'Attendance', icon: CalendarCheck, roles: ['School Admin', 'Teacher'] },
  { label: 'Timetable', icon: CalendarDays, roles: ['School Admin', 'Teacher'] },
  { label: 'Calendar', icon: CalendarDays },
  { label: 'Fees', icon: WalletCards, roles: ['School Admin'] },
  { label: 'Fee Follow-ups', icon: Clock3, roles: ['School Admin'] },
  { label: 'Analytics', icon: Activity, roles: ['Administrator', 'School Admin'] },
  { label: 'Academics', icon: BookOpen, roles: ['School Admin', 'Teacher'] },
  { label: 'Notices', icon: Bell, roles: ['School Admin', 'Teacher'] },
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

type RootModal = 'install' | 'search' | 'notifications' | 'settings' | 'connection' | 'privacy' | null

type BeforeInstallPrompt = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const PUBLIC_BRAND = 'EduPro'
const DEFAULT_SUPPORT_PHONE = import.meta.env.VITE_SUPPORT_PHONE || '+91 90000 00000'
const EDUPRO_FOUNDER_NAME = import.meta.env.VITE_EDUPRO_FOUNDER_NAME || 'EduPro Founder'
const EDUPRO_FOUNDER_SIGNATURE = import.meta.env.VITE_EDUPRO_FOUNDER_SIGNATURE_URL || ''
const EDUPRO_BUSINESS_ADDRESS = import.meta.env.VITE_EDUPRO_BUSINESS_ADDRESS || 'Cuttack, Odisha, India'
const EDUPRO_LOGO = import.meta.env.VITE_EDUPRO_LOGO_URL || ''
const SALES_STAGES: SalesStage[] = ['LEAD', 'CONTACTED', 'MEETING SCHEDULED', 'DEMO COMPLETED', 'TRIAL', 'FOLLOW-UP', 'WON', 'LOST', 'RENEWAL']
const SALES_LOST_REASONS: SalesLostReason[] = ['Too expensive', 'Already uses software', 'Not interested', 'Needs parent app', 'Needs WhatsApp', 'Owner unavailable', 'Follow up later']

function platformBranding(administrator?: EduFlowDB['administrator']) {
  return { schoolName: PUBLIC_BRAND, address: EDUPRO_BUSINESS_ADDRESS, logo: EDUPRO_LOGO || undefined, principalName: administrator?.founderName || EDUPRO_FOUNDER_NAME || administrator?.name || 'EduPro Founder', principalSignature: administrator?.founderSignature || EDUPRO_FOUNDER_SIGNATURE || undefined }
}

type ThemeMode = 'light' | 'dark'

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light'
  try {
    const stored = window.localStorage.getItem('edupro-theme')
    if (stored === 'light' || stored === 'dark') return stored
  } catch { /* local storage can be unavailable in private contexts */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App() {
  const dispatch = useDispatch<AppDispatch>()
  const { db, session, booted: ready, busy, apiConnected, error } = useSelector((state: RootState) => state.eduflow)
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme)
  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try { window.localStorage.setItem('edupro-theme', theme) } catch { /* ignore storage failures */ }
  }, [theme])
  const [active, setActive] = useState<Section>('Overview')
  const [recordVersion, setRecordVersion] = useState(0)
  const [recordTarget, setRecordTarget] = useState<RecordTarget | null>(null)
  const [attendanceJump, setAttendanceJump] = useState<AttendanceJump | undefined>()
  const [paymentJump, setPaymentJump] = useState<string | undefined>()
  const [teacherJump, setTeacherJump] = useState<string | undefined>()
  const [billingId, setBillingId] = useState<string | null>(null)
  const goToWork = (section: Section, jump?: AttendanceJump) => { setAttendanceJump(jump); setActive(section); setRecordVersion(n=>n+1) }
  useEffect(()=>{if(active!=='Teachers')setTeacherJump(undefined);if(active!=='Fees')setPaymentJump(undefined);if(active!=='Attendance')setAttendanceJump(undefined)},[active])
  useEffect(() => { setRecordTarget(null); setBillingId(null); setPaymentJump(undefined); setTeacherJump(undefined); setAttendanceJump(undefined) }, [session?.email])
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

    // Keep the installable web-app shell, but use a network-only service worker.
    // Older offline caches are removed below and no operational requests are cached.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    }
    if ('caches' in window) {
      window.caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('eduflow-')).map((key) => window.caches.delete(key)))).catch(() => undefined)
    }
    // Remove operational data cached by pre-online-only releases.
    try { window.localStorage.removeItem('eduflow-production-db-v2') } catch { /* storage may be unavailable */ }
    if ('indexedDB' in window) {
      try { window.indexedDB.deleteDatabase('eduflow-offline-v1') } catch { /* ignore cleanup failure */ }
    }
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
        message: session.schoolAccessMessage || 'Institution service requires renewal. Please contact the EduPro Team.',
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
    if (!session) return
    const expireSession = () => {
      setAccessBlock(null)
      dispatch(setReduxSession(null))
      setActive('Overview')
      setLoginDialog({ title: 'Session expired', message: 'Your secure 12-hour EduPro session has expired. Please sign in again.' })
    }
    const expiryMs = getTokenExpiryMs()
    if (!expiryMs || expiryMs <= Date.now()) {
      expireSession()
      return
    }
    const delay = Math.max(0, expiryMs - Date.now())
    const timer = window.setTimeout(expireSession, Math.min(delay, 2147483647))
    const authExpired = () => expireSession()
    window.addEventListener('edupro:auth-expired', authExpired)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('edupro:auth-expired', authExpired)
    }
  }, [session, dispatch])

  const setSession = (next: Session | null) => {
    dispatch(setReduxSession(next))
    setActive('Overview')
  }

  const commit = async (mutate: (next: EduFlowDB) => void, audit?: { action: string; entity: string; entityId?: string }): Promise<boolean> => {
    if (!navigator.onLine) {
      notify('Internet connection required. EduPro does not save institution operations offline.')
      return false
    }

    const next = structuredClone(db)
    mutate(next)
    if (audit && session?.schoolId && next.data[session.schoolId]) {
      next.data[session.schoolId].audit.unshift({
        id: uid('audit'), user: session.name, role: session.role, action: audit.action,
        entity: audit.entity, entityId: audit.entityId, time: Date.now(),
      })
    }

    try {
      await dispatch(persistDb(next)).unwrap()
      return true
    } catch (failure) {
      const message = typeof failure === 'string'
        ? failure
        : (failure && typeof failure === 'object' && 'message' in failure ? String((failure as { message?: string }).message || '') : '')
      notify(message || 'Unable to save changes. Nothing was stored offline.')
      return false
    }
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
        message: payload.session.schoolAccessMessage || 'Institution service requires renewal.',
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
      notify('Institution access restored')
    } catch (error) {
      const failure = error && typeof error === 'object' && 'details' in error ? (error as { details?: ApiFailure }).details : undefined
      if (failure?.code) setAccessBlock(failure)
      else setLoginDialog({ title: 'Unable to verify access', message: error instanceof Error ? error.message : 'Please try again shortly.' })
    }
  }

  const requestPasswordOtp = async (email: string) => {
    try {
      const result = await api.requestPasswordOtp(email)
      notify(result.message)
      return true
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to send the verification code')
      return false
    }
  }

  const confirmPasswordReset = async (email: string, otp: string, password: string) => {
    try {
      await api.confirmPasswordReset(email, otp, password)
      notify('Password reset successfully')
      return true
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Password recovery is currently unavailable')
      return false
    }
  }


  if (!ready) return <div className="boot-screen"><div className="brand-mark"><GraduationCap size={22} /></div><b>Loading EduPro…</b></div>
  if (!session) return <LoginScreen onLogin={login} onRequestOtp={requestPasswordOtp} onConfirmReset={confirmPasswordReset} notify={notify} busy={busy} loginDialog={loginDialog} clearLoginDialog={() => setLoginDialog(null)} theme={theme} toggleTheme={toggleTheme} />
  if (!apiConnected && error && db.schools.length === 0 && Object.keys(db.data).length === 0) return <ServiceUnavailableScreen message={error} retry={() => dispatch(bootstrapApp())} logout={() => setSession(null)} />

  const school = session.schoolId ? db.schools.find((item) => item.id === session.schoolId) : undefined
  const data = session.schoolId ? db.data[session.schoolId] : undefined
  const visible = navigation.filter((item) => !item.roles || item.roles.includes(session.role))
  const safeActive = visible.some((item) => item.label === active) ? active : 'Overview'
  const unread = data?.notifications.filter((item) => !item.read).length ?? 0
  const workspace = session.role === 'Administrator' ? 'EduPro Platform' : school?.name ?? 'Institution workspace'

  const renderModule = () => {
    if (safeActive === 'Overview') return <>{session.role === 'Administrator' ? <PlatformDay db={db} open={setRecordTarget}/> : school && data ? <MyDay school={school} data={data} session={session} go={goToWork}/> : null}<Dashboard db={db} session={session} school={school} data={data} setActive={setActive} notify={notify} /></>
    if (safeActive === 'Schools') return <SchoolsModule db={db} commit={commit} notify={notify} />
    if (safeActive === 'Sales CRM') return <SalesCrmModule db={db} commit={commit} notify={notify} />
    if (safeActive === 'Analytics' && session.role === 'Administrator') return <AdministratorAnalyticsModule db={db} notify={notify} />
    if (safeActive === 'Calendar') return <CalendarModule db={db} school={school} session={session} notify={notify} />
    if (!school || !data) return <EmptyState title="No institution selected" text="Open an institution workspace to continue." />
    if (safeActive === 'Students') return <StudentsModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Teachers') return <TeachersModule key={`${teacherJump || 'teachers'}:${recordVersion}`} initialEditId={teacherJump} school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Attendance') return <AttendanceModule key={attendanceJump ? `${attendanceJump.group}:${attendanceJump.date}` : 'attendance'} initialJump={attendanceJump} school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Timetable') return <TimetableModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Fee Follow-ups') return <FeeFollowUps school={school} data={data} session={session} commit={commit} notify={notify} pay={(id) => { setPaymentJump(id); setRecordVersion(n=>n+1); setActive('Fees') }}/>
    if (safeActive === 'Fees') return <FeesModule key={`${paymentJump || 'fees'}:${recordVersion}`} initialStudentId={paymentJump} school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Analytics') return <AnalyticsModule school={school} data={data} session={session} />
    if (safeActive === 'Academics') return <AcademicsModule school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Notices') return <Notices school={school} data={data} session={session} commit={commit} notify={notify} />
    if (safeActive === 'Reports') return <ReportsModule school={school} data={data} session={session} notify={notify} />
    if (safeActive === 'History') return <HistoryModule school={school} data={data} session={session} />
    return <AuditModule db={db} data={data} session={session} />
  }

  return <main className="app-shell">
    <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
      <div className="brand"><div className="brand-mark"><GraduationCap size={20} /></div><div><strong>EduPro</strong><span>Institution operations</span></div><button className="mobile-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
      <div className="workspace"><small>WORKSPACE</small><button onClick={() => notify(workspace)}><i />{workspace}<ChevronDown size={15} /></button></div>
      <nav>{visible.map(({ label, icon: Icon }) => <button className={safeActive === label ? 'nav-item active' : 'nav-item'} key={label} onClick={() => { setActive(label); setMenuOpen(false) }}><Icon size={18} />{sectionTitle(label)}{label === 'Reports' && <em>Live</em>}</button>)}</nav>
      <div className="sidebar-bottom">
        <button className="nav-item" onClick={() => setModal('settings')}><Settings size={18} />Settings</button>
        <button className="nav-item" onClick={() => setModal('privacy')}><ShieldCheck size={18} />Privacy</button>
        <button className="nav-item sidebar-theme-toggle" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
        <button className="sync sync-click" onClick={() => setModal('connection')}><Wifi size={15} /><div><b>{online && apiConnected ? 'Online service' : 'Connection required'}</b><span>{!online ? 'Internet connection required' : apiConnected ? 'Backend connected · live data' : 'Server connection unavailable'}</span></div></button>
        <div className="profile"><div className="avatar avatar-indigo">{initials(session.name)}</div><div><b>{session.name}</b><span>{roleLabel(session.role)}</span></div><button className="profile-logout" title="Logout" onClick={() => setSession(null)}><LogOut size={16} /></button></div>
      </div>
    </aside>
    {menuOpen && <button className="scrim" onClick={() => setMenuOpen(false)} />}
    <section className="content">
      <header>
        <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
        <div className="crumb">{workspace} <span>/</span> <b>{sectionTitle(safeActive)}</b></div>
        <div className="actions">
          <button className="icon-button" title="Search" onClick={() => setModal('search')}><Search size={18} /></button>
          <button className="icon-button theme-toggle" title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button className="icon-button notification-button" title="Notifications" onClick={() => setModal('notifications')}><Bell size={18} />{unread > 0 && <i>{unread}</i>}</button>
          <div className="role"><span>Signed in as</span><select value={session.role} disabled><option value={session.role}>{roleLabel(session.role)}</option></select></div>
          <div className="avatar avatar-indigo">{initials(session.name)}</div>
        </div>
      </header>
      <div className="page">
        <div className="heading">
          <div><p className="eyebrow">{safeActive === 'Overview' ? new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : workspace}</p><h1>{safeActive === 'Overview' ? `Welcome back, ${session.name.split(' ')[0]}` : sectionTitle(safeActive)}</h1><p className="sub">{safeActive === 'Overview' ? roleSubtitle(session.role) : `Manage ${sectionTitle(safeActive).toLowerCase()} with connected records.`}</p>{safeActive === 'Overview' && <div className="home-tagline"><Sparkles size={14} /><span><b>Simpler operations.</b> Brighter futures.</span></div>}</div>
          <div className="heading-buttons"><button className="button secondary" onClick={() => setModal('install')}><Plus size={16} />Install app</button></div>
        </div>
        {school && session.role !== 'Administrator' && <SubscriptionRenewalBanner school={school} supportPhone={session.schoolSupportPhone || DEFAULT_SUPPORT_PHONE} />}
        {renderModule()}
      </div>
    </section>
    {toast && <div className="toast"><span className="toast-check">✓</span>{toast}</div>}
    {modal === 'install' && <InstallModal close={() => setModal(null)} installEvent={installEvent} />}
    {modal === 'search' && <SearchModal db={db} session={session} openRecord={(target) => { setRecordTarget(target); setActive(target.section) }} close={() => setModal(null)} />}
    {modal === 'notifications' && <NotificationsModal data={data} session={session} commit={commit} setActive={setActive} close={() => setModal(null)} />}
    {recordTarget && <DirectRecordModal target={recordTarget} db={db} school={school} data={data} session={session} commit={commit} notify={notify} close={()=>setRecordTarget(null)} editTeacher={id=>{setRecordTarget(null);setTeacherJump(id);setRecordVersion(n=>n+1);setActive('Teachers')}} billing={id=>{setRecordTarget(null);setBillingId(id)}}/>}
    {billingId && session.role === 'Administrator' && db.schools.find(item=>item.id===billingId) && <SubscriptionModal school={db.schools.find(item=>item.id===billingId)!} administrator={db.administrator} commit={commit} notify={notify} close={()=>setBillingId(null)}/>}
    {modal === 'settings' && <SettingsModal school={school} session={session} commit={commit} close={() => setModal(null)} notify={notify} />}
    {modal === 'connection' && <ConnectionModal online={online} apiConnected={apiConnected} close={() => setModal(null)} retry={async () => { try { await api.health(); notify('Backend connection verified') } catch (failure) { notify(failure instanceof Error ? failure.message : 'Backend unavailable') } }} />}
    {modal === 'privacy' && <PrivacyPolicyModal close={() => setModal(null)} />}
    {accessBlock && session.role !== 'Administrator' && <SchoolAccessBlockedModal block={accessBlock} logout={() => setSession(null)} retry={retrySchoolAccess} />}
    {loginDialog && <LoginMessageModal title={loginDialog.title} message={loginDialog.message} close={() => setLoginDialog(null)} />}
    {!online && <OnlineRequiredModal />}
  </main>
}

function LoginScreen({ onLogin, onRequestOtp, onConfirmReset, notify, busy, loginDialog, clearLoginDialog, theme, toggleTheme }: { onLogin: (email: string, password: string) => Promise<void>; onRequestOtp: (email: string) => Promise<boolean>; onConfirmReset: (email: string, otp: string, password: string) => Promise<boolean>; notify: (message: string) => void; busy: boolean; loginDialog: { title: string; message: string } | null; clearLoginDialog: () => void; theme: ThemeMode; toggleTheme: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  useEffect(() => {
    document.documentElement.classList.add('edupro-public-page')
    document.body.classList.add('edupro-public-page')

    const revealTargets = Array.from(document.querySelectorAll<HTMLElement>('.public-section, .public-contact, .public-signin-section, .public-trust-row'))
    revealTargets.forEach((node) => node.classList.add('public-reveal'))

    let observer: IntersectionObserver | null = null
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer?.unobserve(entry.target)
          }
        })
      }, { threshold: 0.1, rootMargin: '0px 0px -70px 0px' })
      revealTargets.forEach((node) => observer?.observe(node))
    } else {
      revealTargets.forEach((node) => node.classList.add('is-visible'))
    }

    return () => {
      observer?.disconnect()
      document.documentElement.classList.remove('edupro-public-page')
      document.body.classList.remove('edupro-public-page')
    }
  }, [])

  const closeMobileNav = () => setMobileNavOpen(false)

  const login = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !password) return notify('Enter email and password')
    await onLogin(email.trim().toLowerCase(), password)
  }

  return <main className="login-screen public-site">
    <header className="public-nav">
      <div className="public-nav-inner">
        <a className="public-logo" href="#home" aria-label="EduPro home">
          <span className="brand-mark"><GraduationCap size={21} /></span>
          <span><strong>{PUBLIC_BRAND}</strong><small>Modern Institution Operations Platform</small></span>
        </a>
        <nav className={`public-nav-links${mobileNavOpen ? ' open' : ''}`} aria-label="Homepage navigation">
          <a href="#features" onClick={closeMobileNav}>Features</a>
          <a href="#institutions" onClick={closeMobileNav}>For Institutions</a>
          <a href="#pricing" onClick={closeMobileNav}>Pricing</a>
          <a href="#why-edupro" onClick={closeMobileNav}>Resources</a>
          <a href="#contact" onClick={closeMobileNav}>Contact</a>
        </nav>
        <div className="public-nav-actions">
          <button className="public-nav-menu" type="button" onClick={() => setMobileNavOpen((open) => !open)} aria-label="Toggle homepage menu" aria-expanded={mobileNavOpen}><Menu size={18} /><span>Menu</span></button>
          <button className="public-nav-theme" type="button" onClick={toggleTheme} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}<span>{theme === 'dark' ? 'Light' : 'Dark'} mode</span></button>
          <a className="public-signin-link" href="#signin" onClick={closeMobileNav}>Sign in</a>
        </div>
      </div>
    </header>

    <section className="public-hero" id="home">
      <div className="public-hero-copy">
        <span className="public-kicker"><Sparkles size={15} /> One workspace for everyday institution operations</span>
        <h1>Smarter institution management for <em>modern campuses.</em></h1>
        <p>EduPro helps schools, colleges, institutes and tuition centres manage students, teachers, attendance, fees, academics, communication and reports — all in one simple workspace.</p>
        <div className="public-hero-actions">
          <a className="public-button primary" href="#contact">Book Free Demo <span>→</span></a>
          <a className="public-button secondary" href="#features">Explore Features</a>
        </div>
        <div className="public-feature-strip" aria-label="EduPro feature highlights">
          <span><Users size={18} /><b>Students & staff</b><small>Manage with ease</small></span>
          <span><CalendarCheck size={18} /><b>Attendance</b><small>Track in real time</small></span>
          <span><WalletCards size={18} /><b>Fees & receipts</b><small>Simple and secure</small></span>
          <span><BookOpen size={18} /><b>Academics</b><small>Classes, exams, results</small></span>
          <span><Bell size={18} /><b>Notices</b><small>Keep everyone informed</small></span>
          <span><BarChart3 size={18} /><b>Reports & analytics</b><small>Insights for decisions</small></span>
        </div>
      </div>

      <div className="public-product-stage" aria-label="EduPro dashboard preview illustration">
        <div className="public-campus-art" aria-hidden="true">
          <div className="campus-sun"></div><div className="campus-tree tree-one"></div><div className="campus-tree tree-two"></div><div className="campus-building"><span></span><i></i><b></b></div>
        </div>
        <div className="public-dashboard-mock">
          <aside><div className="mock-logo"><GraduationCap size={16} /> EduPro</div><b>Dashboard</b><span>Students</span><span>Teachers</span><span>Attendance</span><span>Fees</span><span>Academics</span><span>Notices</span><span>Reports</span></aside>
          <div className="mock-main"><small>Good morning,</small><h3>Here&apos;s what&apos;s happening today.</h3><div className="mock-metrics"><span><small>Students</small><b>1,248</b><em>+12%</em></span><span><small>Teachers</small><b>86</b><em>+4%</em></span><span><small>Fees Collected</small><b>₹12.4L</b><em>+18%</em></span><span><small>Attendance</small><b>92%</b><em>+2%</em></span></div><div className="mock-lower"><div><b>Attendance overview</b><div className="mock-bars"><i></i><i></i><i></i><i></i><i></i><i></i></div></div><div><b>Recent notices</b><p>Holiday notice</p><p>Exam schedule</p><p>Fee reminder</p></div></div></div>
        </div>
        <span className="public-floating-card float-students"><Users size={17} /><span><b>1,248</b><small>Students</small></span></span>
        <span className="public-floating-card float-attendance"><CalendarCheck size={17} /><span><b>92%</b><small>Attendance</small></span></span>
        <span className="public-floating-card float-fees"><WalletCards size={17} /><span><b>₹12.4L</b><small>Fees collected</small></span></span>
        <span className="public-doodle doodle-one">Education runs<br/>better together ↘</span>
        <span className="public-doodle doodle-two">Simple tools.<br/>Stronger institutions.</span>
      </div>

      <div className="public-trust-row">
        <span><Users size={21} /><b>100+</b><small>institutions can grow with EduPro</small></span>
        <span><ShieldCheck size={21} /><b>All-in-one</b><small>operations platform</small></span>
        <span><Users size={21} /><b>Role-based access</b><small>for every team member</small></span>
        <span><Activity size={21} /><b>Desktop + tablet + mobile</b><small>built for everyday work</small></span>
      </div>
    </section>

    <section className="public-section public-features" id="features">
      <div className="public-section-heading"><span>EVERYDAY OPERATIONS</span><h2>Everything your institution needs, in one place.</h2><p>Give administrators and teachers one clear workspace instead of switching between registers, spreadsheets, paper files and disconnected tools.</p></div>
      <div className="public-feature-grid">
        <article><div><Users size={22} /></div><h3>Students & staff</h3><p>Keep student, teacher and institution records organized and accessible.</p></article>
        <article><div><CalendarCheck size={22} /></div><h3>Attendance</h3><p>Mark daily attendance quickly and see completion across groups.</p></article>
        <article><div><WalletCards size={22} /></div><h3>Fees & receipts</h3><p>Track collections, pending dues, follow-ups and payment history.</p></article>
        <article><div><BookOpen size={22} /></div><h3>Academics & exams</h3><p>Manage subjects, exams, marks and learning records from one place.</p></article>
        <article><div><Bell size={22} /></div><h3>Notices & communication</h3><p>Keep teams informed with clear notices and institution updates.</p></article>
        <article><div><BarChart3 size={22} /></div><h3>Reports & audit</h3><p>Turn everyday records into useful operational insights and history.</p></article>
      </div>
    </section>

    <section className="public-section public-institutions" id="institutions">
      <div className="public-section-heading"><span>MADE FOR EDUCATION TEAMS</span><h2>One platform. Different institution sizes.</h2><p>Start with the workflows you need today and keep the experience simple as your institution grows.</p></div>
      <div className="institution-cards">
        <article><GraduationCap size={26} /><h3>Schools</h3><p>Bring student records, attendance, fees, academics and notices into one connected workspace.</p><b>Primary · Secondary · Higher secondary</b></article>
        <article><BookOpen size={26} /><h3>Colleges & institutes</h3><p>Keep academic and administrative teams aligned around consistent records and reporting.</p><b>Structured operations · Better visibility</b></article>
        <article><Users size={26} /><h3>Coaching & tuition centres</h3><p>Manage batches, students, attendance and fee follow-ups without unnecessary complexity.</p><b>Fast setup · Easy everyday use</b></article>
      </div>
    </section>

    <section className="public-section public-why" id="why-edupro">
      <div className="public-why-copy"><span>WHY EDUPRO</span><h2>Less administration. More education.</h2><p>EduPro is designed to make routine institution work easier to see, easier to complete and easier to follow up — while keeping access separated by role.</p><div className="why-checks"><span><ShieldCheck size={18} /><b>Role-based workspace access</b></span><span><Activity size={18} /><b>Clear operational dashboards</b></span><span><CalendarCheck size={18} /><b>Action-focused daily workflows</b></span><span><BarChart3 size={18} /><b>Reports from connected records</b></span></div></div>
      <div className="public-why-visual"><div className="why-card"><small>TODAY</small><b>What needs attention?</b><span>Attendance pending <em>3 groups</em></span><span>Fee follow-ups <em>5 due</em></span><span>Marks entry <em>6 students</em></span><span>Notices <em>2 new</em></span></div><div className="why-orbit"><Sparkles size={24} /><b>Simpler operations.</b><span>Brighter futures.</span></div></div>
    </section>

    <section className="public-section public-pricing" id="pricing">
      <div className="public-section-heading"><span>SIMPLE PLANS</span><h2>Pricing for every institution size.</h2><p>Choose a plan based on your student strength. Every plan includes a <b>14-day free trial</b>.</p></div>
      <div className="pricing-grid">
        <article className="pricing-card starter"><div className="pricing-tag">STARTER · UP TO 100 STUDENTS</div><div className="price-was">₹799/month</div><div className="price-now"><strong>₹599</strong><span>/month</span></div><div className="price-save">Save ₹200/month</div><div className="billing-options"><span><b>₹3,299</b> half-yearly</span><span><b>₹5,999</b> yearly</span></div><small>Great for smaller institutions starting their digital journey.</small></article>
        <article className="pricing-card growth"><div className="pricing-popular">BEST VALUE</div><div className="pricing-tag">GROWTH · UP TO 200 STUDENTS</div><div className="price-was">₹1,199/month</div><div className="price-now"><strong>₹899</strong><span>/month</span></div><div className="price-save">Save ₹300/month</div><div className="billing-options"><span><b>₹4,999</b> half-yearly</span><span><b>₹8,999</b> yearly</span></div><small>For growing institutions that need more capacity without more complexity.</small></article>
        <article className="pricing-card pro"><div className="pricing-tag">PRO · UP TO 400 STUDENTS</div><div className="price-was">₹1,799/month</div><div className="price-now"><strong>₹1,399</strong><span>/month</span></div><div className="price-save">Save ₹400/month</div><div className="billing-options"><span><b>₹7,799</b> half-yearly</span><span><b>₹13,999</b> yearly</span></div><small>Built for larger institutions that need a broader operational workspace.</small></article>
      </div>
      <div className="trial-banner"><div><Sparkles size={26} /><span><b>14-Day Free Trial</b><small>Explore EduPro with your team before choosing a plan.</small></span></div><a className="public-button primary" href="#contact">Book a free demo →</a></div>
    </section>

    <section className="public-section public-signin-section" id="signin">
      <div className="signin-intro"><span>EXISTING EDUPRO USER?</span><h2>Your workspace is one sign-in away.</h2><p>Use the account created for your Administrator, Institution Admin or Teacher role. Your existing application, permissions and workflows remain exactly the same after login.</p><div className="signin-points"><span><ShieldCheck size={18} /> Secure workspace access</span><span><Users size={18} /> Role-aware experience</span><span><Activity size={18} /> Connected live records</span></div></div>
      <section className="login-card public-login-card">
        <div className="login-mini-brand"><div className="brand-mark"><GraduationCap size={18} /></div><div><b>{PUBLIC_BRAND}</b><span>Secure workspace access</span></div></div>
        <p className="eyebrow">WELCOME BACK</p><h2>Sign in to your workspace.</h2><p className="sub">Use your EduPro account credentials to continue.</p>
        <form className="login-form" onSubmit={login}><label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="username" inputMode="email" placeholder="you@institution.com" required /></label><label>Password<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" placeholder="Enter your password" required /></label><button className="button primary wide" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form>
        <button className="text-button" type="button" onClick={() => setResetOpen(true)}>Forgot password?</button>
        <p className="login-support-note">Need help signing in? WhatsApp the <b>EduPro Team</b> at <a href="https://wa.me/917653010627" target="_blank" rel="noreferrer">7653010627</a>.</p>
        <p className="login-legal">By signing in, you acknowledge {PUBLIC_BRAND}&apos;s <button type="button" onClick={() => setPrivacyOpen(true)}>Privacy Policy & Service Terms</button>.</p>
      </section>
    </section>

    <section className="public-contact" id="contact">
      <div><span>READY TO SEE EDUPRO?</span><h2>Book a free product demo.</h2><p>Tell us about your institution and we&apos;ll show you how EduPro can fit your everyday operations.</p></div>
      <div className="contact-actions"><a className="public-button primary" href="https://wa.me/917653010627?text=Hi%20EduPro%2C%20I%20would%20like%20to%20book%20a%20free%20product%20demo." target="_blank" rel="noreferrer">WhatsApp 7653010627 →</a><a className="public-button secondary" href="mailto:app.edupro@gmail.com">app.edupro@gmail.com</a></div>
    </section>

    <footer className="public-footer"><div className="public-logo footer-logo"><span className="brand-mark"><GraduationCap size={18} /></span><span><strong>{PUBLIC_BRAND}</strong><small>Modern Institution Operations Platform</small></span></div><p>Students · Staff · Attendance · Fees · Academics · Notices · Reports</p><div><button type="button" onClick={() => setPrivacyOpen(true)}>Privacy & Terms</button><a href="#signin">Sign in</a></div></footer>

    {resetOpen && <ResetPasswordModal close={() => setResetOpen(false)} requestOtp={onRequestOtp} reset={async (resetEmail, otp, nextPassword) => { const ok = await onConfirmReset(resetEmail, otp, nextPassword); if (ok) setResetOpen(false); return ok }} />}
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
      <div className="metrics"><Metric label="Registered institutions" value={String(db.schools.length).padStart(2, '0')} delta={`${activeCount} active`} icon={GraduationCap} tone="indigo" /><Metric label="Payments received" value={money(totalRevenue)} delta={`${money(yearRevenue)} in ${currentYear}`} icon={WalletCards} tone="green" /><Metric label="Renewal revenue" value={money(renewalRevenue)} delta={`${money(onboardingRevenue)} onboarding`} icon={BarChart3} tone="amber" /><Metric label="Payment / renewal due" value={String(paymentRequired).padStart(2, '0')} delta="Onboarding or subscription access" icon={ShieldCheck} tone="rose" /></div>
      <div className="analytics-grid admin-analytics"><section className="panel"><Head title="Platform revenue · last 12 months" /><SimpleBarChart data={monthlyRevenue} valueFormatter={money} emptyText="Record onboarding or renewal payments to see platform revenue here." /></section><section className="panel"><Head title="Revenue mix" /><DonutChart segments={[{ label: 'Onboarding', value: onboardingRevenue, tone: 'indigo' }, { label: 'Renewals', value: renewalRevenue, tone: 'green' }]} centerLabel={money(totalRevenue)} centerSub="received" /></section></div>
      <div className="grid-two"><section className="panel"><Head title="Institution network" action="Manage institutions" click={() => setActive('Schools')} />{db.schools.map((item) => <div className="performer" key={item.id}><div className="avatar avatar-indigo">{initials(item.name)}</div><div><b>{item.name}</b><small>{item.city} · {item.adminEmail}</small></div><strong>{money(item.subscriptionPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))}<small>{item.studentCount || 0} students · received</small></strong></div>)}{!db.schools.length && <p className="empty-inline">No institutions registered yet.</p>}</section><section className="panel"><Head title="Institution access status" /><DonutChart segments={accessSegments} centerLabel={String(db.schools.length)} centerSub="institutions" /></section></div>
      <div className="grid-two lower"><section className="panel quick"><Head title="Administrator actions" /><div className="quick-grid"><Quick icon={GraduationCap} label="Register institution" tone="indigo" click={() => setActive('Schools')} /><Quick icon={Search} label="Find institution" tone="green" click={() => setActive('Schools')} /><Quick icon={ShieldCheck} label="Institution access" tone="amber" click={() => setActive('Schools')} /><Quick icon={FileText} label="Onboarding" tone="rose" click={() => setActive('Schools')} /></div><p className="tip"><Sparkles size={16} /><span><b>Live billing analytics</b> — totals are calculated directly from every onboarding and renewal payment recorded in Institutions → Billing.</span></p></section><section className="panel"><Head title="Platform footprint" /><div className="summary-list"><SummaryLine label="Students across institutions" value={String(studentCount)} /><SummaryLine label="Teachers across institutions" value={String(teacherCount)} /><SummaryLine label="Onboarding received" value={money(onboardingRevenue)} /><SummaryLine label="Renewals received" value={money(renewalRevenue)} /></div></section></div>
      <SystemHealthPanel />
    </>
  }

  if (!school || !data) return <EmptyState title="Institution data unavailable" text="Sign in again to select an institution workspace." />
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
        { label: 'Students visible', value: String(activeStudents.length), delta: 'Live institution records', icon: Users, tone: 'amber' },
        { label: 'Pending actions', value: String(data.notifications.filter((item) => !item.read).length).padStart(2, '0'), delta: 'Needs your attention', icon: Activity, tone: 'rose' },
      ]
    : [
        { label: 'Total students', value: String(activeStudents.length).padStart(3, '0'), delta: `${data.teachers.filter((item) => item.status === 'Active').length} active teachers`, icon: Users, tone: 'indigo' },
        { label: 'Attendance today', value: `${attendancePct}%`, delta: `${present} present · ${absent} absent`, icon: CalendarCheck, tone: 'green' },
        { label: 'Fees collected', value: money(collected), delta: `${due.length} installments need attention`, icon: WalletCards, tone: 'amber' },
        { label: 'Data mode', value: 'LIVE', delta: 'Server-confirmed saves only', icon: Wifi, tone: 'rose' },
      ]
  return <><div className="metrics">{metrics.map((metric) => <Metric key={metric.label} {...metric} />)}</div><div className="grid-two"><section className="panel"><Head title="Attendance overview" action="Open attendance" click={() => setActive('Attendance')} /><div className="chart-top"><div><strong>{attendancePct}%</strong><span>Today&apos;s attendance</span></div><small>● Present　<span>●</span> Absent</small></div><div className="summary-bars"><SummaryBar label="Present" value={present} total={Math.max(records.length, activeStudents.length)} tone="green" /><SummaryBar label="Absent" value={absent} total={Math.max(records.length, activeStudents.length)} tone="rose" /><SummaryBar label="Late / Leave" value={records.filter((item) => item === 'Late' || item === 'Leave').length} total={Math.max(records.length, activeStudents.length)} tone="amber" /></div></section><section className="panel quick"><Head title="Quick actions" /><div className="quick-grid"><Quick icon={Users} label="Students" tone="indigo" click={() => setActive('Students')} /><Quick icon={CalendarCheck} label="Mark attendance" tone="green" click={() => setActive('Attendance')} /><Quick icon={FileText} label="Reports" tone="amber" click={() => setActive('Reports')} />{session.role === 'School Admin' && <Quick icon={Upload} label="Bulk import" tone="green" click={() => setActive('Students')} />}{session.role === 'School Admin' && <Quick icon={Activity} label="Analytics" tone="indigo" click={() => setActive('Analytics')} />}{session.role === 'School Admin' ? <Quick icon={WalletCards} label="Record fee" tone="rose" click={() => setActive('Fees')} /> : <Quick icon={BookOpen} label="Enter marks" tone="rose" click={() => setActive('Academics')} />}</div><p className="tip"><Sparkles size={16} /><span><b>Smart suggestion</b> — {session.role === 'School Admin' ? `${due.length} fee installments need follow-up.` : `${data.exams.filter((exam) => exam.status === 'Published').length} exams are available for marks entry.`}</span></p></section></div><div className="grid-two lower"><section className="panel"><Head title={session.role === 'School Admin' ? 'Recent payments' : 'Recent students'} action="View all" click={() => setActive(session.role === 'School Admin' ? 'Fees' : 'Students')} />{session.role === 'School Admin' ? data.payments.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 4).map((payment) => <Person key={payment.id} name={studentName(data, payment.studentId)} sub={`${payment.installmentLabel} · ${money(payment.amount)}`} />) : activeStudents.slice(0, 4).map((student) => <Person key={student.id} name={student.name} sub={`${classKey(student)} · ${student.admissionNo}`} />)}</section><section className="panel"><Head title="Recent activity" action={session.role === 'School Admin' ? 'View audit' : 'View history'} click={() => setActive(session.role === 'School Admin' ? 'Audit' : 'History')} />{data.audit.slice(0, 4).map((item) => <div className="activity" key={item.id}><div className="activity-dot" /><div><b>{item.action}</b><span>{item.user} · {timeAgo(item.time)}</span></div></div>)}{!data.audit.length && <p className="empty-inline">No activity recorded yet.</p>}</section></div></>
}


function AdministratorAnalyticsModule({ db, notify }: { db: EduFlowDB; notify: Notify }) {
  const [analytics, setAnalytics] = useState<PlatformAnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'All' | 'Current' | 'Pending' | 'Due soon'>('All')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const result = await api.platformAnalytics()
      setAnalytics(result)
      setSelectedId((current) => current && result.schools.some((school) => school.id === current) ? current : (result.schools[0]?.id || ''))
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to load Administrator analytics')
    } finally { setLoading(false) }
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const schools = analytics?.schools || []
  const visibleSchools = schools.filter((school) => {
    const matchesQuery = !query.trim() || `${school.name} ${school.code} ${school.city}`.toLowerCase().includes(query.trim().toLowerCase())
    const matchesFilter = filter === 'All'
      || (filter === 'Current' && ['Current'].includes(school.billing.status))
      || (filter === 'Pending' && school.billing.pending)
      || (filter === 'Due soon' && school.billing.status === 'Renewal due soon')
    return matchesQuery && matchesFilter
  })
  const selected = schools.find((school) => school.id === selectedId) || schools[0]
  const platformPayments = db.schools.flatMap((school) => school.subscriptionPayments.map((payment) => ({ ...payment, schoolId: school.id })))
  const revenueTrend = rollingMonthBuckets(12).map((month) => ({ label: month.label, value: platformPayments.filter((payment) => String(payment.paidAt || '').slice(0, 7) === month.key).reduce((sum, payment) => sum + Number(payment.amount || 0), 0) }))
  const summary = analytics?.summary || { totalSchools: 0, schoolsWithPayments: 0, currentSchools: 0, pendingSchools: 0, totalRevenue: 0, pendingAmount: 0 }

  return <div className="module"><ModuleHero icon={Activity} eyebrow="Administrator business intelligence" title="Platform Analytics" text="See which institutions have paid, which institutions need onboarding or renewal follow-up, and review aggregate performance for any registered institution without exposing individual student records." />
    <div className="metrics"><Metric label="Institutions with payment" value={String(summary.schoolsWithPayments).padStart(2, '0')} delta={`${summary.totalSchools} registered`} icon={WalletCards} tone="green" /><Metric label="Billing current" value={String(summary.currentSchools).padStart(2, '0')} delta="Current or renewal due soon" icon={ShieldCheck} tone="indigo" /><Metric label="Payment pending" value={String(summary.pendingSchools).padStart(2, '0')} delta={`${money(summary.pendingAmount)} expected`} icon={Activity} tone="rose" /><Metric label="Platform revenue" value={money(summary.totalRevenue)} delta="Onboarding + subscriptions" icon={BarChart3} tone="amber" /></div>
    <div className="analytics-grid admin-analytics"><section className="panel"><Head title="Platform revenue · last 12 months" /><SimpleBarChart data={revenueTrend} valueFormatter={money} emptyText="Recorded institution subscription payments will appear here." /></section><section className="panel"><Head title="Billing health" /><DonutChart segments={[{ label: 'Current', value: summary.currentSchools, tone: 'green' }, { label: 'Pending', value: summary.pendingSchools, tone: 'rose' }, { label: 'Other / suspended', value: Math.max(0, summary.totalSchools - summary.currentSchools - summary.pendingSchools), tone: 'amber' }]} centerLabel={String(summary.totalSchools)} centerSub="institutions" /></section></div>
    <section className="panel"><div className="panel-head"><div><h2>Institution billing status</h2><p className="panel-sub">Use this list for onboarding collection, renewal follow-up and payment verification.</p></div><button className="button secondary" type="button" disabled={loading} onClick={load}><RefreshCw size={15} />{loading ? 'Refreshing…' : 'Refresh'}</button></div><div className="admin-analytics-tools"><input placeholder="Search institution, code or city" value={query} onChange={(event) => setQuery(event.target.value)} /><select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}><option>All</option><option>Current</option><option>Pending</option><option>Due soon</option></select></div><div className="table-scroll"><table><thead><tr><th>Institution</th><th>Billing status</th><th>Total paid</th><th>Pending / next fee</th><th>Latest payment</th><th>Access until</th><th>Performance</th></tr></thead><tbody>{visibleSchools.map((school) => <tr key={school.id} className={selected?.id === school.id ? 'analytics-selected-row' : ''}><td><button className="school-analytics-link" type="button" onClick={() => setSelectedId(school.id)}><b>{school.name}</b><small>{school.code} · {school.city}</small></button></td><td><Status value={school.billing.status} /><small className="table-sub">{school.billing.reason}</small></td><td><b>{money(school.billing.paidTotal)}</b><small className="table-sub">{school.subscriptionPlan} · {school.subscriptionCycle}</small></td><td>{school.billing.pendingAmount > 0 ? money(school.billing.pendingAmount) : '—'}<small className="table-sub">{school.billing.pending ? 'Collection required' : school.billing.status === 'Renewal due soon' ? 'Upcoming renewal' : 'No overdue amount'}</small></td><td>{school.billing.latestPayment ? money(school.billing.latestPayment.amount) : 'No payment'}<small className="table-sub">{school.billing.latestPayment ? `${formatDate(school.billing.latestPayment.paidAt)} · ${school.billing.latestPayment.type}` : '—'}</small></td><td>{school.accessEndsAt ? formatDate(school.accessEndsAt) : 'Not set'}<small className="table-sub">{school.billing.daysToExpiry === null ? '—' : school.billing.daysToExpiry >= 0 ? `${school.billing.daysToExpiry} days left` : `${Math.abs(school.billing.daysToExpiry)} days overdue`}</small></td><td><button className="button secondary compact-button" type="button" onClick={() => setSelectedId(school.id)}>View institution</button></td></tr>)}</tbody></table></div>{!visibleSchools.length && <EmptyState title="No institutions match this view" text="Try a different billing filter or institution search." />}</section>
    {selected && <AdministratorSchoolPerformance school={selected} />}
  </div>
}

function AdministratorSchoolPerformance({ school }: { school: PlatformAnalyticsSchool }) {
  const [monthKey, setMonthKey] = useState(school.performance.monthly.find((month) => month.key === new Date().toISOString().slice(0, 7))?.key || school.performance.monthly[0]?.key || '')
  useEffect(() => { setMonthKey(school.performance.monthly.find((month) => month.key === new Date().toISOString().slice(0, 7))?.key || school.performance.monthly[0]?.key || '') }, [school.id, school.performance.academicYear])
  const selectedMonth = school.performance.monthly.find((month) => month.key === monthKey) || school.performance.monthly[0]
  return <section className="panel administrator-school-performance"><div className="panel-head"><div><small className="eyebrow">INSTITUTION PERFORMANCE</small><h2>{school.name}</h2><p className="panel-sub">Aggregate operational indicators for {school.performance.academicYear}. No individual student records are exposed in this Administrator view.</p></div><label className="analytics-month-picker">Month<select value={monthKey} onChange={(event) => setMonthKey(event.target.value)}>{school.performance.monthly.map((month) => <option key={month.key} value={month.key}>{month.label} · {month.key}</option>)}</select></label></div>
    <div className="mini-metrics admin-performance-metrics"><MiniMetric label="Active students" value={String(school.performance.students)} /><MiniMetric label="Active teachers" value={String(school.performance.teachers)} /><MiniMetric label="Attendance" value={`${school.performance.attendancePct}%`} /><MiniMetric label="Academic average" value={`${school.performance.academicAverage}%`} /><MiniMetric label="Student fees collected" value={money(school.performance.feeCollected)} /></div>
    {selectedMonth && <div className="monthly-snapshot"><div><span>{selectedMonth.label} attendance</span><b>{selectedMonth.attendance}%</b></div><div><span>{selectedMonth.label} academic average</span><b>{selectedMonth.academicAverage}%</b></div><div><span>{selectedMonth.label} fee collection</span><b>{money(selectedMonth.feeCollected)}</b></div><div><span>{selectedMonth.label} admissions</span><b>{selectedMonth.admissions}</b></div></div>}
    <div className="analytics-grid"><section><Head title="Monthly attendance" /><SimpleBarChart data={school.performance.monthly.map((month) => ({ label: month.label, value: month.attendance }))} valueFormatter={(value) => `${value}%`} maxValue={100} emptyText="No attendance data for this academic year." /></section><section><Head title="Monthly student fee collection" /><SimpleBarChart data={school.performance.monthly.map((month) => ({ label: month.label, value: month.feeCollected }))} valueFormatter={money} emptyText="No student fee payments for this academic year." /></section></div>
    <div className="analytics-grid"><section><Head title="Monthly academic activity" /><SimpleBarChart data={school.performance.monthly.map((month) => ({ label: month.label, value: month.academicAverage }))} valueFormatter={(value) => `${value}%`} maxValue={100} emptyText="No result updates for these months." /></section><section><Head title="Monthly admissions" /><SimpleBarChart data={school.performance.monthly.map((month) => ({ label: month.label, value: month.admissions }))} valueFormatter={(value) => String(value)} emptyText="No admissions recorded in this academic year." /></section></div>
  </section>
}


function SubscriptionRenewalBanner({ school, supportPhone }: { school: School; supportPhone: string }) {
  if (!school.accessEndsAt || !schoolAccessStatus(school).allowed) return null
  const end = new Date(`${school.accessEndsAt}T23:59:59`)
  const today = new Date()
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate())
  const days = Math.round((endDay.getTime() - dayStart.getTime()) / 86400000)
  if (days < 0 || days > 30) return null
  const milestone = [30, 15, 7, 1].includes(days)
  const phone = String(supportPhone || DEFAULT_SUPPORT_PHONE).replace(/\D/g, '')
  const message = days === 0 ? 'Subscription expires today' : `Subscription expires in ${days} day${days === 1 ? '' : 's'}`
  const renewalText = `Hello EduPro Team, we want to renew ${school.name}. Current access ends on ${school.accessEndsAt}.`
  return <div className={`renewal-banner ${milestone ? 'milestone' : ''}`}><div><ShieldCheck size={18} /><span><b>{message}</b><small>Access ends {formatDate(school.accessEndsAt)}. Renewal reminders are scheduled at 30, 15, 7 and 1 day before expiry.</small></span></div><button className="button primary" type="button" onClick={() => window.open(`https://wa.me/${phone}?text=${encodeURIComponent(renewalText)}`, '_blank')}>Renew now</button></div>
}

function SystemHealthPanel() {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.systemStats>> | null>(null)
  const [failed, setFailed] = useState(false)
  const load = async () => {
    try { setStats(await api.systemStats()); setFailed(false) } catch { setFailed(true) }
  }
  useEffect(() => { load(); const timer = window.setInterval(load, 60000); return () => window.clearInterval(timer) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <section className="panel system-health-panel"><Head title="Production monitoring" action="Refresh" click={load} />{stats ? <><div className="health-grid"><div><span>MongoDB</span><Status value={stats.mongo.connected ? 'Connected' : 'Offline'} /></div><div><span>Redis</span><Status value={!stats.redis.configured ? 'Optional' : stats.redis.connected ? 'Connected' : 'Fallback'} /></div><div><span>Email / OTP</span><Status value={stats.email.configured ? 'Configured' : 'Setup required'} /></div><div><span>Error alerts</span><Status value={stats.monitoring.configured ? 'Configured' : 'Setup required'} /></div></div><div className="monitoring-events"><b>Recent operational alerts</b>{stats.monitoring.recent.slice(0, 4).map((item) => <div className="history-item" key={item.id}><span>{new Date(item.at).toLocaleString('en-IN')}</span><strong>{item.level.toUpperCase()}</strong><small>{item.message}</small></div>)}{!stats.monitoring.recent.length && <p className="empty-inline">No operational alerts recorded in this process.</p>}</div></> : <p className="empty-inline">{failed ? 'Unable to load monitoring status.' : 'Loading system health…'}</p>}</section>
}


function welcomeCertificatePdfInput(school: School, administrator?: EduFlowDB['administrator']): BrandedPdfInput {
  const registered = school.registeredAt ? new Date(school.registeredAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) : new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' })
  return {
    branding: platformBranding(administrator),
    eyebrow: 'WELCOME TO EDUPRO',
    title: 'Welcome Certificate',
    subtitle: 'Official onboarding acknowledgement',
    details: [
      { label: 'Institution', value: school.name },
      { label: 'Institution code', value: school.code },
      { label: 'Institution type', value: school.institutionType || 'School' },
      { label: 'Registered on', value: registered },
      { label: 'Institution administrator', value: school.adminName },
      { label: 'Administrator email', value: school.adminEmail },
      { label: 'Plan', value: `${school.subscriptionPlan} · ${school.subscriptionCycle}` },
      { label: 'Student capacity', value: `${school.studentLimit || 0} students` },
    ],
    highlight: { label: 'EduPro workspace registered for', value: school.name, subtext: 'Your institution has been successfully added to the EduPro platform.' },
    note: 'This welcome certificate acknowledges creation of the institution workspace. Service activation and subscription validity remain subject to the recorded payment and access dates in EduPro.',
    footer: `EduPro onboarding certificate · ${school.code}`,
  }
}

function platformPaymentReceiptPdfInput(school: School, payment: SubscriptionPayment, administrator?: EduFlowDB['administrator']): BrandedPdfInput {
  const receiptId = `EDP-${school.code}-${payment.id.slice(-6).toUpperCase()}`
  return {
    branding: platformBranding(administrator),
    eyebrow: 'EDUPRO PAYMENT ACKNOWLEDGEMENT',
    title: 'Subscription Payment Receipt',
    subtitle: receiptId,
    details: [
      { label: 'Institution', value: school.name },
      { label: 'Institution code', value: school.code },
      { label: 'Payment type', value: payment.type },
      { label: 'Payment date', value: formatDate(payment.paidAt) },
      { label: 'Payment method', value: payment.method || 'Manual' },
      { label: 'Reference', value: payment.reference || '—' },
      { label: 'Plan', value: `${school.subscriptionPlan} · ${school.subscriptionCycle}` },
      { label: 'Student capacity', value: `${school.studentLimit || 0} students` },
      { label: 'Access from', value: payment.accessFrom ? formatDate(payment.accessFrom) : '—' },
      { label: 'Access until', value: payment.accessUntil ? formatDate(payment.accessUntil) : '—' },
    ],
    highlight: { label: 'Amount received', value: money(payment.amount), subtext: payment.notes || `${payment.type} payment received by EduPro.` },
    note: 'This receipt records the payment entered in EduPro Administration. Keep the payment reference together with your bank/UPI/cash record for reconciliation.',
    footer: `EduPro payment receipt · ${receiptId}`,
  }
}

async function downloadWelcomeCertificate(school: School, administrator?: EduFlowDB['administrator']) {
  await downloadBrandedPdf(`EduPro-Welcome-${school.code}.pdf`, welcomeCertificatePdfInput(school, administrator))
}

async function downloadPlatformPaymentReceipt(school: School, payment: SubscriptionPayment, administrator?: EduFlowDB['administrator']) {
  await downloadBrandedPdf(`EduPro-Receipt-${school.code}-${payment.id.slice(-6)}.pdf`, platformPaymentReceiptPdfInput(school, payment, administrator))
}

function SalesCrmModule({ db, commit, notify }: { db: EduFlowDB; commit: Commit; notify: Notify }) {
  const leads = db.salesLeads || []
  const [query, setQuery] = useState('')
  const [stageFilter, setStageFilter] = useState<'ALL' | SalesStage>('ALL')
  const [editing, setEditing] = useState<SalesLead | 'new' | null>(null)
  const filtered = leads.filter((lead) => {
    const matchesQuery = `${lead.schoolName} ${lead.contactPerson} ${lead.phone} ${lead.email} ${lead.city} ${lead.notes}`.toLowerCase().includes(query.toLowerCase())
    return matchesQuery && (stageFilter === 'ALL' || lead.stage === stageFilter)
  })
  const won = leads.filter((lead) => lead.stage === 'WON').length
  const activePipeline = leads.filter((lead) => !['WON', 'LOST'].includes(lead.stage)).length
  const trialDemo = leads.filter((lead) => ['DEMO COMPLETED', 'TRIAL', 'FOLLOW-UP'].includes(lead.stage)).length
  const followUps = leads.filter((lead) => lead.nextFollowUp && new Date(`${lead.nextFollowUp}T23:59:59`).getTime() >= Date.now() - 86400000).length
  const lossCounts = SALES_LOST_REASONS.map((reason) => ({ reason, count: leads.filter((lead) => lead.stage === 'LOST' && lead.lostReason === reason).length })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count)

  const saveLead = async (lead: SalesLead) => {
    if (lead.stage === 'LOST' && !lead.lostReason) return notify('Choose a lost-sale reason before saving')
    const saved = await commit((next) => {
      next.salesLeads ||= []
      const index = next.salesLeads.findIndex((item) => item.id === lead.id)
      if (index >= 0) next.salesLeads[index] = lead
      else next.salesLeads.push(lead)
    })
    if (saved) { setEditing(null); notify('Sales lead saved') }
  }

  const updateStage = async (lead: SalesLead, stage: SalesStage) => {
    if (stage === 'LOST' && !lead.lostReason) return setEditing({ ...lead, stage: 'LOST', updatedAt: Date.now() })
    const saved = await commit((next) => {
      const target = (next.salesLeads || []).find((item) => item.id === lead.id)
      if (!target) return
      target.stage = stage
      if (stage !== 'LOST') target.lostReason = ''
      target.updatedAt = Date.now()
    })
    if (saved) notify(`Lead moved to ${stage}`)
  }

  const removeLead = async (lead: SalesLead) => {
    if (!window.confirm(`Delete sales lead for ${lead.schoolName}?`)) return
    const saved = await commit((next) => { next.salesLeads = (next.salesLeads || []).filter((item) => item.id !== lead.id) })
    if (saved) notify('Sales lead deleted')
  }

  return <div className="module sales-crm-module">
    <ModuleHero icon={Activity} eyebrow="Administrator sales workspace" title="Institution Sales CRM" text="Track every prospect from first contact through demo, trial, win, loss and renewal. Record why deals are lost so product decisions come from real institution conversations." />
    <div className="module-stats"><Stat value={String(activePipeline)} label="Active pipeline" /><Stat value={String(trialDemo)} label="Demo / trial / follow-up" /><Stat value={String(won)} label="Institutions won" /><Stat value={String(followUps)} label="Scheduled follow-ups" /></div>
    <section className="panel">
      <div className="panel-head"><div><h2>Sales pipeline</h2><p className="panel-sub">{leads.length} total prospect{leads.length === 1 ? '' : 's'} tracked</p></div><div className="table-tools"><input placeholder="Search institution, contact, city" value={query} onChange={(event) => setQuery(event.target.value)} /><select value={stageFilter} onChange={(event) => setStageFilter(event.target.value as 'ALL' | SalesStage)}><option value="ALL">All stages</option>{SALES_STAGES.map((stage) => <option key={stage}>{stage}</option>)}</select><button className="button primary" onClick={() => setEditing('new')}><Plus size={15} />Add lead</button></div></div>
      <div className="table-scroll"><table className="sales-table"><thead><tr><th>Institution / contact</th><th>Students</th><th>Stage</th><th>Next follow-up</th><th>Lost reason / notes</th><th>Actions</th></tr></thead><tbody>{filtered.map((lead) => <tr key={lead.id}><td><Person name={lead.schoolName} sub={`${lead.contactPerson || 'Contact not set'}${lead.city ? ` · ${lead.city}` : ''}`} /><small className="table-sub">{lead.phone || lead.email || 'No contact details yet'}</small>{lead.linkedSchoolId && <small className="sales-linked">Registered in EduPro</small>}</td><td>{lead.estimatedStudents || '—'}</td><td><select className="sales-stage-select" value={lead.stage} onChange={(event) => updateStage(lead, event.target.value as SalesStage)}>{SALES_STAGES.map((stage) => <option key={stage}>{stage}</option>)}</select></td><td>{lead.nextFollowUp ? formatDate(lead.nextFollowUp) : '—'}<small className="table-sub">{lead.source || 'Direct visit'}</small></td><td>{lead.stage === 'LOST' ? <b className="sales-lost-reason">{lead.lostReason || 'Reason required'}</b> : <span>{lead.notes ? `${lead.notes.slice(0, 70)}${lead.notes.length > 70 ? '…' : ''}` : '—'}</span>}</td><td><div className="row-actions"><button className="icon-small" title="Edit lead" onClick={() => setEditing(lead)}><Edit3 size={14} /></button><button className="icon-small danger" title="Delete lead" onClick={() => removeLead(lead)}><Trash2 size={14} /></button></div></td></tr>)}</tbody></table></div>
      {!filtered.length && <EmptyState title="No sales leads found" text="Add an institution prospect or change the current search/stage filter." />}
    </section>
    <FounderReceiptBranding db={db} commit={commit} notify={notify} />
    <div className="grid-two lower"><section className="panel"><Head title="Pipeline by stage" /><div className="sales-stage-grid">{SALES_STAGES.map((stage) => <div key={stage}><span>{stage}</span><b>{leads.filter((lead) => lead.stage === stage).length}</b></div>)}</div></section><section className="panel"><Head title="Lost-sale reasons" /><div className="summary-list">{lossCounts.map((item) => <SummaryLine key={item.reason} label={item.reason} value={String(item.count)} />)}{!lossCounts.length && <p className="empty-inline">No lost-sale reasons recorded yet. After real conversations, this panel will show what institutions are asking for.</p>}</div></section></div>
    {editing && <SalesLeadModal existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} save={saveLead} notify={notify} />}
  </div>
}


function FounderReceiptBranding({ db, commit, notify }: { db: EduFlowDB; commit: Commit; notify: Notify }) {
  const [founderName, setFounderName] = useState(db.administrator.founderName || EDUPRO_FOUNDER_NAME || db.administrator.name)
  const [signature, setSignature] = useState(db.administrator.founderSignature || '')
  const [signaturePublicId, setSignaturePublicId] = useState(db.administrator.founderSignaturePublicId || '')
  const [uploading, setUploading] = useState(false)
  const uploadSignature = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return notify('Founder signature must be an image file')
    if (file.size > 5_000_000) return notify('Founder signature must be smaller than 5 MB')
    setUploading(true)
    try {
      const uploaded = await api.uploadFile(file, 'platform/founder-signature')
      setSignature(uploaded.url)
      setSignaturePublicId(uploaded.publicId)
      notify('Founder signature uploaded')
    } catch (error) { notify(error instanceof Error ? error.message : 'Signature upload failed') }
    finally { setUploading(false) }
  }
  const saveBranding = async () => {
    if (!founderName.trim()) return notify('Founder / authorized signatory name is required')
    const saved = await commit((next) => {
      next.administrator.founderName = founderName.trim()
      next.administrator.founderSignature = signature || undefined
      next.administrator.founderSignaturePublicId = signaturePublicId || undefined
    })
    if (saved) notify('EduPro receipt signature settings saved')
  }
  return <section className="panel founder-branding-panel"><div className="panel-head"><div><h2>EduPro receipt signature</h2><p className="panel-sub">Used on institution welcome certificates and Administrator subscription-payment receipts.</p></div><button className="button secondary" type="button" onClick={saveBranding}>Save signature settings</button></div><div className="founder-branding-grid"><div className="branding-upload-card"><div className="branding-preview signature-preview">{signature ? <img src={signature} alt="EduPro founder signature" /> : <Edit3 size={28} />}</div><div><b>Founder signature image</b><span>Upload your actual signature once. It will be printed on EduPro institution payment receipts generated by the Administrator.</span><label className="upload-button"><Upload size={15} />{uploading ? 'Uploading…' : 'Upload signature'}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={(event) => uploadSignature(event.target.files?.[0])} /></label>{signature && <button className="text-button" type="button" onClick={() => { setSignature(''); setSignaturePublicId('') }}>Remove signature</button>}</div></div><Field label="Founder / authorized signatory name"><input value={founderName} onChange={(event) => setFounderName(event.target.value)} placeholder="Your legal name" /></Field></div></section>
}

function SalesLeadModal({ existing, close, save, notify }: { existing?: SalesLead; close: () => void; save: (lead: SalesLead) => Promise<void>; notify: Notify }) {
  const [schoolName, setSchoolName] = useState(existing?.schoolName || '')
  const [contactPerson, setContactPerson] = useState(existing?.contactPerson || '')
  const [phone, setPhone] = useState(existing?.phone || '')
  const [email, setEmail] = useState(existing?.email || '')
  const [city, setCity] = useState(existing?.city || '')
  const [estimatedStudents, setEstimatedStudents] = useState(existing?.estimatedStudents || 0)
  const [stage, setStage] = useState<SalesStage>(existing?.stage || 'LEAD')
  const [lostReason, setLostReason] = useState<SalesLostReason | ''>(existing?.lostReason || '')
  const [nextFollowUp, setNextFollowUp] = useState(existing?.nextFollowUp || '')
  const [source, setSource] = useState(existing?.source || 'Direct visit')
  const [notes, setNotes] = useState(existing?.notes || '')
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!schoolName.trim()) return notify('Institution name is required')
    if (stage === 'LOST' && !lostReason) return notify('Choose why this sale was lost')
    const now = Date.now()
    await save({ id: existing?.id || uid('lead'), schoolName: schoolName.trim(), contactPerson: contactPerson.trim(), phone: phone.trim(), email: email.trim().toLowerCase(), city: city.trim(), estimatedStudents: Math.max(0, estimatedStudents), stage, lostReason: stage === 'LOST' ? lostReason : '', notes: notes.trim(), nextFollowUp, source: source.trim() || 'Direct visit', linkedSchoolId: existing?.linkedSchoolId || '', createdAt: existing?.createdAt || now, updatedAt: now })
  }
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow="EduPro sales" title={existing ? 'Update institution lead' : 'Add institution lead'} close={close} /><div className="form-grid"><Field label="Institution / institution name"><input required value={schoolName} onChange={(event) => setSchoolName(event.target.value)} /></Field><Field label="Contact person / owner"><input value={contactPerson} onChange={(event) => setContactPerson(event.target.value)} /></Field><Field label="Phone"><input value={phone} onChange={(event) => setPhone(event.target.value)} /></Field><Field label="Email"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label="City / area"><input value={city} onChange={(event) => setCity(event.target.value)} /></Field><Field label="Estimated students"><input type="number" min="0" value={estimatedStudents || ''} onChange={(event) => setEstimatedStudents(Number(event.target.value))} /></Field><Field label="Sales stage"><select value={stage} onChange={(event) => { const value = event.target.value as SalesStage; setStage(value); if (value !== 'LOST') setLostReason('') }}>{SALES_STAGES.map((item) => <option key={item}>{item}</option>)}</select></Field>{stage === 'LOST' && <Field label="Lost-sale reason"><select required value={lostReason} onChange={(event) => setLostReason(event.target.value as SalesLostReason)}><option value="">Choose reason</option>{SALES_LOST_REASONS.map((reason) => <option key={reason}>{reason}</option>)}</select></Field>}<Field label="Next follow-up"><input type="date" value={nextFollowUp} onChange={(event) => setNextFollowUp(event.target.value)} /></Field><Field label="Lead source"><select value={source} onChange={(event) => setSource(event.target.value)}><option>Direct visit</option><option>Phone call</option><option>Referral</option><option>Website</option><option>WhatsApp</option><option>Event</option><option>Other</option></select></Field></div><Field label="Conversation notes"><textarea rows={4} maxLength={4000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="What did the owner/principal ask for? Objections, next step, pricing discussion, demo feedback..." /></Field><ModalFooter close={close} submit={existing ? 'Save lead' : 'Add lead'} /></form></div></ModalPortal>
}

function SchoolsModule({ db, commit, notify }: { db: EduFlowDB; commit: Commit; notify: Notify }) {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<School | 'new' | null>(null)
  const [onboarding, setOnboarding] = useState<School | null>(null)
  const [billingId, setBillingId] = useState<string | null>(null)
  const filtered = db.schools.filter((school) => `${school.name} ${school.code} ${school.institutionType || 'School'} ${school.city} ${school.adminEmail}`.toLowerCase().includes(query.toLowerCase()))
  const saveSchool = async (school: School) => {
    if (!navigator.onLine) return notify('Institution and Administrator credential changes require an online connection')
    const duplicateCode = db.schools.some((item) => item.id !== school.id && item.code.toLowerCase() === school.code.toLowerCase())
    const duplicateAdmin = db.schools.some((item) => item.id !== school.id && item.adminEmail.toLowerCase() === school.adminEmail.toLowerCase())
    if (duplicateCode) return notify('Institution code already exists')
    if (duplicateAdmin) return notify('Institution Admin email is already assigned')
    const exists = db.schools.some((item) => item.id === school.id)
    const saved = await commit((next) => {
      const index = next.schools.findIndex((item) => item.id === school.id)
      if (index >= 0) next.schools[index] = school
      else {
        next.schools.push(school)
        next.data[school.id] = emptySchoolData()
        const normalizedName = school.name.trim().toLowerCase()
        const normalizedEmail = school.email.trim().toLowerCase()
        const normalizedPhone = school.phone.replace(/\D/g, '')
        const lead = (next.salesLeads || []).find((item) => !item.linkedSchoolId && (
          item.schoolName.trim().toLowerCase() === normalizedName ||
          (normalizedEmail && item.email.trim().toLowerCase() === normalizedEmail) ||
          (normalizedPhone && item.phone.replace(/\D/g, '') === normalizedPhone)
        ))
        if (lead) {
          lead.stage = 'WON'
          lead.lostReason = ''
          lead.linkedSchoolId = school.id
          lead.updatedAt = Date.now()
        }
      }
    })
    if (!saved) return
    setEditing(null)
    if (!exists) {
      if (school.adminPassword) setOnboarding(school)
      try { await downloadWelcomeCertificate(school, db.administrator) } catch { notify('Institution registered, but the welcome certificate could not be downloaded') }
    }
    notify(exists ? 'Institution updated' : 'Institution registered — welcome certificate generated')
  }
  const activeAccess = db.schools.filter((school) => schoolAccessStatus(school).allowed).length
  const paymentRequired = db.schools.filter((school) => !schoolAccessStatus(school).allowed && school.active).length
  return <div className="module"><ModuleHero icon={GraduationCap} eyebrow="Administrator workspace" title="Institutions" text="Register schools, colleges, institutes, coaching centres and tuition centres, record onboarding and subscription payments manually, and control exactly when each organization can use EduPro." /><div className="module-stats"><Stat value={String(db.schools.length)} label="Registered institutions" /><Stat value={String(activeAccess)} label="Access active" /><Stat value={String(paymentRequired)} label="Payment / renewal required" /></div><section className="panel"><div className="panel-head"><h2>Institution register</h2><div className="table-tools"><input placeholder="Search institutions" value={query} onChange={(event) => setQuery(event.target.value)} /><button className="button primary" onClick={() => setEditing('new')}><Plus size={15} />Register institution</button></div></div><div className="table-scroll"><table><thead><tr><th>Institution</th><th>Institution Admin</th><th>Service</th><th>Access window</th><th>Subscription</th><th>Actions</th></tr></thead><tbody>{filtered.map((school) => { const access = schoolAccessStatus(school); return <tr key={school.id}><td><Person name={school.name} sub={`${school.code} · ${school.institutionType || 'School'} · ${school.city}`} /></td><td>{school.adminEmail}<small className="table-sub">{school.studentCount || 0} students · {school.teacherCount || 0} teachers</small></td><td><Status value={access.status} /><small className="table-sub">{school.onboardingPaid ? 'Onboarding paid' : `Onboarding due · ${money(school.onboardingFee || 0)}`}</small></td><td>{school.accessStartsAt ? formatDate(school.accessStartsAt) : '—'}<small className="table-sub">to {school.accessEndsAt ? formatDate(school.accessEndsAt) : 'Not configured'}</small></td><td>{school.subscriptionPlan} · {school.subscriptionCycle}<small className="table-sub">{money(school.subscriptionFee || 0)} · cap {school.studentLimit || 200} students · {school.subscriptionPayments.length} payment(s)</small></td><td><div className="row-actions"><button className="icon-small" title="Edit institution" onClick={() => setEditing(school)}><Edit3 size={14} /></button><button className="icon-small" title="Billing & access" onClick={() => setBillingId(school.id)}><WalletCards size={14} /></button><button className="icon-small" title="Download welcome certificate" onClick={async () => { try { await downloadWelcomeCertificate(school, db.administrator) } catch { notify('Unable to generate welcome certificate') } }}><Download size={14} /></button><button className="icon-small" title={school.active ? 'Suspend institution' : 'Restore institution'} onClick={async () => { const saved = await commit((next) => { const target = next.schools.find((item) => item.id === school.id); if (target) target.active = !target.active }); if (saved) notify(school.active ? 'Institution suspended' : 'Institution restored') }}><ShieldCheck size={14} /></button></div></td></tr> })}</tbody></table></div>{!filtered.length && <EmptyState title="No institutions found" text="Register your first institution, college, institute or coaching centre, or try a different search." />}</section>{editing && <SchoolForm existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} save={saveSchool} db={db} notify={notify} />}{onboarding && <OnboardingModal school={onboarding} administrator={db.administrator} close={() => setOnboarding(null)} notify={notify} />}{billingId && <SubscriptionModal school={db.schools.find((item) => item.id === billingId)!} administrator={db.administrator} commit={commit} close={() => setBillingId(null)} notify={notify} />}</div>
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
  const saveStudent = async (student: Student) => {
    const isNew = !data.students.some((item) => item.id === student.id)
    if (isNew && student.status !== 'Archived' && activeStudentCount >= studentLimit) return notify(`Student limit reached (${studentLimit}). Contact the EduPro Administrator to upgrade this institution plan.`)
    const duplicate = data.students.some((item) => item.admissionNo.toLowerCase() === student.admissionNo.toLowerCase() && item.id !== student.id)
    if (duplicate) return notify('Admission number already exists')
    const wasExisting = data.students.some((item) => item.id === student.id)
    const saved = await commit((next) => {
      const list = next.data[school.id].students
      const index = list.findIndex((item) => item.id === student.id)
      if (index >= 0) list[index] = student
      else list.push(student)
    }, { action: `${wasExisting ? 'Edited' : 'Admitted'} student ${student.name}`, entity: 'Student', entityId: student.id })
    if (!saved) return
    if (!wasExisting) downloadAdmissionReceipt(school, student)
    setStudentModal(null); notify(wasExisting ? 'Student saved' : 'Student admitted — receipt downloaded')
  }
  const removeStudent = async (student: Student) => {
    if (!window.confirm(`Archive ${student.name}?`)) return
    const saved = await commit((next) => { const target = next.data[school.id].students.find((item) => item.id === student.id); if (target) target.status = 'Archived' }, { action: `Archived student ${student.name}`, entity: 'Student', entityId: student.id })
    if (saved) notify('Student archived')
  }
  return <div className="module"><ModuleHero icon={Users} eyebrow={`${roleLabel(session.role)} workspace`} title="Students" text="Manage admissions, documents, fee plans, promotion, and complete student history." /><div className="module-stats"><Stat value={`${activeStudentCount} / ${studentLimit}`} label="Plan student usage" /><Stat value={String(classes.length)} label={`${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'} groups`} /><Stat value={String(data.students.filter((item) => item.documents.length > 0).length)} label="Profiles with documents" /></div><section className="panel"><div className="panel-head"><h2>Student register</h2><div className="table-tools"><input placeholder="Search students" value={query} onChange={(event) => setQuery(event.target.value)} /><select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option>All</option>{classes.map((item) => <option key={item}>{item}</option>)}</select>{canManage && <><button className="button secondary" onClick={() => setImportOpen(true)}><Upload size={15} />Import Excel / CSV</button><button className="button primary" onClick={() => activeStudentCount >= studentLimit ? notify(`Student limit reached (${studentLimit}). Contact the EduPro Administrator to upgrade the plan.`) : setStudentModal('new')}><Plus size={15} />Add student</button></>}</div></div><div className="table-scroll"><table><thead><tr><th>Student</th><th>{school.classLabel || 'Class'} / {school.sectionLabel || 'Section'}</th>{canManage ? <th>Fee plan</th> : <th>Guardian</th>}<th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map((student) => { const nextDue = nextInstallment(data, school, student); return <tr key={student.id}><td><Person name={student.name} sub={`${student.admissionNo} · ${student.parentName}`} /></td><td>{classKey(student)}<small className="table-sub">Roll {student.roll}</small></td><td>{canManage ? <>{student.feePlan}<small className="table-sub">{nextDue ? `${nextDue.installment.label} · ${nextDue.status.status}` : 'No balance due'}</small></> : <>{student.parentName}<small className="table-sub">{student.parentPhone}</small></>}</td><td><Status value={student.status} /></td><td><div className="row-actions"><button className="icon-small" title="View profile" onClick={() => setProfileId(student.id)}><Eye size={14} /></button>{canManage && <><button className="icon-small" title="Edit" onClick={() => setStudentModal(student.id)}><Edit3 size={14} /></button><button className="icon-small" title="Promote" onClick={() => setPromoteId(student.id)}><GraduationCap size={14} /></button><button className="icon-small" title="Admission receipt" onClick={() => downloadAdmissionReceipt(school, student)}><FileText size={14} /></button><button className="icon-small danger-action" title="Archive" onClick={() => removeStudent(student)}><Trash2 size={14} /></button></>}</div></td></tr> })}</tbody></table></div>{!filtered.length && <EmptyState title="No students found" text="Change the filters or add a new student." />}</section>{studentModal && <StudentForm school={school} existing={studentModal === 'new' ? undefined : data.students.find((item) => item.id === studentModal)} close={() => setStudentModal(null)} save={saveStudent} />}{profileId && <StudentProfileModal school={school} data={data} student={data.students.find((item) => item.id === profileId)!} canManage={canManage} commit={commit} close={() => setProfileId(null)} notify={notify} />}{promoteId && <PromotionModal school={school} student={data.students.find((item) => item.id === promoteId)!} close={() => setPromoteId(null)} promote={async (values) => { const student = data.students.find((item) => item.id === promoteId)!; const saved = await commit((next) => { const target = next.data[school.id].students.find((item) => item.id === promoteId)!; target.academicHistory.push({ academicYear: school.activeAcademicYear, className: target.className, section: target.section, status: 'Promoted', date: values.date }); target.className = values.className; target.section = values.section }, { action: `Promoted ${student.name} to ${values.className}-${values.section}`, entity: 'Student', entityId: student.id }); if (saved) { setPromoteId(null); notify('Student promoted') } }} />}{importOpen && <BulkImportModal school={school} data={data} session={session} commit={commit} close={() => setImportOpen(false)} notify={notify} />}</div>
}

function TeachersModule({ school, data, session, commit, notify, initialEditId }: { initialEditId?: string; school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [query, setQuery] = useState('')
  const [editId, setEditId] = useState<string | 'new' | null>(initialEditId || null)
  const [salaryId, setSalaryId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const filtered = data.teachers.filter((teacher) => `${teacher.name} ${teacher.employeeId} ${teacher.email} ${teacher.subjects.join(' ')}`.toLowerCase().includes(query.toLowerCase()))
  const saveTeacher = async (teacher: Teacher) => {
    const isNew = !data.teachers.some((item) => item.id === teacher.id)
    if (!navigator.onLine && (isNew || Boolean(teacher.password))) return notify('Teacher credential changes require an online connection')
    const duplicate = data.teachers.some((item) => item.id !== teacher.id && (item.email.toLowerCase() === teacher.email.toLowerCase() || item.employeeId.toLowerCase() === teacher.employeeId.toLowerCase()))
    if (duplicate) return notify('Teacher email or employee ID already exists')
    const saved = await commit((next) => { const list = next.data[school.id].teachers; const index = list.findIndex((item) => item.id === teacher.id); if (index >= 0) list[index] = teacher; else list.push(teacher) }, { action: `${data.teachers.some((item) => item.id === teacher.id) ? 'Edited' : 'Created'} teacher ${teacher.name}`, entity: 'Teacher', entityId: teacher.id })
    if (!saved) return
    setEditId(null); notify('Teacher saved — login credentials are active')
  }
  return <div className="module"><ModuleHero icon={Users} eyebrow={`${roleLabel(session.role)} workspace`} title="Teachers" text="Manage teacher accounts, assignments, credentials, and salary records." /><div className="module-stats"><Stat value={String(data.teachers.filter((item) => item.status === 'Active').length)} label="Active teachers" /><Stat value={String(new Set(data.teachers.flatMap((item) => item.subjects)).size)} label="Subjects covered" /><Stat value={money(data.teachers.reduce((sum, item) => sum + item.salary, 0))} label="Monthly payroll" /></div><section className="panel"><div className="panel-head"><h2>Teacher register</h2><div className="table-tools"><input placeholder="Search teachers" value={query} onChange={(event) => setQuery(event.target.value)} /><button className="button secondary" onClick={() => setImportOpen(true)}><Upload size={15} />Import Excel / CSV</button><button className="button primary" onClick={() => setEditId('new')}><Plus size={15} />Add teacher</button></div></div><div className="table-scroll"><table><thead><tr><th>Teacher</th><th>Assignment</th><th>Salary</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map((teacher) => <tr key={teacher.id}><td><Person name={teacher.name} sub={`${teacher.employeeId} · ${teacher.email}`} /></td><td>{teacher.subjects.join(', ')}<small className="table-sub">{teacher.assignedClasses.join(', ') || `No ${(school.classLabel || 'Class').toLowerCase()} assigned`}</small></td><td>{money(teacher.salary)}</td><td><Status value={teacher.status} /></td><td><div className="row-actions"><button className="icon-small" title="Edit teacher" onClick={() => setEditId(teacher.id)}><Edit3 size={14} /></button><button className="icon-small" title="Salary history" onClick={() => setSalaryId(teacher.id)}><WalletCards size={14} /></button><button className="icon-small" title={teacher.status === 'Active' ? 'Deactivate' : 'Activate'} onClick={async () => { const saved = await commit((next) => { const target = next.data[school.id].teachers.find((item) => item.id === teacher.id)!; target.status = target.status === 'Active' ? 'Inactive' : 'Active' }, { action: `${teacher.status === 'Active' ? 'Deactivated' : 'Activated'} teacher ${teacher.name}`, entity: 'Teacher', entityId: teacher.id }); if (saved) notify('Teacher status updated') }}><ShieldCheck size={14} /></button></div></td></tr>)}</tbody></table></div></section>{editId && <TeacherForm school={school} existing={editId === 'new' ? undefined : data.teachers.find((item) => item.id === editId)} data={data} close={() => setEditId(null)} save={saveTeacher} notify={notify} />}{salaryId && <SalaryModal teacher={data.teachers.find((item) => item.id === salaryId)!} data={data} session={session} close={() => setSalaryId(null)} pay={async (payment) => { const saved = await commit((next) => { next.data[school.id].salaries.push(payment) }, { action: `Recorded salary payment for ${data.teachers.find((item) => item.id === salaryId)!.name}`, entity: 'Salary', entityId: payment.id }); if (saved) notify('Salary payment recorded') }} />}{importOpen && <BulkImportModal school={school} data={data} session={session} commit={commit} close={() => setImportOpen(false)} notify={notify} />}</div>
}

function AttendanceModule({ school, data, session, commit, notify, initialJump }: { initialJump?: AttendanceJump; school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const classes = [...new Set(data.students.filter((item) => item.status === 'Active').map(classKey))].sort()
  const [tab, setTab] = useState<'Register' | 'History'>('Register')
  const [selectedClass, setSelectedClass] = useState(initialJump?.group || classes[0] || '')
  const [date, setDate] = useState(initialJump?.date || localDate())
  const [teacherId, setTeacherId] = useState(session.teacherId ?? data.teachers.find((item) => item.status === 'Active')?.id ?? '')
  const [records, setRecords] = useState<Record<string, AttendanceStatus>>({})
  const [saving, setSaving] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')

  useEffect(() => { if (!classes.includes(selectedClass)) setSelectedClass(classes[0] ?? '') }, [classes, selectedClass])
  useEffect(() => {
    const [className, section] = splitClassKey(selectedClass)
    const existing = data.attendance.find((item) => item.academicYear === school.activeAcademicYear && item.date === date && item.className === className && item.section === section)
    const draft = (data.attendanceDrafts || []).filter(item=>item.academicYear===school.activeAcademicYear && item.date===date && item.className===className && item.section===section && (session.role!=='Teacher'||item.teacherId===session.teacherId)).sort((a,b)=>b.updatedAt-a.updatedAt)[0]
    setRecords(existing ? { ...existing.records } : draft ? { ...draft.records } : {})
    if (session.role === 'Teacher' && session.teacherId) setTeacherId(session.teacherId)
  }, [data.attendance, data.attendanceDrafts, school.activeAcademicYear, date, selectedClass, session.role, session.teacherId])

  const roster = data.students.filter((student) => classKey(student) === selectedClass && student.status === 'Active' && (!student.admissionDate || student.admissionDate <= date))
  const saveAttendance = async (draft = false) => {
    if (saving) return
    if (!selectedClass || !roster.length) return notify(`Select a ${(school.classLabel || 'Class').toLowerCase()} / ${(school.sectionLabel || 'Section').toLowerCase()} with students`)
    if (!draft && roster.some((student) => !records[student.id])) return notify('Mark attendance for every student')
    const teacher = data.teachers.find((item) => item.id === teacherId)
    if (!teacher) return notify('Select the teacher marking attendance')

    const [className, section] = splitClassKey(selectedClass)
    const existing = data.attendance.find((item) => item.academicYear === school.activeAcademicYear && item.date === date && item.className === className && item.section === section)
    if (session.role === 'Teacher' && existing && existing.teacherId !== session.teacherId) return notify('This register was submitted by another teacher. Ask your Institution Admin to make corrections.')
    if (draft && existing) return notify('This register is already submitted. Save attendance to apply corrections.')
    const ownDraft = (data.attendanceDrafts || []).find(item=>item.academicYear===school.activeAcademicYear && item.date===date && item.className===className && item.section===section && item.teacherId===teacher.id)
    const id = draft ? ownDraft?.id || uid('draft') : existing?.id || uid('att')
    setSaving(true)
    try {
    const saved = await commit((next) => {
      const schoolData = next.data[school.id]
      const current = schoolData.attendance.find((item) => item.id === id)
      const payload = {
        id,
        academicYear: school.activeAcademicYear,
        date,
        className,
        section,
        records: Object.fromEntries(roster.filter(student=>records[student.id]).map(student=>[student.id,records[student.id]])),
        teacherId: teacher.id,
        teacherName: teacher.name,
        role: session.role,
        createdAt: current?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      }
      if (draft) {
        schoolData.attendanceDrafts = [...(schoolData.attendanceDrafts || []).filter(item=>item.id!==id), payload]
        return
      }
      schoolData.attendanceDrafts = (schoolData.attendanceDrafts || []).filter(item=>!(item.academicYear===school.activeAcademicYear && item.date===date && item.className===className && item.section===section && (session.role!=='Teacher'||item.teacherId===session.teacherId)))
      if (current) Object.assign(current, payload)
      else schoolData.attendance.push(payload)
      schoolData.notifications.unshift({ id: uid('notice'), title: 'Attendance saved', detail: `${selectedClass} · ${teacher.name}`, section: 'Attendance', read: false, createdAt: Date.now() })
    }, { action: `${draft ? 'Saved draft attendance' : 'Submitted attendance'} for ${selectedClass} by ${teacher.name}`, entity: 'Attendance', entityId: id })

    if (saved) notify(draft ? 'Attendance draft saved. Reports are unchanged.' : 'Attendance submitted successfully')
    } finally { setSaving(false) }
  }

  const filteredHistory = data.attendance
    .filter((record) => `${record.date} ${record.className}-${record.section} ${record.teacherName}`.toLowerCase().includes(historyQuery.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date))

  return <div className="module">
    <ModuleHero icon={CalendarCheck} eyebrow={`${roleLabel(session.role)} workspace`} title="Attendance" text={`Take attendance by ${(school.classLabel || 'Class').toLowerCase()} / ${(school.sectionLabel || 'Section').toLowerCase()}, retain who submitted it, and review history without paper registers.`} />
    <AttendanceOverview school={school} data={data} session={session} date={date} open={group=>{setSelectedClass(group);setTab('Register')}}/>
    <Tabs value={tab} values={['Register', 'History']} setValue={(value) => setTab(value as 'Register' | 'History')} />
    {tab === 'Register' ? <section className="panel">
      <div className="attendance-toolbar">
        <label>Academic year<select value={school.activeAcademicYear} disabled><option>{school.activeAcademicYear}</option></select></label>
        <label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label>{school.classLabel || 'Class'} / {school.sectionLabel || 'Section'}<select value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)}>{classes.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Marked by<select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} disabled={session.role === 'Teacher'}>{data.teachers.filter((item) => item.status === 'Active').map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></label>
      </div>
      <div className="attendance-bulk"><span><b>{roster.length}</b> students in {selectedClass || 'selected group'}</span><div><button className="button secondary" onClick={() => setRecords(Object.fromEntries(roster.map((student) => [student.id, 'Present'])))} type="button">Mark all present</button><button className="button secondary" onClick={() => setRecords({})} type="button">Clear all</button></div></div>
      <div className="attendance-register">{roster.map((student) => <div className="attendance-person" key={student.id}><Person name={student.name} sub={`${student.admissionNo} · Roll ${student.roll}`} /><div className="attendance-options">{(['Present', 'Absent', 'Late', 'Leave'] as AttendanceStatus[]).map((status) => <button type="button" key={status} className={`attendance-choice ${records[student.id] === status ? `selected ${status.toLowerCase()}` : ''}`} onClick={() => setRecords((current) => ({ ...current, [student.id]: status }))}>{status}</button>)}</div></div>)}{!roster.length && <EmptyState title="No students in this group" text={`Add students or select another ${(school.classLabel || 'Class').toLowerCase()} / ${(school.sectionLabel || 'Section').toLowerCase()}.`} />}</div>
      <div className="panel-footer-actions"><span className="connection-note online-note"><Wifi size={14} />Online only · saved after server confirmation</span><div className="attendance-save-actions"><button className="button secondary" type="button" disabled={saving} onClick={()=>saveAttendance(true)}>Save draft</button><button className="button primary" type="button" disabled={saving} onClick={()=>saveAttendance(false)}>{saving?'Saving…':'Submit attendance'}</button></div></div>
    </section> : <section className="panel">
      <div className="panel-head"><h2>Attendance history</h2><div className="table-tools"><input placeholder={`Search date, ${(school.classLabel || 'class').toLowerCase()} or teacher`} value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} /></div></div>
      <div className="table-scroll"><table><thead><tr><th>Date</th><th>{school.classLabel || 'Class'} / {school.sectionLabel || 'Section'}</th><th>Summary</th><th>Attendance</th><th>Marked by</th><th>Action</th></tr></thead><tbody>{filteredHistory.map((record) => { const values = Object.values(record.records); const present = values.filter((item) => item === 'Present').length; const absent = values.filter((item) => item === 'Absent').length; const late = values.filter((item) => item === 'Late').length; const leave = values.filter((item) => item === 'Leave').length; const pct = values.length ? Math.round((present / values.length) * 100) : 0; return <tr key={record.id}><td>{formatDate(record.date)}</td><td>{record.className}-{record.section}</td><td>{present} P · {absent} A · {late} L · {leave} Leave</td><td>{pct}%</td><td>{record.teacherName}<small className="table-sub">{new Date(record.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small></td><td><button className="small-action" onClick={() => { setSelectedClass(`${record.className}-${record.section}`); setDate(record.date); setTeacherId(record.teacherId ?? teacherId); setRecords({ ...record.records }); setTab('Register') }}>Open / edit</button></td></tr> })}</tbody></table></div>
      {!filteredHistory.length && <EmptyState title="No attendance history" text="Saved attendance sessions will appear here." />}
    </section>}
  </div>
}


const TIMETABLE_DAYS: TimetableEntry['day'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function TimetableModule({ school, data, session, commit, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const allEntries = data.timetable || []
  const entries = session.role === 'Teacher' ? allEntries.filter((item) => item.teacherId === session.teacherId) : allEntries
  const groups = [...new Set(data.students.filter((item) => item.status === 'Active').map(classKey))].sort()
  const [dayFilter, setDayFilter] = useState('All')
  const [groupFilter, setGroupFilter] = useState('All')
  const [editId, setEditId] = useState<string | 'new' | null>(null)
  const filtered = entries.filter((entry) => (dayFilter === 'All' || entry.day === dayFilter) && (groupFilter === 'All' || `${entry.className}-${entry.section}` === groupFilter)).sort((a, b) => TIMETABLE_DAYS.indexOf(a.day) - TIMETABLE_DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime))
  const canManage = session.role === 'School Admin'
  const teacherName = session.role === 'Teacher' ? data.teachers.find((item) => item.id === session.teacherId)?.name || session.name : ''

  const saveEntry = async (entry: TimetableEntry) => {
    const conflict = (data.timetable || []).find((item) => {
      if (item.id === entry.id || item.academicYear !== entry.academicYear || item.day !== entry.day) return false
      const overlaps = item.startTime < entry.endTime && entry.startTime < item.endTime
      return overlaps && (item.teacherId === entry.teacherId || (item.className === entry.className && item.section === entry.section))
    })
    if (conflict) return notify(`Timetable conflict with ${conflict.subject} (${conflict.day} ${conflict.startTime}-${conflict.endTime})`)
    const saved = await commit((next) => {
      if (!next.data[school.id].timetable) next.data[school.id].timetable = []
      const list = next.data[school.id].timetable
      const index = list.findIndex((item) => item.id === entry.id)
      if (index >= 0) list[index] = entry
      else list.push(entry)
    }, { action: `${(data.timetable || []).some((item) => item.id === entry.id) ? 'Updated' : 'Created'} timetable period ${entry.subject} · ${entry.className}-${entry.section}`, entity: 'Timetable', entityId: entry.id })
    if (saved) { setEditId(null); notify('Timetable saved') }
  }

  const removeEntry = async (entry: TimetableEntry) => {
    if (!window.confirm(`Remove ${entry.subject} on ${entry.day} ${entry.startTime}-${entry.endTime}?`)) return
    const saved = await commit((next) => { next.data[school.id].timetable = (next.data[school.id].timetable || []).filter((item) => item.id !== entry.id) }, { action: `Removed timetable period ${entry.subject} · ${entry.className}-${entry.section}`, entity: 'Timetable', entityId: entry.id })
    if (saved) notify('Timetable period removed')
  }

  return <div className="module">
    <ModuleHero icon={CalendarDays} eyebrow={`${roleLabel(session.role)} workspace`} title={session.role === 'Teacher' ? 'My Timetable' : 'Class & Teacher Timetable'} text={session.role === 'Teacher' ? `View ${teacherName}'s weekly teaching schedule, class groups, subjects and rooms.` : `Build class/section schedules once and automatically provide every teacher with their own timetable.`} />
    <div className="module-stats"><Stat value={String(entries.length)} label="Scheduled periods" /><Stat value={String(new Set(entries.map((item) => `${item.className}-${item.section}`)).size)} label="Groups scheduled" /><Stat value={String(new Set(entries.map((item) => item.teacherId)).size)} label={session.role === 'Teacher' ? 'Teaching profile' : 'Teachers scheduled'} /></div>
    <section className="panel">
      <div className="panel-head"><h2>{session.role === 'Teacher' ? 'Weekly teaching schedule' : 'Weekly timetable'}</h2><div className="table-tools"><select value={dayFilter} onChange={(event) => setDayFilter(event.target.value)}><option>All</option>{TIMETABLE_DAYS.map((day) => <option key={day}>{day}</option>)}</select>{session.role === 'School Admin' && <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}><option>All</option>{groups.map((group) => <option key={group}>{group}</option>)}</select>}{canManage && <button className="button primary" onClick={() => setEditId('new')}><Plus size={15} />Add period</button>}</div></div>
      <div className="table-scroll"><table><thead><tr><th>Day</th><th>Time</th><th>{school.classLabel || 'Class'} / {school.sectionLabel || 'Section'}</th><th>Subject</th><th>Teacher</th><th>Room</th>{canManage && <th>Actions</th>}</tr></thead><tbody>{filtered.map((entry) => <tr key={entry.id}><td><b>{entry.day}</b></td><td>{entry.startTime} – {entry.endTime}</td><td>{entry.className}-{entry.section}</td><td>{entry.subject}</td><td>{entry.teacherName}</td><td>{entry.room || '—'}</td>{canManage && <td><div className="row-actions"><button className="icon-small" title="Edit period" onClick={() => setEditId(entry.id)}><Edit3 size={14} /></button><button className="icon-small danger-action" title="Remove period" onClick={() => removeEntry(entry)}><Trash2 size={14} /></button></div></td>}</tr>)}</tbody></table></div>
      {!filtered.length && <EmptyState title="No timetable periods" text={session.role === 'Teacher' ? 'Your Institution Admin has not scheduled teaching periods for the selected day yet.' : 'Add the first class/section period. Teacher and class conflicts are checked before saving.'} />}
    </section>
    {canManage && editId && <TimetableForm school={school} data={data} existing={editId === 'new' ? undefined : (data.timetable || []).find((item) => item.id === editId)} close={() => setEditId(null)} save={saveEntry} notify={notify} />}
  </div>
}

function TimetableForm({ school, data, existing, close, save, notify }: { school: School; data: SchoolData; existing?: TimetableEntry; close: () => void; save: (entry: TimetableEntry) => void; notify: Notify }) {
  const groups = [...new Set(data.students.filter((item) => item.status === 'Active').map(classKey))].sort()
  const initialGroup = existing ? `${existing.className}-${existing.section}` : groups[0] || ''
  const [group, setGroup] = useState(initialGroup)
  const [day, setDay] = useState<TimetableEntry['day']>(existing?.day || 'Monday')
  const [subject, setSubject] = useState(existing?.subject || '')
  const [teacherId, setTeacherId] = useState(existing?.teacherId || data.teachers.find((item) => item.status === 'Active')?.id || '')
  const [startTime, setStartTime] = useState(existing?.startTime || '09:00')
  const [endTime, setEndTime] = useState(existing?.endTime || '10:00')
  const [room, setRoom] = useState(existing?.room || '')
  const [className, section] = splitClassKey(group)
  const subjects = data.subjects[group] || []
  useEffect(() => { if (!existing && subjects.length && !subjects.includes(subject)) setSubject(subjects[0]) }, [group, subjects, subject, existing])
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const teacher = data.teachers.find((item) => item.id === teacherId && item.status === 'Active')
    if (!group || !teacher || !subject.trim()) return notify('Select a class/section, active teacher and subject')
    if (startTime >= endTime) return notify('End time must be after start time')
    save({ id: existing?.id || uid('tt'), academicYear: school.activeAcademicYear, day, className, section, subject: subject.trim(), teacherId: teacher.id, teacherName: teacher.name, startTime, endTime, room: room.trim(), createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now() })
  }
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow={existing ? 'Edit scheduled period' : 'New scheduled period'} title="Timetable period" close={close} /><div className="form-grid"><Field label="Academic year"><input value={school.activeAcademicYear} disabled /></Field><Field label="Day"><select value={day} onChange={(event) => setDay(event.target.value as TimetableEntry['day'])}>{TIMETABLE_DAYS.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label={`${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`}><select required value={group} onChange={(event) => setGroup(event.target.value)}><option value="">Select group</option>{groups.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Subject">{subjects.length ? <select value={subject} onChange={(event) => setSubject(event.target.value)}><option value="">Select subject</option>{subjects.map((item) => <option key={item}>{item}</option>)}</select> : <input required value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Mathematics" />}</Field><Field label="Teacher"><select required value={teacherId} onChange={(event) => setTeacherId(event.target.value)}><option value="">Select teacher</option>{data.teachers.filter((item) => item.status === 'Active').map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name} · {teacher.subjects.join(', ') || 'Teacher'}</option>)}</select></Field><Field label="Room (optional)"><input value={room} onChange={(event) => setRoom(event.target.value)} placeholder="Room 204 / Lab 1" /></Field><Field label="Start time"><input type="time" required value={startTime} onChange={(event) => setStartTime(event.target.value)} /></Field><Field label="End time"><input type="time" required value={endTime} onChange={(event) => setEndTime(event.target.value)} /></Field></div><p className="modal-copy">EduPro blocks overlapping periods for the same teacher or the same class/section.</p><ModalFooter close={close} submit="Save period" /></form></div></ModalPortal>
}

function FeesModule({ school, data, session, commit, notify, initialStudentId }: { initialStudentId?: string; school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [tab, setTab] = useState<'Ledger' | 'Payments'>('Ledger')
  const [query, setQuery] = useState('')
  const [payStudentId, setPayStudentId] = useState<string | null>(initialStudentId || null)
  const [receipt, setReceipt] = useState<Payment | null>(null)
  const filteredStudents = data.students.filter((student) => `${student.name} ${student.admissionNo} ${classKey(student)}`.toLowerCase().includes(query.toLowerCase()))
  const recordPayment = async (payment: Payment) => {
    const saved = await commit((next) => {
      const schoolData = next.data[school.id]
      schoolData.payments.push(payment)
      const student = schoolData.students.find((item) => item.id === payment.studentId)!
      schoolData.notifications.unshift({ id: uid('notice'), title: 'Fee payment received', detail: `${student.name} · ${money(payment.amount)}`, section: 'Fees', read: false, createdAt: Date.now() })
    }, { action: `Recorded ${money(payment.amount)} fee payment for ${studentName(data, payment.studentId)}`, entity: 'Payment', entityId: payment.id })
    if (!saved) return
    setPayStudentId(null); setReceipt(payment); notify('Payment recorded and receipt generated')
  }
  const filteredPayments = data.payments.filter((payment) => `${payment.receiptNo} ${studentName(data, payment.studentId)} ${payment.installmentLabel} ${payment.method}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.createdAt - a.createdAt)
  return <div className="module"><ModuleHero icon={WalletCards} eyebrow="Institution Admin workspace" title="Fees" text="Track tuition, optional admission and transport fees with installments, partial payments, and receipts." /><div className="module-stats"><Stat value={money(data.payments.reduce((sum, item) => sum + item.amount, 0))} label="Collected" /><Stat value={String(data.students.flatMap((student) => feeInstallments(student, school).filter((installment) => ['Pending', 'Overdue', 'Partial'].includes(installmentStatus(data, student, installment).status))).length)} label="Installments needing attention" /><Stat value={String(data.payments.length)} label="Receipts generated" /></div><Tabs value={tab} values={['Ledger', 'Payments']} setValue={(value) => setTab(value as 'Ledger' | 'Payments')} /><section className="panel"><div className="panel-head"><h2>{tab === 'Ledger' ? 'Fee ledger' : 'Payment history'}</h2><div className="table-tools"><input placeholder="Search fees" value={query} onChange={(event) => setQuery(event.target.value)} /><button className="button secondary" onClick={() => downloadCsv('fee-payments.csv', [['Receipt', 'Student', 'Period', 'Amount', 'Date', 'Method'], ...data.payments.map((payment) => [payment.receiptNo, studentName(data, payment.studentId), payment.installmentLabel, payment.amount, payment.date, payment.method])])}><Download size={15} />Export CSV</button></div></div>{tab === 'Ledger' ? <div className="table-scroll"><table><thead><tr><th>Student</th><th>Plan</th><th>Scheduled fees</th><th>Paid</th><th>Next installment</th><th>Action</th></tr></thead><tbody>{filteredStudents.map((student) => { const paid = scheduledPaidTotal(data, student, school); const total = scheduledFeeTotal(student, school); const next = nextInstallment(data, school, student); return <tr key={student.id}><td><Person name={student.name} sub={`${student.admissionNo} · ${classKey(student)}`} /></td><td>{student.feePlan}<small className="table-sub">{Number(student.admissionFee || 0) > 0 ? `Admission ${money(Number(student.admissionFee))}` : 'No admission fee'} · {student.usesTransport && Number(student.vehicleFee || 0) > 0 ? `Transport ${money(Number(student.vehicleFee))}` : 'No transport fee'}</small></td><td>{money(total)}</td><td>{money(paid)}</td><td>{next ? <><Status value={next.status.status} /><small className="table-sub">{next.installment.label} · {money(next.installment.amount - next.status.paid)}</small></> : <Status value="Paid" />}</td><td><button className="small-action" disabled={!next} onClick={() => setPayStudentId(student.id)}>Record payment</button></td></tr> })}</tbody></table></div> : <div className="table-scroll"><table><thead><tr><th>Receipt</th><th>Student</th><th>Period</th><th>Amount</th><th>Method</th><th>Action</th></tr></thead><tbody>{filteredPayments.map((payment) => <tr key={payment.id}><td>{payment.receiptNo}</td><td>{studentName(data, payment.studentId)}</td><td>{payment.installmentLabel}<small className="table-sub">{formatDate(payment.date)}</small></td><td>{money(payment.amount)}</td><td>{payment.method}</td><td><button className="icon-small" title="Open receipt" onClick={() => setReceipt(payment)}><FileText size={14} /></button></td></tr>)}</tbody></table></div>}</section>{payStudentId && <PaymentModal school={school} data={data} student={data.students.find((item) => item.id === payStudentId)!} session={session} close={() => setPayStudentId(null)} save={recordPayment} notify={notify} />}{receipt && <ReceiptModal school={school} data={data} payment={receipt} close={() => setReceipt(null)} notify={notify} />}</div>
}

function AcademicsModule({ school, data, session, commit, notify }: { school: School; data: SchoolData; session: Session; commit: Commit; notify: Notify }) {
  const [tab, setTab] = useState<'Exams' | 'Subjects' | 'Marks' | 'Report card'>('Exams')
  const [examOpen, setExamOpen] = useState(false)
  const [subjectOpen, setSubjectOpen] = useState(false)
  const [markOpen, setMarkOpen] = useState<{ studentId?: string; examId?: string } | null>(null)
  const [bulkMarksOpen, setBulkMarksOpen] = useState(false)
  const activeStudents = data.students.filter((student) => student.status === 'Active')
  const classes = [...new Set(activeStudents.map((student) => student.className))].sort()
  const classLabel = school.classLabel || 'Class'
  const sectionLabel = school.sectionLabel || 'Section'
  const classSections = [...new Set(activeStudents.map(classKey))].sort()
  const markYears = [...new Set([school.activeAcademicYear, ...data.exams.map((exam) => exam.academicYear), ...data.marks.map((mark) => mark.academicYear)])].filter(Boolean).sort((a, b) => b.localeCompare(a))

  const [marksYear, setMarksYear] = useState(school.activeAcademicYear)
  const [marksExam, setMarksExam] = useState('All')
  const [marksClass, setMarksClass] = useState('All')
  const [marksSection, setMarksSection] = useState('All')
  const [marksQuery, setMarksQuery] = useState('')
  const [rankingScope, setRankingScope] = useState<'Section' | 'Class' | 'Institution'>('Section')
  const [rankLimit, setRankLimit] = useState('All')
  const sectionsForClass = [...new Set(activeStudents.filter((student) => marksClass === 'All' || student.className === marksClass).map((student) => student.section))].sort()

  const [reportClass, setReportClass] = useState('All')
  const reportStudents = activeStudents.filter((student) => reportClass === 'All' || classKey(student) === reportClass)
  const [reportStudent, setReportStudent] = useState(reportStudents[0]?.id ?? data.students[0]?.id ?? '')
  const [reportExam, setReportExam] = useState(data.exams[0]?.id ?? '')
  const canConfigure = session.role === 'School Admin'
  const teacher = session.teacherId ? data.teachers.find((item) => item.id === session.teacherId) : undefined

  useEffect(() => {
    if (marksSection !== 'All' && !sectionsForClass.includes(marksSection)) setMarksSection('All')
  }, [marksClass, marksSection, sectionsForClass.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (marksExam === 'All') return
    const selectedExam = data.exams.find((exam) => exam.id === marksExam)
    if (!selectedExam || (marksYear !== 'All' && selectedExam.academicYear !== marksYear)) setMarksExam('All')
  }, [marksYear, marksExam, data.exams])

  useEffect(() => {
    if (!reportStudents.some((student) => student.id === reportStudent)) setReportStudent(reportStudents[0]?.id ?? '')
  }, [reportClass, reportStudents.map((student) => student.id).join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveExam = async (exam: Exam) => {
    if (data.exams.some((item) => item.name.toLowerCase() === exam.name.toLowerCase() && item.academicYear === exam.academicYear)) return notify('That exam already exists for this academic year')
    const saved = await commit((next) => { next.data[school.id].exams.push(exam); next.data[school.id].subjectCatalog = uniqueSubjects([...(next.data[school.id].subjectCatalog || []), ...(exam.subjects || [])]) }, { action: `Created exam ${exam.name}`, entity: 'Exam', entityId: exam.id }); if (saved) { setExamOpen(false); notify('Exam created') }
  }
  const saveMark = async (mark: MarkRecord) => {
    const saved = await commit((next) => { const list = next.data[school.id].marks; const index = list.findIndex((item) => item.studentId === mark.studentId && item.examId === mark.examId); if (index >= 0) list[index] = mark; else list.push(mark) }, { action: `Saved marks for ${studentName(data, mark.studentId)}`, entity: 'Marks', entityId: mark.id }); if (saved) { setMarkOpen(null); notify('Marks saved') }
  }
  const saveMarksBatch = async (marks: MarkRecord[]) => {
    if (!marks.length) return notify('No editable student results were selected')
    const saved = await commit((next) => {
      const list = next.data[school.id].marks
      marks.forEach((mark) => {
        const index = list.findIndex((item) => item.studentId === mark.studentId && item.examId === mark.examId)
        if (index >= 0) list[index] = mark
        else list.push(mark)
      })
    }, { action: `Saved class-wise marks for ${marks.length} student${marks.length === 1 ? '' : 's'}`, entity: 'Marks' })
    if (saved) { setBulkMarksOpen(false); notify(`${marks.length} student result${marks.length === 1 ? '' : 's'} saved`) }
  }

  const rankingBaseMarks = data.marks.filter((mark) => {
    const student = data.students.find((item) => item.id === mark.studentId)
    if (!student || student.status === 'Archived') return false
    if (marksYear !== 'All' && mark.academicYear !== marksYear) return false
    if (marksExam !== 'All' && mark.examId !== marksExam) return false
    if (marksClass !== 'All' && student.className !== marksClass) return false
    if (marksSection !== 'All' && student.section !== marksSection) return false
    return true
  })
  const rankedMarks = rankMarkRecords(data, rankingBaseMarks, rankingScope)
  const visibleRankedMarks = rankedMarks.filter((row) => {
    const search = `${row.student.name} ${row.student.admissionNo} ${row.student.roll} ${row.examName} ${row.student.className} ${row.student.section} ${row.mark.teacherName}`.toLowerCase()
    const limit = rankLimit === 'All' ? Number.POSITIVE_INFINITY : Number(rankLimit)
    return search.includes(marksQuery.toLowerCase()) && row.rank <= limit
  })
  const topPerformers = [...visibleRankedMarks].sort((a, b) => a.rank - b.rank || b.total.percentage - a.total.percentage || a.student.name.localeCompare(b.student.name)).slice(0, 3)
  const reportMark = data.marks.find((item) => item.studentId === reportStudent && item.examId === reportExam)

  const exportLeaderboard = async () => {
    if (!visibleRankedMarks.length) return notify('No results match the current leaderboard filters')
    const examName = marksExam === 'All' ? 'All exams' : data.exams.find((exam) => exam.id === marksExam)?.name || 'Selected exam'
    const scopeLabel = rankingScope === 'Institution' ? `${school.institutionType || 'Institution'}-wide` : `${rankingScope}-wise`
    await downloadBrandedPdf(`academic-leaderboard-${marksYear}-${rankingScope.toLowerCase()}.pdf`, {
      branding: { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature },
      title: 'Academic Performance Leaderboard',
      eyebrow: `${scopeLabel} ranking`,
      subtitle: `${examName} · ${marksYear === 'All' ? 'All academic years' : marksYear}`,
      details: [
        { label: classLabel, value: marksClass === 'All' ? `All ${classLabel.toLowerCase()}s` : marksClass },
        { label: sectionLabel, value: marksSection === 'All' ? `All ${sectionLabel.toLowerCase()}s` : marksSection },
        { label: 'Ranking scope', value: scopeLabel },
        { label: 'Results included', value: String(visibleRankedMarks.length) },
      ],
      table: {
        headers: ['Rank', 'Student', `${classLabel} / ${sectionLabel}`, 'Exam', 'Score', '%', 'Grade'],
        rows: visibleRankedMarks.map((row) => [`#${row.rank}`, `${row.student.name}\n${row.student.admissionNo}`, `${row.student.className}-${row.student.section}`, row.examName, `${row.total.obtained}/${row.total.maximum}`, row.total.percentage.toFixed(1), gradeFor(row.total.percentage)]),
        columnWidths: [0.55, 1.7, 1.1, 1.55, 0.9, 0.6, 0.65],
        aligns: ['center', 'left', 'center', 'left', 'center', 'right', 'center'],
      },
      metrics: topPerformers.map((row) => ({ label: `Rank #${row.rank}`, value: row.student.name, subtext: `${row.total.percentage.toFixed(1)}% · ${row.student.className}-${row.student.section}` })),
      note: `Ranks use percentage scores. Equal percentages receive the same rank within the selected ${sectionLabel.toLowerCase()}, ${classLabel.toLowerCase()}, or institution scope for each exam.`,
      footer: 'Academic leaderboard generated by EduPro from saved marks records.',
    })
    notify('Academic leaderboard PDF downloaded')
  }

  return <div className="module"><ModuleHero icon={BookOpen} eyebrow={`${roleLabel(session.role)} workspace`} title="Academics" text={`Configure exams and subjects, enter marks student-wise or ${classLabel.toLowerCase()}-wise, compare ${sectionLabel.toLowerCase()} and ${classLabel.toLowerCase()} rankings, and generate report cards.`} /><div className="module-stats"><Stat value={String(data.exams.length)} label="Exam cycles" /><Stat value={String(teacher ? teacher.assignedClasses.length : classSections.length)} label={teacher ? 'My assigned groups' : `${classLabel} / ${sectionLabel} groups`} /><Stat value={String(data.marks.length)} label="Student results" /></div><Tabs value={tab} values={['Exams', 'Subjects', 'Marks', 'Report card']} setValue={(value) => setTab(value as typeof tab)} />
    {tab === 'Exams' && <section className="panel"><div className="panel-head"><h2>Exam configuration</h2>{canConfigure && <button className="button primary" onClick={() => setExamOpen(true)}><Plus size={15} />Add exam</button>}</div><div className="table-scroll"><table><thead><tr><th>Exam</th><th>Frequency</th><th>Period</th><th>Academic year</th><th>Weight</th>{canConfigure && <th>Action</th>}</tr></thead><tbody>{data.exams.map((exam) => <tr key={exam.id}><td><b>{exam.name}</b></td><td>{exam.frequency}</td><td>{exam.period}</td><td>{exam.academicYear}</td><td>{exam.weightage}%</td>{canConfigure && <td><button className="icon-small danger-action" title="Delete exam" onClick={async () => { if (!window.confirm(`Delete ${exam.name}? Marks for this exam will also be removed.`)) return; const saved = await commit((next) => { next.data[school.id].exams = next.data[school.id].exams.filter((item) => item.id !== exam.id); next.data[school.id].marks = next.data[school.id].marks.filter((item) => item.examId !== exam.id) }, { action: `Deleted exam ${exam.name}`, entity: 'Exam', entityId: exam.id }); if (saved) notify('Exam removed') }}><Trash2 size={14} /></button></td>}</tr>)}</tbody></table></div>{!data.exams.length && <EmptyState title="No exams configured" text="Create monthly, quarterly, half-yearly, annual or custom exams." />}</section>}
    {tab === 'Subjects' && <section className="panel"><div className="panel-head"><h2>Subjects by {classLabel.toLowerCase()}</h2>{canConfigure && <button className="button primary" onClick={() => setSubjectOpen(true)}><Plus size={15} />Add subject</button>}</div><div className="subject-groups">{Object.entries(data.subjects).map(([key, subjects]) => <div className="subject-group" key={key}><b>{key}</b><div>{subjects.map((subject) => <span className="subject-pill" key={subject}>{subject}{canConfigure && <button title="Remove subject" onClick={async () => { const saved = await commit((next) => { next.data[school.id].subjects[key] = next.data[school.id].subjects[key].filter((item) => item !== subject) }, { action: `Removed ${subject} from ${key}`, entity: 'Subject' }); if (saved) notify('Subject removed') }}>×</button>}</span>)}</div></div>)}</div>{!Object.keys(data.subjects).length && <EmptyState title="No subjects configured" text={`Add subjects for each ${classLabel.toLowerCase()} and ${sectionLabel.toLowerCase()}.`} />}</section>}
    {tab === 'Marks' && <>
      <section className="panel academic-filter-panel"><div className="panel-head"><div><h2>Marks & ranking</h2><p className="panel-subcopy">{`Filter results, see who stands first in each ${sectionLabel.toLowerCase()} or ${classLabel.toLowerCase()}, and export the current leaderboard.`}</p></div><div className="table-tools"><button className="button secondary" onClick={() => setBulkMarksOpen(true)}><Users size={15} />{classLabel}-wise marks</button><button className="button primary" onClick={() => setMarkOpen({})}><Plus size={15} />Add / update marks</button></div></div><div className="academic-filter-grid"><label>Academic year<select value={marksYear} onChange={(event) => setMarksYear(event.target.value)}><option value="All">All years</option>{markYears.map((year) => <option key={year}>{year}</option>)}</select></label><label>Exam<select value={marksExam} onChange={(event) => setMarksExam(event.target.value)}><option value="All">All exams</option>{data.exams.filter((exam) => marksYear === 'All' || exam.academicYear === marksYear).map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></label><label>{classLabel}<select value={marksClass} onChange={(event) => setMarksClass(event.target.value)}><option value="All">All {classLabel.toLowerCase()}s</option>{classes.map((item) => <option key={item}>{item}</option>)}</select></label><label>{sectionLabel}<select value={marksSection} onChange={(event) => setMarksSection(event.target.value)}><option value="All">All {sectionLabel.toLowerCase()}s</option>{sectionsForClass.map((item) => <option key={item}>{item}</option>)}</select></label><label>Ranking scope<select value={rankingScope} onChange={(event) => setRankingScope(event.target.value as typeof rankingScope)}><option value="Section">{sectionLabel}-wise rank</option><option value="Class">{classLabel}-wise rank</option><option value="Institution">Institution-wide rank</option></select></label><label>Show<select value={rankLimit} onChange={(event) => setRankLimit(event.target.value)}><option value="All">All ranks</option><option value="3">Top 3</option><option value="10">Top 10</option></select></label><label className="academic-search">Search<input placeholder="Student, admission, roll, teacher…" value={marksQuery} onChange={(event) => setMarksQuery(event.target.value)} /></label><button className="button secondary academic-export" onClick={exportLeaderboard}><Download size={15} />Leaderboard PDF</button></div></section>
      {!!topPerformers.length && <div className="leaderboard-podium">{topPerformers.map((row, index) => <section className="panel podium-card" key={`${row.mark.id}-${index}`}><span className={`rank-medal rank-${Math.min(3, row.rank)}`}>#{row.rank}</span><div><b>{row.student.name}</b><small>{row.student.className}-{row.student.section} · {row.examName}</small></div><strong>{row.total.percentage.toFixed(1)}%</strong></section>)}</div>}
      <section className="panel"><div className="panel-head"><h2>Performance leaderboard</h2><small>{visibleRankedMarks.length} result{visibleRankedMarks.length === 1 ? '' : 's'} shown · ranks calculated {rankingScope.toLowerCase()}-wise</small></div><div className="table-scroll"><table><thead><tr><th>Rank</th><th>Student</th><th>{classLabel} / {sectionLabel}</th><th>Exam</th><th>Total</th><th>Percentage</th><th>Entered by</th><th>Updated</th><th>Action</th></tr></thead><tbody>{visibleRankedMarks.map((row) => { const canEdit = session.role === 'School Admin' || row.mark.teacherId === session.teacherId; return <tr key={row.mark.id}><td><span className={`rank-badge ${row.rank <= 3 ? `top-${row.rank}` : ''}`}>#{row.rank}</span></td><td><Person name={row.student.name} sub={`${row.student.admissionNo} · Roll ${row.student.roll}`} /></td><td>{row.student.className}-{row.student.section}</td><td>{row.examName}</td><td>{row.total.obtained}/{row.total.maximum}</td><td><b>{row.total.percentage.toFixed(1)}%</b><small className="table-sub">Grade {gradeFor(row.total.percentage)}</small></td><td>{row.mark.teacherName}</td><td>{new Date(row.mark.updatedAt).toLocaleDateString('en-IN')}</td><td>{canEdit ? <button className="icon-small" title="Edit marks" onClick={() => setMarkOpen({ studentId: row.mark.studentId, examId: row.mark.examId })}><Edit3 size={14} /></button> : <span className="table-lock">View only</span>}</td></tr> })}</tbody></table></div>{!visibleRankedMarks.length && <EmptyState title="No marks match these filters" text={`Choose another exam, ${classLabel.toLowerCase()}, ${sectionLabel.toLowerCase()} or ranking scope.`} />}</section>
    </>}
    {tab === 'Report card' && <section className="panel"><div className="report-selectors report-selectors-three"><label>{classLabel} / {sectionLabel}<select value={reportClass} onChange={(event) => setReportClass(event.target.value)}><option value="All">All groups</option>{classSections.map((item) => <option key={item}>{item}</option>)}</select></label><label>Student<select value={reportStudent} onChange={(event) => setReportStudent(event.target.value)}>{reportStudents.map((student) => <option key={student.id} value={student.id}>{student.name} · {classKey(student)}</option>)}</select></label><label>Exam<select value={reportExam} onChange={(event) => setReportExam(event.target.value)}>{data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></label></div>{reportMark ? <ReportCard school={school} data={data} mark={reportMark} notify={notify} /> : <EmptyState title="No result available" text="Enter marks for this student and exam to generate the report card." />}</section>}
    {examOpen && <ExamForm school={school} data={data} close={() => setExamOpen(false)} save={saveExam} />}{subjectOpen && <SubjectForm school={school} data={data} close={() => setSubjectOpen(false)} save={async (classSection, rawSubject) => { const subject = canonicalSubjectName(rawSubject); if (data.subjects[classSection]?.some((item) => canonicalSubjectName(item) === subject)) return notify(`Subject already exists for this ${(school.classLabel || 'Class').toLowerCase()} / ${(school.sectionLabel || 'Section').toLowerCase()}`); const saved = await commit((next) => { if (!next.data[school.id].subjects[classSection]) next.data[school.id].subjects[classSection] = []; next.data[school.id].subjects[classSection].push(subject); next.data[school.id].subjectCatalog = uniqueSubjects([...(next.data[school.id].subjectCatalog || []), subject]) }, { action: `Added ${subject} to ${classSection}`, entity: 'Subject' }); if (saved) { setSubjectOpen(false); notify('Subject added') } }} />}{markOpen && <MarksForm school={school} data={data} session={session} preset={markOpen} close={() => setMarkOpen(null)} save={saveMark} notify={notify} />}{bulkMarksOpen && <BulkMarksForm school={school} data={data} session={session} close={() => setBulkMarksOpen(false)} save={saveMarksBatch} notify={notify} />}
  </div>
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
  const currentMonthKey = new Date().toISOString().slice(0, 7)
  const [monthKey, setMonthKey] = useState(months.find((month) => month.key === currentMonthKey)?.key || months[0]?.key || '')
  useEffect(() => {
    const nextMonths = academicMonthBuckets(year, school.academicStartMonth)
    setMonthKey((current) => nextMonths.some((month) => month.key === current) ? current : (nextMonths.find((month) => month.key === currentMonthKey)?.key || nextMonths[0]?.key || ''))
  }, [year, school.academicStartMonth, currentMonthKey])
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
  const selectedMonth = months.find((month) => month.key === monthKey) || months[0]
  const selectedAttendanceValues = attendance.filter((record) => record.date.slice(0, 7) === selectedMonth?.key).flatMap((record) => Object.values(record.records))
  const selectedPresent = selectedAttendanceValues.filter((value) => value === 'Present').length
  const selectedAttendancePct = selectedAttendanceValues.length ? Math.round((selectedPresent / selectedAttendanceValues.length) * 1000) / 10 : 0
  const selectedFeePayments = yearPayments.filter((payment) => payment.date.slice(0, 7) === selectedMonth?.key)
  const selectedFeeCollected = selectedFeePayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  const selectedMarks = marks.filter((mark) => { const updated = new Date(mark.updatedAt); return !Number.isNaN(updated.getTime()) && `${updated.getFullYear()}-${String(updated.getMonth() + 1).padStart(2, '0')}` === selectedMonth?.key })
  const selectedScores = selectedMarks.flatMap((mark) => Object.values(mark.scores))
  const selectedObtained = selectedScores.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
  const selectedMaximum = selectedScores.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
  const selectedAcademicAverage = selectedMaximum ? Math.round((selectedObtained / selectedMaximum) * 1000) / 10 : 0
  const selectedAdmissions = data.students.filter((student) => student.admissionDate.slice(0, 7) === selectedMonth?.key).length

  const yearComparison = years.slice().reverse().map((academicYear) => {
    const sessions = data.attendance.filter((record) => record.academicYear === academicYear).flatMap((record) => Object.values(record.records))
    const yearPresent = sessions.filter((value) => value === 'Present').length
    const yearAttendance = sessions.length ? Math.round((yearPresent / sessions.length) * 1000) / 10 : 0
    const yearMarks = data.marks.filter((mark) => mark.academicYear === academicYear).flatMap((mark) => Object.values(mark.scores))
    const yearObtained = yearMarks.reduce((sum, score) => sum + Number(score.obtained || 0), 0)
    const yearMaximum = yearMarks.reduce((sum, score) => sum + Number(score.maximum || 0), 0)
    return { label: academicYear, primary: yearAttendance, secondary: yearMaximum ? Math.round((yearObtained / yearMaximum) * 1000) / 10 : 0 }
  })

  return <div className="module"><ModuleHero icon={Activity} eyebrow={`${roleLabel(session.role)} workspace`} title="Analytics" text="Review academic-year trends across attendance, fee collection and student performance." />
    <section className="panel analytics-filter school-analytics-filter"><div><span>Academic year</span><select value={year} onChange={(event) => setYear(event.target.value)}>{years.map((item) => <option key={item}>{item}</option>)}</select></div><div><span>Monthly snapshot</span><select value={monthKey} onChange={(event) => setMonthKey(event.target.value)}>{months.map((month) => <option key={month.key} value={month.key}>{month.label} · {month.key}</option>)}</select></div><small>Analytics are calculated from the live records already stored in EduPro.</small></section>
    <div className="metrics"><Metric label="Students in year" value={String(yearStudents.length).padStart(3, '0')} delta={year} icon={Users} tone="indigo" /><Metric label="Attendance" value={`${attendancePct}%`} delta={`${present} present · ${absent} absent`} icon={CalendarCheck} tone="green" /><Metric label="Academic average" value={`${academicAverage}%`} delta={`${marks.length} result records`} icon={BookOpen} tone="amber" /><Metric label="Fees collected" value={money(feeCollected)} delta={`${yearPayments.length} payments`} icon={WalletCards} tone="rose" /></div>
    {selectedMonth && <section className="panel school-monthly-snapshot"><div className="panel-head"><div><small className="eyebrow">MONTHLY ANALYTICS</small><h2>{selectedMonth.label} · {selectedMonth.key}</h2></div><small>Focused operational view for the selected month.</small></div><div className="monthly-snapshot"><div><span>Attendance</span><b>{selectedAttendancePct}%</b></div><div><span>Student fees collected</span><b>{money(selectedFeeCollected)}</b></div><div><span>Academic average</span><b>{selectedAcademicAverage}%</b></div><div><span>New admissions</span><b>{selectedAdmissions}</b></div></div><p className="analytics-note">{selectedFeePayments.length} fee payment(s) · {selectedMarks.length} result record(s) updated · {selectedAttendanceValues.length} attendance entries in this month.</p></section>}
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
  return <div className="module"><ModuleHero icon={BarChart3} eyebrow={`${roleLabel(session.role)} workspace`} title="Reports" text="Download CSV reports from the records stored in your institution workspace." /><div className="report-grid">{reports.map((report) => <section className="panel report-card" key={report.name}><div className="metric-icon indigo"><FileText size={18} /></div><h3>{report.name}</h3><p>{report.detail}</p><button className="button secondary" onClick={() => { report.action(); notify(`${report.name} downloaded`) }}><Download size={15} />Download CSV</button></section>)}</div><section className="panel"><Head title="Institution summary" /><div className="summary-list"><SummaryLine label="Institution" value={school.name} /><SummaryLine label="Academic year" value={school.activeAcademicYear} /><SummaryLine label="Students" value={String(data.students.length)} /><SummaryLine label="Teachers" value={String(data.teachers.length)} /><SummaryLine label="Attendance sessions" value={String(data.attendance.length)} />{session.role === 'School Admin' && <SummaryLine label="Payments" value={String(data.payments.length)} />}</div></section></div>
}

function HistoryModule({ school, data, session }: { school: School; data: SchoolData; session: Session }) {
  const [query, setQuery] = useState('')
  const [studentId, setStudentId] = useState<string | null>(null)
  const filtered = data.students.filter((student) => `${student.name} ${student.admissionNo} ${classKey(student)}`.toLowerCase().includes(query.toLowerCase()))
  return <div className="module"><ModuleHero icon={Activity} eyebrow={`${roleLabel(session.role)} workspace`} title="Student history" text="Open a student timeline spanning promotion, attendance, payments, marks, and documents." /><section className="panel"><div className="panel-head"><h2>Student histories</h2><div className="table-tools"><input placeholder="Search students" value={query} onChange={(event) => setQuery(event.target.value)} /></div></div>{filtered.map((student) => <div className="history-row" key={student.id}><Person name={student.name} sub={`${student.admissionNo} · Current ${classKey(student)}`} /><div className="history-badges"><span>{student.academicHistory.length} academic</span><span>{data.attendance.filter((record) => record.records[student.id]).length} attendance</span>{session.role === 'School Admin' && <span>{data.payments.filter((payment) => payment.studentId === student.id).length} payments</span>}<span>{data.marks.filter((mark) => mark.studentId === student.id).length} results</span></div><button className="small-action" onClick={() => setStudentId(student.id)}>Open history</button></div>)}</section>{studentId && <StudentProfileModal school={school} data={data} student={data.students.find((item) => item.id === studentId)!} canManage={false} showFinance={session.role === 'School Admin'} close={() => setStudentId(null)} />}</div>
}

function AuditModule({ db, data, session }: { db: EduFlowDB; data?: SchoolData; session: Session }) {
  const [query, setQuery] = useState('')
  const events = session.role === 'Administrator' ? db.schools.flatMap((school) => (db.data[school.id]?.audit ?? []).map((event) => ({ ...event, school: school.name }))) : (data?.audit ?? []).map((event) => ({ ...event, school: '' }))
  const filtered = events.filter((event) => `${event.user} ${roleLabel(event.role)} ${event.action} ${event.entity} ${event.school}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.time - a.time)
  return <div className="module"><ModuleHero icon={ShieldCheck} eyebrow={`${roleLabel(session.role)} workspace`} title="Audit" text="Accountability for student, attendance, finance, teacher and academic changes." /><section className="panel"><div className="panel-head"><h2>Audit events</h2><div className="table-tools"><input placeholder="Search audit" value={query} onChange={(event) => setQuery(event.target.value)} /></div></div><div className="table-scroll"><table><thead><tr><th>User</th><th>Role</th><th>Action</th><th>Entity</th><th>Time</th></tr></thead><tbody>{filtered.map((event) => <tr key={event.id}><td><Person name={event.user} sub={event.school || roleLabel(event.role)} /></td><td>{roleLabel(event.role)}</td><td>{event.action}</td><td>{event.entity}</td><td>{new Date(event.time).toLocaleString('en-IN')}</td></tr>)}</tbody></table></div>{!filtered.length && <EmptyState title="No audit events" text="Important changes will be recorded automatically." />}</section></div>
}


function CalendarModule({ db, school, session, notify }: { db: EduFlowDB; school?: School; session: Session; notify: Notify }) {
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [holidayStatus, setHolidayStatus] = useState<'built-in' | 'synced' | 'unavailable'>('built-in')
  const requestVersion = useRef(0)
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CalendarEvent | null>(null)
  const canManage = session.role === 'Administrator' || session.role === 'School Admin'
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0)
  const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
  const load = async () => {
    const version = ++requestVersion.current
    setLoading(true)
    setEvents([])
    try {
      const result = await api.calendar(iso(monthStart), iso(monthEnd))
      if (version !== requestVersion.current) return
      setEvents(result.events); setHolidayStatus(result.holidayStatus || 'built-in')
    } catch (error) { if (version === requestVersion.current) notify(error instanceof Error ? error.message : 'Unable to load calendar') }
    finally { if (version === requestVersion.current) setLoading(false) }
  }
  useEffect(() => { load(); return () => { requestVersion.current += 1 } }, [cursor.getFullYear(), cursor.getMonth()]) // eslint-disable-line react-hooks/exhaustive-deps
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
  const upcoming = events
  const canEditEvent = (event: CalendarEvent) => canManage && !event.isDefault && (session.role === 'Administrator' || event.schoolId === session.schoolId)
  return <div className="module"><ModuleHero icon={CalendarDays} eyebrow={`${roleLabel(session.role)} workspace`} title="Calendar" text="Plan holidays, examinations, meetings and institution events in one shared calendar." />
    <div className="calendar-defaults" role="status"><CalendarCheck size={19}/><div><b>Sundays & Indian holidays included</b><p>{loading ? 'Loading this month’s calendar…' : holidayStatus === 'synced' ? 'Nationwide public holidays are up to date. Add regional and institution holidays as needed.' : holidayStatus === 'unavailable' ? 'Holiday sync is temporarily unavailable. Sundays and Republic Day, Independence Day and Gandhi Jayanti are included.' : 'Sundays, Republic Day, Independence Day and Gandhi Jayanti are included. Additional public holidays appear when holiday sync is configured.'}</p></div><span className="calendar-default-badge">Automatic</span></div>
    <div className="calendar-toolbar"><div><button className="icon-small" aria-label="Previous month" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth()-1, 1))}>‹</button><b>{cursor.toLocaleString('en-IN',{month:'long',year:'numeric'})}</b><button className="icon-small" aria-label="Next month" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth()+1, 1))}>›</button></div>{canManage && <button className="button primary" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus size={15}/>Add event</button>}</div>
    <div className="calendar-layout"><section className="panel calendar-panel"><div className="calendar-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d)=><span key={d}>{d}</span>)}</div><div className="calendar-grid">{cells.map((day,index)=> day ? <div className={`calendar-cell ${iso(new Date(cursor.getFullYear(),cursor.getMonth(),day))===todayIso()?'today':''} ${eventForDay(day).some((event) => event.type === 'Holiday') ? 'holiday-cell' : ''}`} key={index}><strong>{day}</strong><div className="calendar-events">{eventForDay(day).slice(0,3).map((event)=><button key={event.id} className={`calendar-chip ${event.type.toLowerCase()}`} title={`${event.title}${event.isDefault ? " · Automatic holiday" : ""}`} onClick={() => canEditEvent(event) ? (setEditing(event),setFormOpen(true)) : notify(`${event.title} · ${formatDate(event.startDate)}`)}>{event.title}</button>)}{eventForDay(day).length>3 && <small>+{eventForDay(day).length-3} more</small>}</div></div> : <div className="calendar-cell muted-cell" key={index}/>)}</div></section>
      <section className="panel calendar-side"><Head title="This month"/><div className="calendar-upcoming">{loading ? <p className="empty-inline">Loading calendar…</p> : upcoming.length ? upcoming.map((event)=><div className="calendar-list-item" key={event.id}><div><span className={`event-dot ${event.type.toLowerCase()}`}/><div><b>{event.title}</b>{event.isDefault && <span className="calendar-default-label">Automatic holiday</span>}<small>{formatDate(event.startDate)}{event.endDate!==event.startDate?` – ${formatDate(event.endDate)}`:''} · {event.type}</small>{session.role==='Administrator' && <small>{event.schoolId ? db.schools.find((s)=>s.id===event.schoolId)?.name || 'Institution' : 'All institutions'}</small>}</div></div>{canEditEvent(event) && <button className="icon-small danger-action" aria-label={`Delete ${event.title}`} onClick={()=>remove(event)}><Trash2 size={13}/></button>}</div>) : <EmptyState title="No events" text="Add holidays, exams or meetings for this month." />}</div></section></div>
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
  return <ModalPortal><div className="backdrop"><form className="modal" onSubmit={async(e)=>{e.preventDefault(); await save({title,description,type,startDate,endDate,allDay:true,schoolId:session.role==='Administrator'?(schoolId||undefined):school?.id})}}><ModalHead eyebrow="Institution calendar" title={existing?'Edit event':'Add event'} close={close}/><div className="form-grid"><Field label="Title"><input required value={title} onChange={(e)=>setTitle(e.target.value)}/></Field><Field label="Type"><select value={type} onChange={(e)=>setType(e.target.value as CalendarEvent['type'])}><option>Holiday</option><option>Event</option><option>Exam</option><option>Meeting</option><option>Reminder</option></select></Field><Field label="Start date"><input type="date" required value={startDate} onChange={(e)=>setStartDate(e.target.value)}/></Field><Field label="End date"><input type="date" required min={startDate} value={endDate} onChange={(e)=>setEndDate(e.target.value)}/></Field>{session.role==='Administrator' && <Field label="Applies to"><select value={schoolId} onChange={(e)=>setSchoolId(e.target.value)}><option value="">All institutions</option>{db.schools.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}<Field label="Description"><input value={description} onChange={(e)=>setDescription(e.target.value)} placeholder="Optional notes"/></Field></div><ModalFooter close={close} submit={existing?'Save changes':'Add to calendar'}/></form></div></ModalPortal>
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

  const runImport = async () => {
    if (session.role !== 'School Admin') return notify('Only Institution Admin can import institution records')
    if (!preview) return notify('Choose an Excel or CSV file first')
    if (!navigator.onLine) return notify('Bulk onboarding requires an online connection so records and teacher accounts are saved to the database')
    if (!preview.students.length && !preview.teachers.length) return notify('No valid rows are ready to import')
    const studentLimit = Math.max(1, Number(school.studentLimit || 200))
    const currentActive = data.students.filter((student) => student.status !== 'Archived').length
    const newActiveStudents = preview.students.filter((incoming) => incoming.status !== 'Archived' && !data.students.some((current) => current.admissionNo.toLowerCase() === incoming.admissionNo.toLowerCase())).length
    if (currentActive + newActiveStudents > studentLimit) return notify(`Import would exceed the ${studentLimit}-student plan cap. Upgrade the institution plan or reduce the student rows.`)

    const generated: GeneratedTeacherCredential[] = []
    let importedStudents = 0
    let importedTeachers = 0
    let skipped = 0

    const saved = await commit((next) => {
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
      target.notifications.unshift({ id: uid('notice'), title: 'Institution data import completed', detail: `${importedStudents} students and ${importedTeachers} teachers imported${skipped ? ` · ${skipped} skipped` : ''}`, section: importedStudents ? 'Students' : 'Teachers', read: false, createdAt: Date.now() })
    })
    if (!saved) return

    setCredentials(generated)
    setComplete({ students: importedStudents, teachers: importedTeachers, skipped })
    notify(`Bulk import complete · ${importedStudents} students · ${importedTeachers} teachers${skipped ? ` · ${skipped} skipped` : ''}`)
  }

  return <ModalPortal><div className="backdrop"><div className="modal modal-wide bulk-import-modal"><ModalHead eyebrow="Institution onboarding" title="Import students & teachers" close={close} />
    <div className="bulk-import-intro"><div><b>Move an existing institution into EduPro in minutes.</b><p>Upload one Excel workbook with <strong>Students</strong> and <strong>Teachers</strong> sheets, or upload a separate Student/Teacher CSV. EduPro validates the rows before anything is saved.</p></div><div className="bulk-template-actions"><button className="button secondary" type="button" onClick={() => downloadBulkImportWorkbookTemplate(school)}><Download size={15} />Excel format</button><button className="button secondary" type="button" onClick={() => downloadStudentCsvTemplate(school)}><Download size={15} />Student CSV</button><button className="button secondary" type="button" onClick={() => downloadTeacherCsvTemplate(school)}><Download size={15} />Teacher CSV</button></div></div>
    <input ref={inputRef} hidden type="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={(event) => selectFile(event.target.files?.[0])} />
    <button className="bulk-drop" type="button" onClick={() => inputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); selectFile(event.dataTransfer.files?.[0]) }}><Upload size={24} /><b>{busy ? 'Reading file…' : preview ? preview.filename : 'Choose or drop Excel / CSV file'}</b><span>.xlsx, .xls or .csv · file is parsed in the browser before import</span></button>
    {preview && <>
      <div className="bulk-summary"><div><b>{preview.students.length}</b><span>Student rows ready</span></div><div><b>{preview.teachers.length}</b><span>Teacher rows ready</span></div><div><b>{preview.issues.filter((issue) => issue.level === 'Warning').length}</b><span>Warnings</span></div><div><b>{preview.issues.filter((issue) => issue.level === 'Error').length}</b><span>Invalid rows</span></div></div>
      <div className="bulk-options"><div><b>Duplicate handling</b><span>{existingStudentCount + existingTeacherCount} uploaded record(s) already match EduPro.</span></div><select value={mode} onChange={(event) => setMode(event.target.value as ImportMode)}><option value="Skip">Skip existing records</option><option value="Update">Update matching records</option></select></div>
      {!!preview.detectedSheets.length && <div className="bulk-detected"><b>Detected</b>{preview.detectedSheets.map((item) => <span key={item}>{item}</span>)}</div>}
      <div className="bulk-preview-grid">
        <section><div className="section-title-row"><div><small className="eyebrow">STUDENTS</small><h3>Preview</h3></div></div>{preview.students.slice(0, 5).map((student) => <div className="bulk-preview-row" key={student.id}><div><b>{student.name}</b><span>{student.admissionNo} · {classKey(student)}</span></div><span>{student.feePlan} · {money(student.annualFee)}</span></div>)}{!preview.students.length && <p className="empty-inline">No student sheet detected.</p>}{preview.students.length > 5 && <p className="empty-inline">+ {preview.students.length - 5} more student rows</p>}</section>
        <section><div className="section-title-row"><div><small className="eyebrow">TEACHERS</small><h3>Preview</h3></div></div>{preview.teachers.slice(0, 5).map((teacher) => <div className="bulk-preview-row" key={teacher.id}><div><b>{teacher.name}</b><span>{teacher.employeeId} · {teacher.email}</span></div><span>{teacher.subjects.join(', ') || 'No subjects'}</span></div>)}{!preview.teachers.length && <p className="empty-inline">No teacher sheet detected.</p>}{preview.teachers.length > 5 && <p className="empty-inline">+ {preview.teachers.length - 5} more teacher rows</p>}</section>
      </div>
      {!!preview.issues.length && <div className="bulk-issues"><b>Validation notes</b>{preview.issues.slice(0, 12).map((issue, index) => <div className={issue.level === 'Error' ? 'bulk-issue error' : 'bulk-issue warning'} key={`${issue.entity}-${issue.row || 0}-${index}`}><span>{issue.level}</span><p>{issue.entity}{issue.row ? ` row ${issue.row}` : ''}: {issue.message}</p></div>)}{preview.issues.length > 12 && <small>+ {preview.issues.length - 12} additional validation notes</small>}</div>}
    </>}
    {complete && <div className="bulk-complete"><ShieldCheck size={20} /><div><b>Import saved to EduPro</b><span>{complete.students} students · {complete.teachers} teachers · {complete.skipped} skipped</span>{credentials.length > 0 && <button className="text-button" type="button" onClick={() => downloadTeacherCredentialCsv(credentials, school)}>Download {credentials.length} teacher login credential{credentials.length === 1 ? '' : 's'}</button>}</div></div>}
    <div className="modal-footer"><button className="button secondary" type="button" onClick={close}>{complete ? 'Done' : 'Cancel'}</button><button className="button primary" type="button" disabled={!preview || busy || Boolean(complete)} onClick={runImport}><Upload size={15} />{complete ? 'Imported' : 'Import valid records'}</button></div>
  </div></div></ModalPortal>
}

function StudentForm({ school, existing, close, save }: { school: School; existing?: Student; close: () => void; save: (student: Student) => void }) {
  const [form, setForm] = useState<Student>(existing ?? { id: uid('stu'), admissionNo: `${school.code}-${String(Date.now()).slice(-5)}`, name: '', dob: '', gender: 'Male', className: 'Grade 8', section: 'A', roll: '', admissionDate: new Date().toISOString().slice(0, 10), parentName: '', parentPhone: '', parentEmail: '', address: '', feePlan: 'Monthly', annualFee: 0, admissionFee: 0, vehicleFee: 0, usesTransport: false, feeStartMonth: school.academicStartMonth, installmentMode: 'Auto', customInstallmentAmount: 0, status: 'Active', documents: [], academicHistory: [] })
  const [admissionFeeEnabled, setAdmissionFeeEnabled] = useState(Number(existing?.admissionFee || 0) > 0)
  const [transportEnabled, setTransportEnabled] = useState(Boolean(existing?.usesTransport || Number(existing?.vehicleFee || 0) > 0))
  const patch = (key: keyof Student, value: Student[keyof Student]) => setForm((current) => ({ ...current, [key]: value }))
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    save({ ...form, admissionFee: admissionFeeEnabled ? Math.max(0, Number(form.admissionFee || 0)) : 0, usesTransport: transportEnabled, vehicleFee: transportEnabled ? Math.max(0, Number(form.vehicleFee || 0)) : 0 })
  }
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow={existing ? 'Edit record' : 'New admission'} title={existing ? 'Edit student' : 'Add student'} close={close} /><div className="form-grid"><Field label="Admission number"><input required value={form.admissionNo} onChange={(event) => patch('admissionNo', event.target.value)} /></Field><Field label="Student name"><input required value={form.name} onChange={(event) => patch('name', event.target.value)} /></Field><Field label="Date of birth"><input type="date" value={form.dob} onChange={(event) => patch('dob', event.target.value)} /></Field><Field label="Gender"><select value={form.gender} onChange={(event) => patch('gender', event.target.value)}><option>Male</option><option>Female</option><option>Other</option></select></Field><Field label={school.classLabel || 'Class'}><input required value={form.className} onChange={(event) => patch('className', event.target.value)} placeholder="Grade 8" /></Field><Field label={school.sectionLabel || 'Section'}><input required value={form.section} onChange={(event) => patch('section', event.target.value)} placeholder="A" /></Field><Field label="Roll number"><input required value={form.roll} onChange={(event) => patch('roll', event.target.value)} /></Field><Field label="Admission date"><input type="date" value={form.admissionDate} onChange={(event) => patch('admissionDate', event.target.value)} /></Field><Field label="Parent / guardian"><input required value={form.parentName} onChange={(event) => patch('parentName', event.target.value)} /></Field><Field label="Parent phone"><input required value={form.parentPhone} onChange={(event) => patch('parentPhone', event.target.value)} /></Field><Field label="Parent email"><input type="email" value={form.parentEmail} onChange={(event) => patch('parentEmail', event.target.value)} /></Field><Field label="Address"><input value={form.address} onChange={(event) => patch('address', event.target.value)} /></Field><Field label="Fee plan"><select value={form.feePlan} onChange={(event) => patch('feePlan', event.target.value as Student['feePlan'])}><option>Monthly</option><option>Half-Yearly</option><option>Yearly</option></select></Field><Field label="Annual tuition / institution fee"><input type="number" min="0" required placeholder="Enter the annual fee for this student" value={form.annualFee || ''} onChange={(event) => patch('annualFee', Number(event.target.value))} /></Field><Field label="Optional admission fee"><label className="toggle-line"><input type="checkbox" checked={admissionFeeEnabled} onChange={(event) => setAdmissionFeeEnabled(event.target.checked)} /><span>Apply one-time admission fee</span></label>{admissionFeeEnabled && <input type="number" min="0" required placeholder="Admission fee" value={form.admissionFee || ''} onChange={(event) => patch('admissionFee', Number(event.target.value))} />}</Field><Field label="Optional vehicle / transport fee"><label className="toggle-line"><input type="checkbox" checked={transportEnabled} onChange={(event) => setTransportEnabled(event.target.checked)} /><span>Student uses transport</span></label>{transportEnabled && <input type="number" min="0" required placeholder="Annual transport fee" value={form.vehicleFee || ''} onChange={(event) => patch('vehicleFee', Number(event.target.value))} />}</Field><Field label="Installment calculation"><select value={form.installmentMode ?? 'Auto'} onChange={(event) => patch('installmentMode', event.target.value as Student['installmentMode'])}><option value="Auto">Auto from annual fee</option><option value="Custom">Custom planned installment</option></select></Field>{(form.installmentMode ?? 'Auto') === 'Custom' && form.feePlan !== 'Yearly' && <Field label="Planned installment amount"><input type="number" min="1" required max={form.feePlan === 'Monthly' ? Math.max(1, form.annualFee / 11) : form.annualFee} placeholder="Any planned amount, e.g. 1750" value={form.customInstallmentAmount || ''} onChange={(event) => patch('customInstallmentAmount', Number(event.target.value))} /></Field>}<Field label="Fee cycle start month"><select value={form.feeStartMonth} onChange={(event) => patch('feeStartMonth', Number(event.target.value))}>{monthOptions().map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></Field><Field label="Status"><select value={form.status} onChange={(event) => patch('status', event.target.value as Student['status'])}><option>Active</option><option>Archived</option></select></Field></div><p className="modal-copy">Admission fee is one-time. Vehicle/transport fee is optional and is scheduled once per academic year. Existing tuition installment behavior is unchanged.</p><ModalFooter close={close} submit={existing ? 'Save changes' : 'Admit student'} /></form></div></ModalPortal>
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
      const saved = await commit((next) => { next.data[school.id].students.find((item) => item.id === student.id)!.documents.push({ id: uid('doc'), name: file.name, type: file.type || 'Document', url: uploaded.url, publicId: uploaded.publicId, resourceType: uploaded.resourceType, uploadedAt: Date.now() }) }, { action: `Uploaded ${file.name} for ${student.name}`, entity: 'Document', entityId: student.id })
      if (saved) notify?.('Document uploaded and linked to the student')
    } catch (error) { notify?.(error instanceof Error ? error.message : 'Document upload failed') }
  }
  return createPortal(<div className="backdrop student-profile-backdrop"><div className="modal modal-wide student-profile-modal"><ModalHead eyebrow={`${student.admissionNo} · ${classKey(student)}`} title={student.name} close={close} /><Tabs value={tab} values={showFinance ? ['Profile', 'Attendance', 'Fees', 'Academics', 'Documents'] : ['Profile', 'Attendance', 'Academics', 'Documents']} setValue={(value) => setTab(value as typeof tab)} />{tab === 'Profile' && <div className="profile-grid"><SummaryLine label="Parent / guardian" value={student.parentName} /><SummaryLine label="Phone" value={student.parentPhone} /><SummaryLine label="Email" value={student.parentEmail || '—'} /><SummaryLine label="Admission date" value={formatDate(student.admissionDate)} />{showFinance && <><SummaryLine label="Fee plan" value={`${student.feePlan} · ${money(student.annualFee)}/year`} /><SummaryLine label="Admission fee" value={Number(student.admissionFee || 0) > 0 ? money(Number(student.admissionFee)) : 'Not applied'} /><SummaryLine label="Vehicle / transport" value={student.usesTransport && Number(student.vehicleFee || 0) > 0 ? money(Number(student.vehicleFee)) : 'Not applied'} /></>}<SummaryLine label="Status" value={student.status} /><div className="profile-history-block"><b>Academic history</b>{student.academicHistory.length ? student.academicHistory.map((item, index) => <div className="history-item" key={`${item.academicYear}-${index}`}><span>{item.academicYear}</span><strong>{item.className}-{item.section}</strong><small>{item.status} · {formatDate(item.date)}</small></div>) : <p className="empty-inline">No previous academic records.</p>}</div></div>}{tab === 'Attendance' && <div><div className="mini-metrics"><MiniMetric label="Present" value={String(attendance.filter((record) => record.records[student.id] === 'Present').length)} /><MiniMetric label="Absent" value={String(attendance.filter((record) => record.records[student.id] === 'Absent').length)} /><MiniMetric label="Late" value={String(attendance.filter((record) => record.records[student.id] === 'Late').length)} /><MiniMetric label="Leave" value={String(attendance.filter((record) => record.records[student.id] === 'Leave').length)} /></div>{attendance.map((record) => <div className="history-item" key={record.id}><span>{formatDate(record.date)}</span><strong>{record.records[student.id]}</strong><small>Marked by {record.teacherName}</small></div>)}{!attendance.length && <EmptyState title="No attendance history" text="Attendance sessions will appear here." />}</div>}{tab === 'Fees' && <div>{payments.map((payment) => <div className="history-item" key={payment.id}><span>{payment.receiptNo}</span><strong>{payment.installmentLabel} · {money(payment.amount)}</strong><small>{formatDate(payment.date)} · {payment.method}</small></div>)}{!payments.length && <EmptyState title="No fee history" text="Payments will appear here." />}</div>}{tab === 'Academics' && <div>{marks.map((mark) => { const exam = data.exams.find((item) => item.id === mark.examId); const total = markTotals(mark); return <div className="history-item" key={mark.id}><span>{exam?.name ?? 'Exam'}</span><strong>{total.percentage.toFixed(1)}% · Grade {gradeFor(total.percentage)}</strong><small>{Object.entries(mark.scores).map(([subject, score]) => `${subject} ${score.obtained}/${score.maximum}`).join(' · ')}</small></div> })}{!marks.length && <EmptyState title="No exam history" text="Saved marks will appear here." />}</div>}{tab === 'Documents' && <div>{canManage && <div className="document-actions"><input ref={fileRef} type="file" hidden onChange={(event) => upload(event.target.files?.[0])} /><button className="button primary" onClick={() => fileRef.current?.click()}><Upload size={15} />Upload document</button></div>}{student.documents.map((document) => <div className="doc-row" key={document.id}><div><b>{document.name}</b><span>{document.type} · {new Date(document.uploadedAt).toLocaleDateString('en-IN')}</span></div><div className="row-actions">{(document.url || document.dataUrl) && <a className="icon-small" title="View" href={document.url || document.dataUrl} target="_blank" rel="noreferrer"><Eye size={14} /></a>}{canManage && commit && <button className="icon-small danger-action" title="Delete" onClick={async () => { try { if (document.publicId) await api.deleteFile(document.publicId, document.resourceType || 'image'); const saved = await commit((next) => { const target = next.data[school.id].students.find((item) => item.id === student.id)!; target.documents = target.documents.filter((item) => item.id !== document.id) }, { action: `Removed ${document.name} from ${student.name}`, entity: 'Document', entityId: student.id }); if (saved) notify?.('Document removed') } catch (error) { notify?.(error instanceof Error ? error.message : 'Unable to remove document') } }}><Trash2 size={14} /></button>}</div></div>)}{!student.documents.length && <EmptyState title="No documents uploaded" text="Upload student ID, birth certificate, transfer certificate or other records." />}</div>}</div></div>, document.body)
}

function PromotionModal({ school, student, close, promote }: { school: School; student: Student; close: () => void; promote: (values: { className: string; section: string; date: string }) => void }) {
  const gradeNumber = Number(student.className.match(/\d+/)?.[0] ?? 0)
  const [className, setClassName] = useState(gradeNumber ? `Grade ${gradeNumber + 1}` : student.className)
  const [section, setSection] = useState(student.section)
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  return <ModalPortal><div className="backdrop"><form className="modal" onSubmit={(event) => { event.preventDefault(); promote({ className, section, date }) }}><ModalHead eyebrow={`Current ${classKey(student)} · ${school.activeAcademicYear}`} title={`Promote ${student.name}`} close={close} /><div className="form-grid"><Field label={`New ${school.classLabel || 'Class'}`}><input value={className} onChange={(event) => setClassName(event.target.value)} required /></Field><Field label={`New ${school.sectionLabel || 'Section'}`}><input value={section} onChange={(event) => setSection(event.target.value)} required /></Field><Field label="Promotion date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></Field><Field label="Current academic year"><input value={school.activeAcademicYear} disabled /></Field></div><ModalFooter close={close} submit="Promote student" /></form></div></ModalPortal>
}

function TeacherForm({ school, existing, data, close, save, notify }: { school: School; existing?: Teacher; data: SchoolData; close: () => void; save: (teacher: Teacher) => void; notify: Notify }) {
  const [form, setForm] = useState<Teacher>(existing ? { ...existing, password: '' } : { id: uid('tea'), employeeId: `T-${100 + data.teachers.length + 1}`, name: '', email: '', password: randomPassword(), phone: '', joiningDate: new Date().toISOString().slice(0, 10), subjects: [], assignedClasses: [], salary: 0, status: 'Active' })
  const catalog = institutionSubjects(data)
  const [subjects, setSubjects] = useState(uniqueSubjects(form.subjects))
  const [customSubject, setCustomSubject] = useState('')
  const [classes, setClasses] = useState(form.assignedClasses.join(', '))
  const patch = (key: keyof Teacher, value: Teacher[keyof Teacher]) => setForm((current) => ({ ...current, [key]: value }))
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!existing && form.password.length < 8) return notify('Temporary password must be at least 8 characters')
    if (form.password && form.password.length < 8) return notify('New password must be at least 8 characters')
    const custom = canonicalSubjectName(customSubject)
    save({ ...form, email: form.email.trim().toLowerCase(), employeeId: form.employeeId.trim(), name: form.name.trim(), subjects: uniqueSubjects([...subjects, ...(custom ? [custom] : [])]), assignedClasses: classes.split(',').map((item) => item.trim()).filter(Boolean) })
  }
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow={existing ? 'Edit staff account' : 'New staff account'} title={existing ? 'Edit teacher' : 'Add teacher'} close={close} /><div className="form-grid"><Field label="Employee ID"><input required value={form.employeeId} onChange={(event) => patch('employeeId', event.target.value)} /></Field><Field label="Teacher name"><input required value={form.name} onChange={(event) => patch('name', event.target.value)} /></Field><Field label="Email"><input required type="email" value={form.email} onChange={(event) => patch('email', event.target.value)} /></Field><Field label="Phone"><input required value={form.phone} onChange={(event) => patch('phone', event.target.value)} /></Field><Field label={existing ? 'New login password (optional)' : 'Login password'}><div className="inline-input"><input required={!existing} minLength={form.password ? 8 : undefined} value={form.password} onChange={(event) => patch('password', event.target.value)} placeholder={existing ? 'Leave blank to keep current password' : ''} /><button type="button" onClick={() => patch('password', randomPassword())}>Generate</button></div></Field><Field label="Joining date"><input type="date" value={form.joiningDate} onChange={(event) => patch('joiningDate', event.target.value)} /></Field><Field label="Institution subjects"><select multiple value={subjects} onChange={(event) => setSubjects(Array.from(event.target.selectedOptions, (option) => option.value))}>{catalog.map((subject) => <option key={subject}>{subject}</option>)}</select></Field><Field label="Add custom subject"><input value={customSubject} onChange={(event) => setCustomSubject(event.target.value)} placeholder="ROBOTICS" /><small>Custom names are standardized automatically.</small></Field><Field label={`Assigned ${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'} groups`}><input value={classes} onChange={(event) => setClasses(event.target.value)} placeholder="Grade 8-A, Grade 7-B" /></Field><Field label="Monthly salary"><input type="number" min="0" value={form.salary || ''} onChange={(event) => patch('salary', Number(event.target.value))} /></Field><Field label="Status"><select value={form.status} onChange={(event) => patch('status', event.target.value as Teacher['status'])}><option>Active</option><option>Inactive</option></select></Field></div><div className="credential-preview"><span>{existing ? 'Credential update' : 'Teacher login'}</span><b>{form.password ? `${form.email || 'teacher@email'} / ${form.password}` : 'Current password will remain unchanged'}</b>{form.password && <button type="button" onClick={() => { navigator.clipboard?.writeText(`${form.email}\n${form.password}`); notify('Credentials copied') }}>Copy credentials</button>}</div><ModalFooter close={close} submit="Save teacher" /></form></div></ModalPortal>
}


function SalaryModal({ teacher, data, session, close, pay }: { teacher: Teacher; data: SchoolData; session: Session; close: () => void; pay: (payment: SchoolData['salaries'][number]) => void }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [amount, setAmount] = useState(teacher.salary)
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [method, setMethod] = useState('Bank Transfer')
  const [reference, setReference] = useState('')
  const history = data.salaries.filter((item) => item.teacherId === teacher.id).sort((a, b) => b.month.localeCompare(a.month))
  return <ModalPortal><div className="backdrop"><div className="modal modal-wide"><ModalHead eyebrow={`${teacher.employeeId} · ${money(teacher.salary)}/month`} title={`${teacher.name} · Salary`} close={close} /><div className="salary-layout"><form onSubmit={(event) => { event.preventDefault(); pay({ id: uid('salary'), teacherId: teacher.id, month, amount, date, method, reference, recordedBy: session.name }) }}><div className="form-grid"><Field label="Month"><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></Field><Field label="Amount"><input type="number" value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></Field><Field label="Payment date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Method"><select value={method} onChange={(event) => setMethod(event.target.value)}><option>Bank Transfer</option><option>Cash</option><option>UPI</option></select></Field><Field label="Reference"><input value={reference} onChange={(event) => setReference(event.target.value)} /></Field></div><button className="button primary salary-save">Record salary payment</button></form><div className="salary-history"><b>Payment history</b>{history.map((item) => <div className="history-item" key={item.id}><span>{item.month}</span><strong>{money(item.amount)}</strong><small>{formatDate(item.date)} · {item.method}</small></div>)}{!history.length && <p className="empty-inline">No salary payments yet.</p>}</div></div></div></div></ModalPortal>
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
  return <ModalPortal><div className="backdrop"><form className="modal" onSubmit={submit}><ModalHead eyebrow={`${student.admissionNo} · ${student.feePlan}`} title={`Record payment · ${student.name}`} close={close} />{selected ? <div className="form-grid"><Field label="Installment"><select value={key} onChange={(event) => setKey(event.target.value)}>{installments.map((row) => <option key={row.installment.key} value={row.installment.key}>{row.installment.label} · {money(row.installment.amount - row.paid)} due</option>)}</select></Field><Field label="Custom payment amount"><div className="inline-input"><input type="number" min="1" max={remaining} placeholder={`Enter up to ${money(remaining)}`} value={amount || ''} onChange={(event) => setAmount(Number(event.target.value))} /><button type="button" onClick={() => setAmount(remaining)}>Pay full due</button></div></Field><Field label="Date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Method"><select value={method} onChange={(event) => setMethod(event.target.value)}><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option><option>Other</option></select></Field><Field label="Reference"><input value={reference} onChange={(event) => setReference(event.target.value)} /></Field><Field label="Remaining after payment"><input value={money(Math.max(0, remaining - amount))} disabled /></Field></div> : <EmptyState title="All installments paid" text="There is no pending installment for this student." />}<ModalFooter close={close} submit="Save & generate receipt" disabled={!selected} /></form></div></ModalPortal>
}

function ReceiptModal({ school, data, payment, close, notify }: { school: School; data: SchoolData; payment: Payment; close: () => void; notify: Notify }) {
  const student = data.students.find((item) => item.id === payment.studentId)!
  const schedule = feeInstallments(student, school)
  const scheduleKeys = new Set(schedule.map((item) => item.key))
  const relevantPayments = data.payments.filter((item) => item.studentId === student.id && scheduleKeys.has(item.installmentKey))
  const paymentsBefore = relevantPayments.filter((item) => item.createdAt < payment.createdAt).reduce((sum, item) => sum + item.amount, 0)
  const paidTotal = relevantPayments.reduce((sum, item) => sum + item.amount, 0)
  const scheduledTotal = schedule.reduce((sum, item) => sum + item.amount, 0)
  const remaining = Math.max(0, scheduledTotal - paidTotal)
  const branding = { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature }
  const pdfInput: BrandedPdfInput = {
    branding,
    title: 'Fee Payment Receipt',
    eyebrow: 'Payment confirmation',
    subtitle: `${payment.receiptNo} · ${formatDate(payment.date)}`,
    details: [
      { label: 'Student', value: student.name },
      { label: 'Admission no.', value: student.admissionNo },
      { label: `${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`, value: classKey(student) },
      { label: 'Fee period', value: payment.installmentLabel },
      { label: 'Payment date', value: formatDate(payment.date) },
      { label: 'Payment method', value: payment.method },
      { label: 'Reference', value: payment.reference || '—' },
      { label: 'Recorded by', value: payment.recordedBy },
    ],
    metrics: [
      { label: 'Scheduled fees', value: money(scheduledTotal) },
      { label: 'Previously paid', value: money(paymentsBefore) },
      { label: 'Balance remaining', value: money(remaining) },
    ],
    highlight: { label: 'Amount received', value: money(payment.amount), subtext: `${payment.installmentLabel} · ${payment.method}` },
    note: 'This receipt confirms the payment recorded above. Keep the receipt number for future fee reconciliation.',
    footer: `Payment receipt ${payment.receiptNo} · Generated by EduPro.`,
  }
  const shareText = `${school.name}\nFee Payment Receipt ${payment.receiptNo}\nStudent: ${student.name}\n${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}: ${classKey(student)}\nFee period: ${payment.installmentLabel}\nAmount: ${money(payment.amount)}\nRemaining balance: ${money(remaining)}`
  const printHtml = `<div class="sheet"><div class="doc-head">${brandedHeaderHtml(branding)}<div class="doc-title"><b>Fee Payment Receipt</b><span>${escapeHtml(payment.receiptNo)}</span></div></div><div class="details"><div class="item"><span>Student</span><b>${escapeHtml(student.name)}</b></div><div class="item"><span>Admission no.</span><b>${escapeHtml(student.admissionNo)}</b></div><div class="item"><span>${escapeHtml(school.classLabel || 'Class')} / ${escapeHtml(school.sectionLabel || 'Section')}</span><b>${escapeHtml(classKey(student))}</b></div><div class="item"><span>Fee period</span><b>${escapeHtml(payment.installmentLabel)}</b></div><div class="item"><span>Payment date</span><b>${escapeHtml(formatDate(payment.date))}</b></div><div class="item"><span>Method</span><b>${escapeHtml(payment.method)}</b></div><div class="item"><span>Reference</span><b>${escapeHtml(payment.reference || '—')}</b></div><div class="item"><span>Recorded by</span><b>${escapeHtml(payment.recordedBy)}</b></div></div><div class="summary"><div><span>Scheduled fees</span><b>${escapeHtml(money(scheduledTotal))}</b></div><div><span>Previously paid</span><b>${escapeHtml(money(paymentsBefore))}</b></div><div><span>Current payment</span><b>${escapeHtml(money(payment.amount))}</b></div><div><span>Balance</span><b>${escapeHtml(money(remaining))}</b></div></div><div class="total"><span>Amount received</span><strong>${escapeHtml(money(payment.amount))}</strong></div>${brandedSignatureHtml(branding)}<p class="footer">Generated by EduPro · Receipt ${escapeHtml(payment.receiptNo)}.</p></div>`
  return <ModalPortal><div className="backdrop"><div className="modal modal-wide"><ModalHead eyebrow="Payment receipt" title={payment.receiptNo} close={close} /><div className="receipt-sheet modern-receipt"><div className="receipt-school">{school.logo ? <img className="receipt-logo" src={school.logo} alt="Institution logo" /> : <div className="brand-mark"><GraduationCap size={20} /></div>}<div><h2>{school.name}</h2><p>{school.address}</p></div><span className="receipt-number">{payment.receiptNo}</span></div><div className="receipt-grid"><SummaryLine label="Student" value={student.name} /><SummaryLine label={`${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`} value={classKey(student)} /><SummaryLine label="Admission no." value={student.admissionNo} /><SummaryLine label="Fee period" value={payment.installmentLabel} /><SummaryLine label="Payment date" value={formatDate(payment.date)} /><SummaryLine label="Method" value={payment.method} /><SummaryLine label="Reference" value={payment.reference || '—'} /><SummaryLine label="Recorded by" value={payment.recordedBy} /></div><div className="receipt-finance-summary"><div><span>Scheduled fees</span><b>{money(scheduledTotal)}</b></div><div><span>Previously paid</span><b>{money(paymentsBefore)}</b></div><div><span>Balance</span><b>{money(remaining)}</b></div></div><div className="receipt-total"><span>Amount paid</span><strong>{money(payment.amount)}</strong><small>{payment.installmentLabel} · {payment.method}</small></div>{school.principalSignature && <div className="receipt-signature"><img src={school.principalSignature} alt="Principal signature" /><span>{school.principalName || 'Principal / Authorized Signatory'}</span></div>}</div><div className="receipt-actions"><button className="button secondary" onClick={() => downloadBrandedPdf(`${payment.receiptNo}.pdf`, pdfInput)}><Download size={15} />Download PDF</button><button className="button secondary" onClick={() => { if (!printStandaloneDocument(`${payment.receiptNo} · ${student.name}`, printHtml)) notify('Allow pop-ups to print this receipt') }}><Printer size={15} />Print receipt</button><button className="button secondary" onClick={async () => { try { const result = await shareBrandedPdf({ filename: `${payment.receiptNo}.pdf`, title: `${school.name} receipt`, text: shareText, input: pdfInput }); if (result === 'copied') notify('Receipt summary copied') } catch { notify('Sharing was cancelled or unavailable') } }}><Share2 size={15} />Share receipt</button><button className="button primary" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank')}><Share2 size={15} />WhatsApp</button></div></div></div></ModalPortal>
}

function ExamForm({ school, data, close, save }: { school: School; data: SchoolData; close: () => void; save: (exam: Exam) => void }) {
  const [frequency, setFrequency] = useState<Exam['frequency']>('Monthly')
  const [period, setPeriod] = useState('August')
  const [custom, setCustom] = useState('')
  const [weightage, setWeightage] = useState(10)
  const catalog = institutionSubjects(data)
  const groups = [...new Set(data.students.filter((student) => student.status === 'Active').map(classKey))].sort()
  const [subjects, setSubjects] = useState<string[]>(catalog)
  const [classSections, setClassSections] = useState<string[]>(groups)
  const [customSubject, setCustomSubject] = useState('')
  const periods = frequency === 'Monthly' ? monthOptions().map((item) => item.label) : frequency === 'Quarterly' ? ['Q1', 'Q2', 'Q3', 'Q4'] : frequency === 'Half-Yearly' ? ['First Half', 'Second Half'] : frequency === 'Annual' ? ['Full Academic Year'] : []
  useEffect(() => { if (periods.length) setPeriod(periods[0]); else setPeriod('Custom') }, [frequency]) // eslint-disable-line react-hooks/exhaustive-deps
  const name = frequency === 'Custom' ? custom : frequency === 'Annual' ? `Annual Exam ${school.activeAcademicYear}` : `${frequency === 'Monthly' ? 'Monthly Test' : frequency === 'Quarterly' ? 'Quarterly Test' : 'Half-Yearly Exam'} - ${period}`
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={(event) => { event.preventDefault(); const customCanonical = canonicalSubjectName(customSubject); save({ id: uid('exam'), name, frequency, period: frequency === 'Custom' ? custom : period, academicYear: school.activeAcademicYear, weightage, status: 'Published', subjects: uniqueSubjects([...subjects, ...(customCanonical ? [customCanonical] : [])]), classSections }) }}><ModalHead eyebrow={school.activeAcademicYear} title="Add exam" close={close} /><div className="form-grid"><Field label="Exam frequency"><select value={frequency} onChange={(event) => setFrequency(event.target.value as Exam['frequency'])}><option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Annual</option><option>Custom</option></select></Field>{frequency === 'Custom' ? <Field label="Custom exam name"><input required value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="Pre-Board" /></Field> : <Field label={frequency === 'Monthly' ? 'Month' : frequency === 'Quarterly' ? 'Quarter' : frequency === 'Half-Yearly' ? 'Half' : 'Academic year'}><select value={period} onChange={(event) => setPeriod(event.target.value)}>{periods.map((item) => <option key={item}>{item}</option>)}</select></Field>}<Field label="Academic year"><input value={school.activeAcademicYear} disabled /></Field><Field label="Weightage %"><input type="number" min="0" max="100" value={weightage} onChange={(event) => setWeightage(Number(event.target.value))} /></Field><Field label="Classes / sections"><select multiple value={classSections} onChange={(event) => setClassSections(Array.from(event.target.selectedOptions, (option) => option.value))}>{groups.map((group) => <option key={group}>{group}</option>)}</select></Field><Field label="Subjects"><select multiple value={subjects} onChange={(event) => setSubjects(Array.from(event.target.selectedOptions, (option) => option.value))}>{catalog.map((subject) => <option key={subject}>{subject}</option>)}</select></Field><Field label="Add custom subject"><input value={customSubject} onChange={(event) => setCustomSubject(event.target.value)} placeholder="ROBOTICS" /></Field></div><div className="exam-preview"><span>Exam name</span><b>{name || 'Enter exam details'}</b><small>{classSections.length} groups · {subjects.length + (customSubject.trim() ? 1 : 0)} subjects</small></div><ModalFooter close={close} submit="Create exam" disabled={!name || !classSections.length || (!subjects.length && !customSubject.trim())} /></form></div></ModalPortal>
}

function SubjectForm({ school, data, close, save }: { school: School; data: SchoolData; close: () => void; save: (classSection: string, subject: string) => void }) {
  const classes = [...new Set(data.students.map(classKey))].sort()
  const [classSection, setClassSection] = useState(classes[0] ?? '')
  const catalog = institutionSubjects(data)
  const [subject, setSubject] = useState(catalog[0] || '')
  const [custom, setCustom] = useState('')
  return <ModalPortal><div className="backdrop"><form className="modal" onSubmit={(event) => { event.preventDefault(); save(classSection, canonicalSubjectName(custom || subject)) }}><ModalHead eyebrow={`${school.classLabel || 'Class'} curriculum`} title="Add subject" close={close} /><div className="form-grid"><Field label={`${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`}><select value={classSection} onChange={(event) => setClassSection(event.target.value)}>{classes.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Institution subject"><select value={subject} onChange={(event) => setSubject(event.target.value)}><option value="">Select subject</option>{catalog.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Or add custom subject"><input value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="ROBOTICS" /><small>Aliases are standardized; “eng” becomes “ENGLISH”.</small></Field></div><ModalFooter close={close} submit="Add subject" disabled={!classSection || (!subject && !custom.trim())} /></form></div></ModalPortal>
}

function MarksForm({ school, data, session, preset, close, save, notify }: { school: School; data: SchoolData; session: Session; preset: { studentId?: string; examId?: string }; close: () => void; save: (mark: MarkRecord) => void; notify: Notify }) {
  const activeStudents = data.students.filter((item) => item.status === 'Active')
  const classSections = [...new Set(activeStudents.map(classKey))].sort()
  const presetStudent = preset.studentId ? activeStudents.find((item) => item.id === preset.studentId) : undefined
  const currentTeacher = session.teacherId ? data.teachers.find((item) => item.id === session.teacherId) : undefined
  const orderedClassSections = [...new Set([...(currentTeacher?.assignedClasses || []).filter((item) => classSections.includes(item)), ...classSections])]
  const [classSection, setClassSection] = useState(presetStudent ? classKey(presetStudent) : orderedClassSections[0] ?? '')
  const studentsInGroup = activeStudents.filter((item) => !classSection || classKey(item) === classSection)
  const [studentId, setStudentId] = useState(preset.studentId ?? studentsInGroup[0]?.id ?? activeStudents[0]?.id ?? '')
  const [examId, setExamId] = useState(preset.examId ?? data.exams[0]?.id ?? '')
  const [teacherId, setTeacherId] = useState(session.teacherId ?? data.teachers[0]?.id ?? '')
  const student = data.students.find((item) => item.id === studentId)
  const subjects = student ? data.subjects[classKey(student)] ?? [] : []
  const existing = data.marks.find((item) => item.studentId === studentId && item.examId === examId)
  const lockedForTeacher = session.role === 'Teacher' && Boolean(existing) && existing?.teacherId !== session.teacherId
  const [scores, setScores] = useState<MarkRecord['scores']>(existing?.scores ?? {})

  useEffect(() => {
    if (!studentsInGroup.some((item) => item.id === studentId)) setStudentId(studentsInGroup[0]?.id ?? '')
  }, [classSection, studentsInGroup.map((item) => item.id).join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const current = data.marks.find((item) => item.studentId === studentId && item.examId === examId); setScores(current?.scores ?? {}) }, [studentId, examId, data.marks])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!student || !examId || !teacherId) return notify('Select student, exam and teacher')
    if (lockedForTeacher) return notify(`These marks were entered by ${existing?.teacherName || 'another user'}. An Institution Admin can update or reassign them.`)
    if (!subjects.length) return notify('No subjects configured for this class')
    if (subjects.some((subject) => (scores[subject]?.obtained ?? 0) > (scores[subject]?.maximum ?? 100))) return notify('Marks obtained cannot exceed maximum marks')
    const teacher = data.teachers.find((item) => item.id === teacherId)
    if (!teacher) return notify('Select a valid teacher')
    save({ id: existing?.id ?? uid('mark'), studentId, examId, academicYear: data.exams.find((exam) => exam.id === examId)?.academicYear || school.activeAcademicYear, scores: Object.fromEntries(subjects.map((subject) => [subject, scores[subject] ?? { obtained: 0, maximum: 100 }])), teacherId: teacher.id, teacherName: teacher.name, updatedAt: Date.now() })
  }
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow={school.activeAcademicYear} title="Enter marks" close={close} /><div className="form-grid marks-selectors"><Field label={`${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`}><select value={classSection} onChange={(event) => setClassSection(event.target.value)}>{orderedClassSections.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Student"><select value={studentId} onChange={(event) => setStudentId(event.target.value)}>{studentsInGroup.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.admissionNo}</option>)}</select></Field><Field label="Exam"><select value={examId} onChange={(event) => setExamId(event.target.value)}>{data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></Field><Field label="Entered by"><select value={teacherId} disabled={session.role === 'Teacher'} onChange={(event) => setTeacherId(event.target.value)}>{data.teachers.filter((item) => item.status === 'Active').map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></Field></div>{lockedForTeacher && <p className="notice-inline locked-notice">View-only result: {existing?.teacherName || 'another user'} owns this marks record. Ask an Institution Admin to update it.</p>}<div className="marks-grid">{subjects.map((subject) => { const current = scores[subject] ?? { obtained: 0, maximum: 100 }; return <div className="marks-row" key={subject}><b>{subject}</b><label>Obtained<input type="number" min="0" disabled={lockedForTeacher} value={current.obtained} onChange={(event) => setScores((all) => ({ ...all, [subject]: { ...current, obtained: Number(event.target.value) } }))} /></label><label>Maximum<input type="number" min="1" disabled={lockedForTeacher} value={current.maximum} onChange={(event) => setScores((all) => ({ ...all, [subject]: { ...current, maximum: Number(event.target.value) } }))} /></label></div> })}{!subjects.length && <p className="notice-inline">Configure subjects for {student ? classKey(student) : 'this class'} before entering marks.</p>}</div><ModalFooter close={close} submit={lockedForTeacher ? 'View only' : 'Save marks'} disabled={!subjects.length || lockedForTeacher} /></form></div></ModalPortal>
}

function BulkMarksForm({ school, data, session, close, save, notify }: { school: School; data: SchoolData; session: Session; close: () => void; save: (marks: MarkRecord[]) => void; notify: Notify }) {
  const activeStudents = data.students.filter((item) => item.status === 'Active')
  const groups = [...new Set(activeStudents.map(classKey))].sort()
  const currentTeacher = session.teacherId ? data.teachers.find((item) => item.id === session.teacherId) : undefined
  const orderedGroups = [...new Set([...(currentTeacher?.assignedClasses || []).filter((item) => groups.includes(item)), ...groups])]
  const [classSection, setClassSection] = useState(orderedGroups[0] ?? '')
  const [examId, setExamId] = useState(data.exams[0]?.id ?? '')
  const [teacherId, setTeacherId] = useState(session.teacherId ?? data.teachers.find((item) => item.status === 'Active')?.id ?? '')
  const students = activeStudents.filter((item) => classKey(item) === classSection)
  const subjects = data.subjects[classSection] ?? []
  const [scores, setScores] = useState<Record<string, MarkRecord['scores']>>({})

  useEffect(() => {
    const next: Record<string, MarkRecord['scores']> = {}
    students.forEach((student) => {
      const existing = data.marks.find((item) => item.studentId === student.id && item.examId === examId)
      next[student.id] = Object.fromEntries(subjects.map((subject) => [subject, existing?.scores[subject] ?? { obtained: 0, maximum: 100 }]))
    })
    setScores(next)
  }, [classSection, examId, students.map((item) => item.id).join('|'), subjects.join('|'), data.marks]) // eslint-disable-line react-hooks/exhaustive-deps

  const isLocked = (studentId: string) => {
    const existing = data.marks.find((item) => item.studentId === studentId && item.examId === examId)
    return session.role === 'Teacher' && Boolean(existing) && existing?.teacherId !== session.teacherId
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!classSection || !examId || !teacherId) return notify(`Select ${(school.classLabel || 'Class').toLowerCase()} / ${(school.sectionLabel || 'Section').toLowerCase()}, exam and teacher`)
    if (!subjects.length) return notify(`No subjects are configured for ${classSection}`)
    const teacher = data.teachers.find((item) => item.id === teacherId)
    if (!teacher) return notify('Select a valid teacher')
    const editableStudents = students.filter((student) => !isLocked(student.id))
    for (const student of editableStudents) {
      for (const subject of subjects) {
        const score = scores[student.id]?.[subject] ?? { obtained: 0, maximum: 100 }
        if (score.maximum <= 0) return notify(`Maximum marks must be greater than zero for ${subject}`)
        if (score.obtained < 0 || score.obtained > score.maximum) return notify(`${student.name}: ${subject} marks must be between 0 and ${score.maximum}`)
      }
    }
    const exam = data.exams.find((item) => item.id === examId)
    save(editableStudents.map((student) => {
      const existing = data.marks.find((item) => item.studentId === student.id && item.examId === examId)
      return { id: existing?.id ?? uid('mark'), studentId: student.id, examId, academicYear: exam?.academicYear || school.activeAcademicYear, scores: scores[student.id] || {}, teacherId: teacher.id, teacherName: teacher.name, updatedAt: Date.now() }
    }))
  }

  return <ModalPortal><div className="backdrop"><form className="modal modal-xl" onSubmit={submit}><ModalHead eyebrow={`${school.classLabel || 'Class'}-wise academic entry`} title="Update marks for the whole group" close={close} /><div className="form-grid marks-selectors"><Field label={`${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`}><select value={classSection} onChange={(event) => setClassSection(event.target.value)}>{orderedGroups.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Exam"><select value={examId} onChange={(event) => setExamId(event.target.value)}>{data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></Field><Field label="Entered by"><select value={teacherId} disabled={session.role === 'Teacher'} onChange={(event) => setTeacherId(event.target.value)}>{data.teachers.filter((item) => item.status === 'Active').map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></Field></div><p className="panel-subcopy bulk-marks-copy">Enter or update all subject marks without leaving this screen. Existing records are pre-filled. Results owned by another teacher stay view-only for Teacher accounts.</p><div className="table-scroll bulk-marks-scroll"><table className="bulk-marks-table"><thead><tr><th>Student</th>{subjects.map((subject) => <th key={subject}>{subject}<small>Obtained / Max</small></th>)}<th>Status</th></tr></thead><tbody>{students.map((student) => { const locked = isLocked(student.id); const existing = data.marks.find((item) => item.studentId === student.id && item.examId === examId); return <tr key={student.id}><td><Person name={student.name} sub={`${student.admissionNo} · Roll ${student.roll}`} /></td>{subjects.map((subject) => { const current = scores[student.id]?.[subject] ?? { obtained: 0, maximum: 100 }; return <td key={subject}><div className="bulk-score-inputs"><input aria-label={`${student.name} ${subject} obtained`} type="number" min="0" disabled={locked} value={current.obtained} onChange={(event) => setScores((all) => ({ ...all, [student.id]: { ...(all[student.id] || {}), [subject]: { ...current, obtained: Number(event.target.value) } } }))} /><span>/</span><input aria-label={`${student.name} ${subject} maximum`} type="number" min="1" disabled={locked} value={current.maximum} onChange={(event) => setScores((all) => ({ ...all, [student.id]: { ...(all[student.id] || {}), [subject]: { ...current, maximum: Number(event.target.value) } } }))} /></div></td> })}<td>{locked ? <span className="table-lock">Owned by {existing?.teacherName}</span> : existing ? <Status value="Update" /> : <Status value="New" />}</td></tr> })}</tbody></table></div>{!students.length && <EmptyState title="No students in this group" text={`Add students or choose another ${(school.classLabel || 'Class').toLowerCase()} / ${(school.sectionLabel || 'Section').toLowerCase()}.`} />}{students.length > 0 && !subjects.length && <EmptyState title="No subjects configured" text={`Add subjects for ${classSection} before ${(school.classLabel || 'Class').toLowerCase()}-wise marks entry.`} />}<ModalFooter close={close} submit={`Save ${students.filter((student) => !isLocked(student.id)).length} result${students.filter((student) => !isLocked(student.id)).length === 1 ? '' : 's'}`} disabled={!students.length || !subjects.length} /></form></div></ModalPortal>
}

function ReportCard({ school, data, mark, notify }: { school: School; data: SchoolData; mark: MarkRecord; notify: Notify }) {
  const student = data.students.find((item) => item.id === mark.studentId)!
  const exam = data.exams.find((item) => item.id === mark.examId)!
  const total = markTotals(mark)
  const attendanceRecords = data.attendance.filter((record) => record.records[student.id])
  const attendancePresent = attendanceRecords.filter((record) => record.records[student.id] === 'Present').length
  const attendancePct = attendanceRecords.length ? Math.round(attendancePresent / attendanceRecords.length * 1000) / 10 : 0
  const ranks = markRankSummary(data, mark)
  const branding = { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature }
  const pdfInput: BrandedPdfInput = {
    branding,
    title: 'Student Report Card',
    eyebrow: `${school.activeAcademicYear} academic result`,
    subtitle: `${exam.name} · ${student.name}`,
    details: [
      { label: 'Student', value: student.name },
      { label: 'Admission no.', value: student.admissionNo },
      { label: `${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`, value: classKey(student) },
      { label: 'Exam', value: exam.name },
      { label: 'Academic year', value: mark.academicYear },
      { label: 'Marks entered by', value: mark.teacherName },
    ],
    table: {
      headers: ['Subject', 'Obtained', 'Maximum', 'Percentage', 'Grade'],
      rows: Object.entries(mark.scores).map(([subject, score]) => [subject, score.obtained, score.maximum, `${score.maximum ? (score.obtained / score.maximum * 100).toFixed(1) : '0.0'}%`, gradeFor(score.maximum ? score.obtained / score.maximum * 100 : 0)]),
      columnWidths: [2.25, 0.85, 0.85, 0.95, 0.75],
      aligns: ['left', 'center', 'center', 'right', 'center'],
    },
    metrics: [
      { label: 'Total score', value: `${total.obtained} / ${total.maximum}` },
      { label: 'Percentage', value: `${total.percentage.toFixed(1)}%` },
      { label: 'Overall grade', value: gradeFor(total.percentage) },
      { label: 'Attendance', value: `${attendancePct}%` },
      { label: `${school.sectionLabel || 'Section'} rank`, value: ranks.section ? `#${ranks.section.rank} of ${ranks.section.total}` : '—' },
      { label: `${school.classLabel || 'Class'} rank`, value: ranks.class ? `#${ranks.class.rank} of ${ranks.class.total}` : '—' },
      { label: 'Institution rank', value: ranks.institution ? `#${ranks.institution.rank} of ${ranks.institution.total}` : '—' },
    ],
    note: 'Ranks are calculated from saved results for the same exam. Equal percentages receive the same rank.',
    footer: `Official report card for ${student.name} · Generated by EduPro.`,
  }
  const shareText = `${school.name}\n${exam.name} Report Card\nStudent: ${student.name}\nClass: ${classKey(student)}\nPercentage: ${total.percentage.toFixed(1)}%\nGrade: ${gradeFor(total.percentage)}${ranks.section ? `\nSection rank: #${ranks.section.rank}` : ''}${ranks.class ? `\nClass rank: #${ranks.class.rank}` : ''}`
  const rows = Object.entries(mark.scores).map(([subject, score]) => `<tr><td>${escapeHtml(subject)}</td><td>${score.obtained}</td><td>${score.maximum}</td><td>${score.maximum ? (score.obtained / score.maximum * 100).toFixed(1) : '0.0'}%</td><td>${escapeHtml(gradeFor(score.maximum ? score.obtained / score.maximum * 100 : 0))}</td></tr>`).join('')
  const rankHtml = `<div class="rank-strip"><div><span>${escapeHtml(school.sectionLabel || 'Section')} rank</span><b>${ranks.section ? `#${ranks.section.rank} of ${ranks.section.total}` : '—'}</b></div><div><span>${escapeHtml(school.classLabel || 'Class')} rank</span><b>${ranks.class ? `#${ranks.class.rank} of ${ranks.class.total}` : '—'}</b></div><div><span>Institution rank</span><b>${ranks.institution ? `#${ranks.institution.rank} of ${ranks.institution.total}` : '—'}</b></div></div>`
  const printHtml = `<div class="sheet"><div class="doc-head">${brandedHeaderHtml(branding)}<div class="doc-title"><b>Student Report Card</b><span>${escapeHtml(exam.name)} · ${escapeHtml(mark.academicYear)}</span></div></div><div class="details"><div class="item"><span>Student</span><b>${escapeHtml(student.name)}</b></div><div class="item"><span>Admission no.</span><b>${escapeHtml(student.admissionNo)}</b></div><div class="item"><span>${escapeHtml(school.classLabel || 'Class')} / ${escapeHtml(school.sectionLabel || 'Section')}</span><b>${escapeHtml(classKey(student))}</b></div><div class="item"><span>Exam</span><b>${escapeHtml(exam.name)}</b></div></div><table><thead><tr><th>Subject</th><th>Obtained</th><th>Maximum</th><th>Percentage</th><th>Grade</th></tr></thead><tbody>${rows}</tbody></table><div class="summary"><div><span>Total</span><b>${total.obtained} / ${total.maximum}</b></div><div><span>Percentage</span><b>${total.percentage.toFixed(1)}%</b></div><div><span>Overall grade</span><b>${escapeHtml(gradeFor(total.percentage))}</b></div><div><span>Attendance</span><b>${attendancePct}%</b></div></div>${rankHtml}${brandedSignatureHtml(branding)}<p class="footer">Generated by EduPro · Official report card for ${escapeHtml(student.name)}.</p></div>`
  return <div className="report-sheet modern-report"><div className="report-head">{school.logo ? <img className="report-logo" src={school.logo} alt="Institution logo" /> : <div className="brand-mark"><GraduationCap size={20} /></div>}<div><h2>{school.name}</h2><p>{exam.name} · {mark.academicYear}</p></div><span className="report-chip">Report card</span></div><div className="report-student"><div><span>Student</span><b>{student.name}</b></div><div><span>Admission</span><b>{student.admissionNo}</b></div><div><span>{school.classLabel || 'Class'} / {school.sectionLabel || 'Section'}</span><b>{classKey(student)}</b></div></div><table><thead><tr><th>Subject</th><th>Obtained</th><th>Maximum</th><th>Percentage</th><th>Grade</th></tr></thead><tbody>{Object.entries(mark.scores).map(([subject, score]) => <tr key={subject}><td>{subject}</td><td>{score.obtained}</td><td>{score.maximum}</td><td>{score.maximum ? (score.obtained / score.maximum * 100).toFixed(1) : '0.0'}%</td><td>{gradeFor(score.maximum ? score.obtained / score.maximum * 100 : 0)}</td></tr>)}</tbody></table><div className="report-total"><div><span>Total</span><b>{total.obtained} / {total.maximum}</b></div><div><span>Percentage</span><b>{total.percentage.toFixed(1)}%</b></div><div><span>Overall grade</span><b>{gradeFor(total.percentage)}</b></div><div><span>Attendance</span><b>{attendancePct}%</b></div></div><div className="report-ranks"><div><span>{school.sectionLabel || 'Section'} rank</span><b>{ranks.section ? `#${ranks.section.rank}` : '—'}</b><small>{ranks.section ? `out of ${ranks.section.total}` : 'No comparison yet'}</small></div><div><span>{school.classLabel || 'Class'} rank</span><b>{ranks.class ? `#${ranks.class.rank}` : '—'}</b><small>{ranks.class ? `out of ${ranks.class.total}` : 'No comparison yet'}</small></div><div><span>Institution rank</span><b>{ranks.institution ? `#${ranks.institution.rank}` : '—'}</b><small>{ranks.institution ? `out of ${ranks.institution.total}` : 'No comparison yet'}</small></div></div>{school.principalSignature && <div className="receipt-signature"><img src={school.principalSignature} alt="Principal signature" /><span>{school.principalName || 'Principal / Authorized Signatory'}</span></div>}<div className="receipt-actions"><button className="button secondary" onClick={() => downloadBrandedPdf(`report-${student.admissionNo}-${exam.id}.pdf`, pdfInput)}><Download size={15} />Download PDF</button><button className="button secondary" onClick={() => { if (!printStandaloneDocument(`${student.name} · ${exam.name}`, printHtml)) notify('Allow pop-ups to print this report card') }}><Printer size={15} />Print report</button><button className="button primary" onClick={async () => { try { const result = await shareBrandedPdf({ filename: `report-${student.admissionNo}-${exam.id}.pdf`, title: `${school.name} report card`, text: shareText, input: pdfInput }); if (result === 'copied') notify('Report card summary copied') } catch { notify('Sharing was cancelled or unavailable') } }}><Share2 size={15} />Share report</button></div></div>
}

function SearchModal({ db, session, openRecord, close }: { db: EduFlowDB; session: Session; openRecord: (target: RecordTarget) => void; close: () => void }) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchRecords(db, session, query), [db, session, query])
  return <ModalPortal><div className="backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="record-search-title"><div className="modal-head"><div><small className="eyebrow">DIRECT RECORD SEARCH</small><h2 id="record-search-title">Find and open a record</h2></div><button className="icon-small" aria-label="Close search" onClick={close}><X size={18}/></button></div><input aria-label="Search records" autoFocus className="search-large" placeholder="Student, teacher, receipt…" value={query} onChange={event=>setQuery(event.target.value)}/><p className="work-note">Open a matching profile or receipt directly.</p><div className="search-results">{results.map(result=><button key={`${result.kind}:${result.id}`} onClick={()=>{openRecord(result);close()}}><b>{result.label}</b><span>{result.detail}</span></button>)}{query&&!results.length&&<EmptyState title="No matching records" text="Try a name, admission number, phone, email or receipt."/>}</div></div></div></ModalPortal>
}

function DirectRecordModal({target,db,school,data,session,commit,notify,close,editTeacher,billing}:{target:RecordTarget;db:EduFlowDB;school?:School;data?:SchoolData;session:Session;commit:Commit;notify:Notify;close:()=>void;editTeacher:(id:string)=>void;billing:(id:string)=>void}) {
  if(target.kind==='student' && school && data && session.role!=='Administrator') {
    const student=data.students.find(item=>item.id===target.id)
    if(student) return <StudentProfileModal school={school} data={data} student={student} canManage={session.role==='School Admin'} showFinance={session.role==='School Admin'} commit={commit} notify={notify} close={close}/>
  }
  if(target.kind==='receipt' && school && data && session.role==='School Admin') {
    const payment=data.payments.find(item=>item.id===target.id)
    if(payment)return <ReceiptModal school={school} data={data} payment={payment} notify={notify} close={close}/>
  }
  const teacher=target.kind==='teacher'&&session.role==='School Admin'?data?.teachers.find(item=>item.id===target.id):undefined
  const institution=target.kind==='institution'&&session.role==='Administrator'?db.schools.find(item=>item.id===target.id):undefined
  return <ModalPortal><div className="backdrop"><div className="modal" role="dialog" aria-modal="true" aria-label="Record details"><ModalHead eyebrow={teacher?'Teacher profile':'Institution profile'} title={teacher?.name||institution?.name||'Record unavailable'} close={close}/>{teacher?<><div className="record-detail-grid"><SummaryLine label="Employee ID" value={teacher.employeeId}/><SummaryLine label="Email" value={teacher.email}/><SummaryLine label="Phone" value={teacher.phone||'—'}/><SummaryLine label="Status" value={teacher.status}/><SummaryLine label="Subjects" value={teacher.subjects.join(', ')||'—'}/><SummaryLine label="Assigned groups" value={teacher.assignedClasses.join(', ')||'—'}/></div><button className="button primary" onClick={()=>editTeacher(teacher.id)}>Edit this teacher</button></>:institution?<><div className="record-detail-grid"><SummaryLine label="Code" value={institution.code}/><SummaryLine label="Type" value={institution.institutionType||'School'}/><SummaryLine label="City" value={institution.city}/><SummaryLine label="Admin" value={institution.adminName}/><SummaryLine label="Email" value={institution.adminEmail}/><SummaryLine label="Access" value={schoolAccessStatus(institution).label}/></div><button className="button primary" onClick={()=>billing(institution.id)}>Open institution billing</button></>:<p>The record is no longer available in your workspace.</p>}</div></div></ModalPortal>
}

function NotificationsModal({ data, session, commit, setActive, close }: { data?: SchoolData; session: Session; commit: Commit; setActive: (section: Section) => void; close: () => void }) {
  if (!data || !session.schoolId) return <ModalPortal><div className="backdrop"><div className="modal"><ModalHead eyebrow="Notifications" title="Platform alerts" close={close} /><EmptyState title="No institution notifications" text="Open an institution workspace to see alerts." /></div></div></ModalPortal>
  return <ModalPortal><div className="backdrop"><div className="modal"><ModalHead eyebrow="Notifications" title="What needs attention" close={close} /><div className="notifications-list">{data.notifications.map((item) => <button className={item.read ? 'notification-row read' : 'notification-row'} key={item.id} onClick={async () => { const saved = await commit((next) => { const target = next.data[session.schoolId!].notifications.find((notice) => notice.id === item.id); if (target) target.read = true }); if (saved) { setActive(item.section); close() } }}><i /><div><b>{item.title}</b><span>{item.detail}</span><small>{timeAgo(item.createdAt)}</small></div></button>)}{!data.notifications.length && <EmptyState title="You're all caught up" text="Important attendance, fee and institution updates appear here." />}</div>{data.notifications.some((item) => !item.read) && <button className="button secondary wide" onClick={async () => { await commit((next) => next.data[session.schoolId!].notifications.forEach((item) => { item.read = true })) }}>Mark all read</button>}</div></div></ModalPortal>
}

function SettingsModal({ school, session, commit, close, notify }: { school?: School; session: Session; commit: Commit; close: () => void; notify: Notify }) {
  if (session.role === 'Administrator' || !school) return <ModalPortal><div className="backdrop"><div className="modal"><ModalHead eyebrow="Administrator settings" title="EduPro platform" close={close} /><p className="modal-copy">The Administrator manages institution tenants and Institution Admin access. Student, teacher, finance and academic operations remain inside each institution account.</p><AccountPasswordPanel notify={notify} /></div></div></ModalPortal>
  if (session.role === 'Teacher') return <ModalPortal><div className="backdrop"><div className="modal"><ModalHead eyebrow="Teacher settings" title={session.name} close={close} /><div className="profile-grid"><SummaryLine label="Email" value={session.email} /><SummaryLine label="Role" value="Teacher" /><SummaryLine label="Institution" value={school.name} /></div><AccountPasswordPanel notify={notify} /></div></div></ModalPortal>
  return <SchoolAdminSettings school={school} commit={commit} close={close} notify={notify} />
}

function SchoolAdminSettings({ school, commit, close, notify }: { school: School; commit: Commit; close: () => void; notify: Notify }) {
  const [name, setName] = useState(school.name)
  const [institutionType, setInstitutionType] = useState<NonNullable<School['institutionType']>>(school.institutionType || 'School')
  const [classLabel, setClassLabel] = useState(school.classLabel || 'Class')
  const [sectionLabel, setSectionLabel] = useState(school.sectionLabel || 'Section')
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
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={async (event) => { event.preventDefault(); const saved = await commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.name = name; target.institutionType = institutionType; target.classLabel = classLabel.trim() || 'Class'; target.sectionLabel = sectionLabel.trim() || 'Section'; target.address = address; target.activeAcademicYear = year; target.academicStartMonth = month; target.receiptPrefix = prefix; target.logo = logo || undefined; target.logoPublicId = logoPublicId || undefined; target.principalName = principalName.trim() || undefined; target.principalSignature = principalSignature || undefined; target.principalSignaturePublicId = principalSignaturePublicId || undefined }); if (saved) notify('Institution settings saved') }}><ModalHead eyebrow="Institution settings" title={school.name} close={close} /><div className="branding-settings"><div className="branding-upload-card"><div className="branding-preview logo-preview">{logo ? <img src={logo} alt="Institution logo" /> : <GraduationCap size={28} />}</div><div><b>Institution logo</b><span>Shown on receipts, report cards and official printouts.</span><label className="upload-button"><Upload size={15} />Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadImage(event.target.files?.[0], setLogo, setLogoPublicId, 'Institution logo', 'branding/logo')} /></label>{logo && <button className="text-button" type="button" onClick={() => { setLogo(''); setLogoPublicId('') }}>Remove logo</button>}</div></div><div className="branding-upload-card"><div className="branding-preview signature-preview">{principalSignature ? <img src={principalSignature} alt="Principal signature" /> : <Edit3 size={28} />}</div><div><b>Principal signature</b><span>Optional signature for official PDFs and printed documents.</span><label className="upload-button"><Upload size={15} />Upload signature<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadImage(event.target.files?.[0], setPrincipalSignature, setPrincipalSignaturePublicId, 'Principal signature', 'branding/signature')} /></label>{principalSignature && <button className="text-button" type="button" onClick={() => { setPrincipalSignature(''); setPrincipalSignaturePublicId('') }}>Remove signature</button>}</div></div></div><div className="form-grid"><Field label="Institution name"><input value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="Institution type"><select value={institutionType} onChange={(event) => setInstitutionType(event.target.value as NonNullable<School['institutionType']>)}><option>School</option><option>College</option><option>Institute</option><option>Coaching Centre</option><option>Tuition Centre</option><option>Other</option></select></Field><Field label="Primary group label"><input value={classLabel} onChange={(event) => setClassLabel(event.target.value)} placeholder="Class, Course, Batch, Year" /></Field><Field label="Section / subgroup label"><input value={sectionLabel} onChange={(event) => setSectionLabel(event.target.value)} placeholder="Section, Division, Batch, Group" /></Field><Field label="Address"><input value={address} onChange={(event) => setAddress(event.target.value)} /></Field><Field label="Principal / authorized signatory name"><input value={principalName} onChange={(event) => setPrincipalName(event.target.value)} placeholder="Principal name" /></Field><Field label="Active academic year"><input value={year} onChange={(event) => setYear(event.target.value)} /></Field><Field label="Academic start month"><select value={month} onChange={(event) => setMonth(Number(event.target.value))}>{monthOptions().map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></Field><Field label="Receipt prefix"><input value={prefix} onChange={(event) => setPrefix(event.target.value.toUpperCase())} /></Field></div><AccountPasswordPanel notify={notify} /><ModalFooter close={close} submit="Save settings" /></form></div></ModalPortal>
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

function ConnectionModal({ online, apiConnected, close, retry }: { online: boolean; apiConnected: boolean; close: () => void; retry: () => Promise<void> }) {
  const connected = online && apiConnected
  return <ModalPortal><div className="backdrop"><div className="modal"><ModalHead eyebrow="Online service" title="Connection status" close={close} /><div className="connection-status-card"><div className={`connection-status-icon ${connected ? 'connected' : 'disconnected'}`}><Wifi size={22} /></div><div><b>{connected ? 'EduPro is connected' : online ? 'Backend connection unavailable' : 'Internet connection required'}</b><p>{connected ? 'All operational changes are sent to the server and are confirmed before the interface reports success.' : 'EduPro is online-only. Institution operations are not saved to an offline queue or local operational cache.'}</p></div></div><div className="modal-footer"><button className="button secondary" type="button" onClick={close}>Close</button><button className="button primary" type="button" disabled={!online} onClick={() => retry()}>Check backend</button></div></div></div></ModalPortal>
}

function InstallModal({ close, installEvent }: { close: () => void; installEvent: BeforeInstallPrompt | null }) {
  const install = async () => { if (installEvent) await installEvent.prompt(); close() }
  return <ModalPortal><div className="backdrop"><div className="modal install"><div className="install-art"><div className="brand-mark"><GraduationCap size={24} /></div></div><small className="eyebrow">EduPro for your team</small><h2>Keep institution operations close.</h2><p>Install EduPro for faster access to the online service and a focused workspace your whole team can trust.</p><div className="steps"><span><b>1</b>{installEvent ? 'Choose Install below' : 'Open browser menu'}</span><span><b>2</b>{installEvent ? 'Launch from your app icon' : 'Choose “Add to Home Screen”'}</span></div><button className="button primary wide" onClick={install}>{installEvent ? 'Install EduPro' : 'Got it'}</button><button className="text-button" onClick={close}>Maybe later</button></div></div></ModalPortal>
}

function SchoolForm({ existing, close, save, db, notify }: { existing?: School; close: () => void; save: (school: School) => void; db: EduFlowDB; notify: Notify }) {
  const [name, setName] = useState(existing?.name || '')
  const [code, setCode] = useState(existing?.code || '')
  const [institutionType, setInstitutionType] = useState<NonNullable<School['institutionType']>>(existing?.institutionType || 'School')
  const [classLabel, setClassLabel] = useState(existing?.classLabel || 'Class')
  const [sectionLabel, setSectionLabel] = useState(existing?.sectionLabel || 'Section')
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
    if (!file.type.startsWith('image/')) return notify('Institution logo must be an image file')
    if (!navigator.onLine) return notify('Institution logo upload requires an internet connection')
    if (file.size > 5_000_000) return notify('Institution logo must be smaller than 5 MB')
    try { const uploaded = await api.uploadFile(file, 'school-registration/logo'); setLogo(uploaded.url); setLogoPublicId(uploaded.publicId); notify('Institution logo uploaded to Cloudinary') }
    catch (error) { notify(error instanceof Error ? error.message : 'Institution logo upload failed') }
  }
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const normalizedCode = code.trim().toUpperCase()
    const normalizedAdminEmail = adminEmail.trim().toLowerCase()
    if (!existing && !privacyAccepted) return notify('Accept the Privacy Policy & Service Terms to register the institution')
    if (existing && Number(existing.studentCount || 0) > Math.max(1, studentLimit)) return notify(`This institution already has ${existing.studentCount} students. Choose a cap of at least ${existing.studentCount} before saving.`)
    if (db.schools.some((item) => item.id !== existing?.id && item.code.toLowerCase() === normalizedCode.toLowerCase())) return notify('Institution code already exists')
    if (db.schools.some((item) => item.id !== existing?.id && item.adminEmail.toLowerCase() === normalizedAdminEmail)) return notify('Institution Admin email is already assigned')
    save({
      id: existing?.id || uid('school'), name: name.trim(), code: normalizedCode, institutionType, classLabel: classLabel.trim() || 'Class', sectionLabel: sectionLabel.trim() || 'Section', city: city.trim(), address: address.trim(), phone: phone.trim(), email: email.trim().toLowerCase(), logo: logo || undefined, logoPublicId: logoPublicId || undefined, principalName: existing?.principalName, principalSignature: existing?.principalSignature, principalSignaturePublicId: existing?.principalSignaturePublicId,
      adminName: adminName.trim(), adminEmail: normalizedAdminEmail, adminPassword, activeAcademicYear: academicYear.trim(), academicStartMonth: startMonth,
      receiptPrefix: (receiptPrefix.trim() || normalizedCode.slice(0, 3) || 'EDU').toUpperCase(), active: existing?.active ?? true,
      onboardingFee: Math.max(0, onboardingFee), onboardingPaid: existing?.onboardingPaid ?? false, onboardingPaidAt: existing?.onboardingPaidAt,
      onboardingFreeDays: Math.max(0, freeDays), subscriptionPlan, studentLimit: Math.max(1, studentLimit), subscriptionCycle, subscriptionFee: Math.max(0, subscriptionFee), customTenureDays: Math.max(1, customTenureDays || 1),
      accessStartsAt: existing?.accessStartsAt, accessEndsAt: existing?.accessEndsAt, subscriptionPayments: existing?.subscriptionPayments || [],
      privacyAcceptedAt: existing?.privacyAcceptedAt || new Date().toISOString(), privacyVersion: '2026-08-16', studentCount: existing?.studentCount, teacherCount: existing?.teacherCount, registeredAt: existing?.registeredAt || new Date().toISOString(),
    })
  }
  return <ModalPortal><div className="backdrop"><form className="modal modal-large" onSubmit={submit}><ModalHead eyebrow="Institution onboarding" title={existing ? 'Edit institution' : 'Register institution'} close={close} /><div className="school-logo-onboarding"><div className="branding-preview logo-preview">{logo ? <img src={logo} alt="Institution logo" /> : <GraduationCap size={28} />}</div><div><b>Institution logo</b><span>Optional now. The Institution Admin can update it later from Settings.</span><label className="upload-button"><Upload size={15} />Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadLogo(event.target.files?.[0])} /></label>{logo && <button className="text-button" type="button" onClick={() => { setLogo(''); setLogoPublicId('') }}>Remove</button>}</div></div><div className="form-grid"><Field label="Institution name"><input required value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="Institution type"><select value={institutionType} onChange={(event) => setInstitutionType(event.target.value as NonNullable<School['institutionType']>)}><option>School</option><option>College</option><option>Institute</option><option>Coaching Centre</option><option>Tuition Centre</option><option>Other</option></select></Field><Field label="Institution code"><input required value={code} onChange={(event) => setCode(event.target.value)} /></Field><Field label="City"><input required value={city} onChange={(event) => setCity(event.target.value)} /></Field><Field label="Address"><input value={address} onChange={(event) => setAddress(event.target.value)} /></Field><Field label="Institution phone"><input value={phone} onChange={(event) => setPhone(event.target.value)} /></Field><Field label="Institution email"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label="Institution Admin name"><input required value={adminName} onChange={(event) => setAdminName(event.target.value)} /></Field><Field label="Institution Admin email"><input required type="email" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} /></Field><Field label={existing ? 'New temporary password (optional)' : 'Temporary password'}><div className="inline-input"><input required={!existing} minLength={adminPassword ? 8 : undefined} value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} placeholder={existing ? 'Leave blank to keep current password' : ''} /><button type="button" onClick={() => setAdminPassword(randomPassword())}>Generate</button></div></Field><Field label="Academic year"><input required value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} /></Field><Field label="Primary group label"><input required value={classLabel} onChange={(event) => setClassLabel(event.target.value)} placeholder="Class, Course, Batch, Year" /></Field><Field label="Section / subgroup label"><input required value={sectionLabel} onChange={(event) => setSectionLabel(event.target.value)} placeholder="Section, Division, Batch, Group" /></Field><Field label="Academic start month"><select value={startMonth} onChange={(event) => setStartMonth(Number(event.target.value))}>{monthOptions().map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></Field><Field label="Receipt prefix"><input value={receiptPrefix} onChange={(event) => setReceiptPrefix(event.target.value)} placeholder={code.slice(0, 3).toUpperCase() || 'EDU'} /></Field><Field label="Manual onboarding fee"><input type="number" min="0" value={onboardingFee || ''} onChange={(event) => setOnboardingFee(Number(event.target.value))} placeholder="Enter agreed onboarding amount" /></Field><Field label="Free access after onboarding (days)"><input type="number" min="0" value={freeDays} onChange={(event) => setFreeDays(Number(event.target.value))} /></Field><Field label="Subscription plan"><select value={subscriptionPlan} onChange={(event) => { const plan = event.target.value as School['subscriptionPlan']; setSubscriptionPlan(plan); if (plan !== 'Custom') { setStudentLimit(planPresetLimit(plan)); const fee = planPresetFee(plan, subscriptionCycle); if (fee) setSubscriptionFee(fee) } }}><option>Starter</option><option>Growth</option><option>Pro</option><option>Custom</option></select></Field><Field label="Student cap"><input type="number" min="1" value={studentLimit} disabled={subscriptionPlan !== 'Custom'} onChange={(event) => setStudentLimit(Math.max(1, Number(event.target.value)))} /></Field><Field label="Recurring billing cycle"><select value={subscriptionCycle} onChange={(event) => { const nextCycle = event.target.value as School['subscriptionCycle']; setSubscriptionCycle(nextCycle); const fee = planPresetFee(subscriptionPlan, nextCycle); if (fee) setSubscriptionFee(fee) }}><option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Yearly</option><option>Custom</option></select></Field><Field label="Recurring subscription fee"><input type="number" min="0" value={subscriptionFee || ''} onChange={(event) => setSubscriptionFee(Number(event.target.value))} placeholder="Editable placeholder price" /></Field>{subscriptionCycle === 'Custom' && <Field label="Custom tenure days"><input type="number" min="1" value={customTenureDays} onChange={(event) => setCustomTenureDays(Number(event.target.value))} /></Field>}</div>{!existing && <label className="policy-consent"><input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I confirm the institution is authorized to provide student/staff information to EduPro and accepts the <button type="button" onClick={() => setPrivacyOpen(true)}>Privacy Policy & Service Terms</button>.</span></label>}<p className="modal-copy">Registration creates the Institution Admin account for this institution, but login remains blocked until the Administrator records the onboarding payment and an active access window.</p><ModalFooter close={close} submit={existing ? 'Save institution' : 'Register institution'} /></form>{privacyOpen && <PrivacyPolicyModal close={() => setPrivacyOpen(false)} />}</div></ModalPortal>
}

function SubscriptionModal({ school, administrator, commit, close, notify }: { school: School; administrator?: EduFlowDB['administrator']; commit: Commit; close: () => void; notify: Notify }) {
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
  const saveConfiguration = async () => {
    if (!navigator.onLine) return notify('Subscription changes require an online connection')
    if (Number(school.studentCount || 0) > Math.max(1, studentLimit)) return notify(`This institution currently has ${school.studentCount} students. The cap cannot be reduced below current usage.`)
    const saved = await commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.onboardingFee = Math.max(0, onboardingFee); target.onboardingFreeDays = Math.max(0, freeDays); target.subscriptionPlan = plan; target.studentLimit = Math.max(1, studentLimit); target.subscriptionCycle = cycle; target.subscriptionFee = Math.max(0, subscriptionFee); target.customTenureDays = Math.max(1, customDays); target.accessStartsAt = accessFrom || undefined; target.accessEndsAt = accessUntil || undefined })
    if (saved) notify('Billing and access configuration saved')
  }
  const recordOnboarding = async () => {
    if (!navigator.onLine) return notify('Subscription payments require an online connection')
    if (onboardingFee < 0) return notify('Onboarding fee cannot be negative')
    const suggestedEnd = (() => { const d = new Date(`${onboardDate}T12:00:00`); d.setDate(d.getDate() + Math.max(1, freeDays || 1) - 1); return d.toISOString().slice(0, 10) })()
    const payment: SubscriptionPayment = { id: uid('subpay'), type: 'Onboarding', amount: onboardingFee, paidAt: onboardDate, method: onboardMethod, reference: onboardReference, accessFrom: onboardDate, accessUntil: freeDays > 0 ? suggestedEnd : (accessUntil || undefined), notes: 'Manual onboarding payment', recordedBy: 'Administrator' }
    const saved = await commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.onboardingFee = Math.max(0, onboardingFee); target.onboardingPaid = true; target.onboardingPaidAt = onboardDate; target.onboardingFreeDays = Math.max(0, freeDays); target.accessStartsAt = onboardDate; target.accessEndsAt = payment.accessUntil; target.subscriptionPayments.push(payment); target.active = true })
    if (!saved) return
    setAccessFrom(onboardDate); setAccessUntil(payment.accessUntil || '')
    try { await downloadPlatformPaymentReceipt({ ...school, onboardingFee: Math.max(0, onboardingFee), onboardingPaid: true, onboardingPaidAt: onboardDate, accessStartsAt: onboardDate, accessEndsAt: payment.accessUntil }, payment, administrator) } catch { notify('Payment saved, but the receipt could not be downloaded') }
    notify(payment.accessUntil ? `Onboarding payment recorded · receipt generated · access through ${formatDate(payment.accessUntil)}` : 'Onboarding payment recorded · receipt generated · record a subscription or access end date to enable service')
  }
  const recordRenewal = async () => {
    if (!navigator.onLine) return notify('Subscription payments require an online connection')
    if (!school.onboardingPaid) return notify('Record onboarding payment before subscription renewal')
    if (Number(school.studentCount || 0) > Math.max(1, studentLimit)) return notify(`This institution currently has ${school.studentCount} students. Upgrade the student cap before recording this renewal.`)
    if (!renewFrom || !renewUntil) return notify('Choose the subscription access dates')
    if (new Date(renewUntil) < new Date(renewFrom)) return notify('Access end must be after access start')
    if (renewAmount < 0) return notify('Subscription amount cannot be negative')
    const payment: SubscriptionPayment = { id: uid('subpay'), type: 'Subscription', amount: renewAmount, paidAt: renewDate, method: renewMethod, reference: renewReference, accessFrom: renewFrom, accessUntil: renewUntil, notes, recordedBy: 'Administrator' }
    const saved = await commit((next) => { const target = next.schools.find((item) => item.id === school.id)!; target.subscriptionPlan = plan; target.studentLimit = Math.max(1, studentLimit); target.subscriptionCycle = cycle; target.subscriptionFee = Math.max(0, subscriptionFee); target.customTenureDays = Math.max(1, customDays); target.accessStartsAt = target.accessStartsAt || renewFrom; target.accessEndsAt = renewUntil; target.subscriptionPayments.push(payment); target.active = true })
    if (!saved) return
    setAccessUntil(renewUntil)
    try { await downloadPlatformPaymentReceipt({ ...school, subscriptionPlan: plan, studentLimit: Math.max(1, studentLimit), subscriptionCycle: cycle, subscriptionFee: Math.max(0, subscriptionFee), accessStartsAt: school.accessStartsAt || renewFrom, accessEndsAt: renewUntil }, payment, administrator) } catch { notify('Payment saved, but the receipt could not be downloaded') }
    notify(`Subscription payment recorded · receipt generated · access through ${formatDate(renewUntil)}`)
  }
  return <ModalPortal><div className="backdrop"><div className="modal modal-large"><ModalHead eyebrow="Administrator billing" title={`${school.name} · Access`} close={close} /><div className="subscription-summary"><div><span>Service status</span><Status value={status.status} /></div><div><span>Access from</span><b>{school.accessStartsAt ? formatDate(school.accessStartsAt) : 'Not configured'}</b></div><div><span>Access until</span><b>{school.accessEndsAt ? formatDate(school.accessEndsAt) : 'Not configured'}</b></div><div><span>Onboarding</span><b>{school.onboardingPaid ? 'Paid' : 'Payment pending'}</b></div><div><span>Plan</span><b>{school.subscriptionPlan} · {school.studentCount || 0}/{school.studentLimit || 200} students</b></div></div><section className="billing-section"><div className="section-title-row"><div><small className="eyebrow">CONFIGURATION</small><h3>Manual pricing & tenure</h3></div><button className="button secondary" type="button" onClick={saveConfiguration}>Save configuration</button></div><div className="form-grid"><Field label="Onboarding fee"><input type="number" min="0" value={onboardingFee || ''} onChange={(event) => setOnboardingFee(Number(event.target.value))} /></Field><Field label="Free onboarding access days"><input type="number" min="0" value={freeDays} onChange={(event) => setFreeDays(Number(event.target.value))} /></Field><Field label="Subscription plan"><select value={plan} onChange={(event) => { const nextPlan = event.target.value as School['subscriptionPlan']; setPlan(nextPlan); if (nextPlan !== 'Custom') { setStudentLimit(planPresetLimit(nextPlan)); const fee = planPresetFee(nextPlan, cycle); if (fee) { setSubscriptionFee(fee); setRenewAmount(fee) } } }}><option>Starter</option><option>Growth</option><option>Pro</option><option>Custom</option></select></Field><Field label="Student cap"><input type="number" min="1" value={studentLimit} disabled={plan !== 'Custom'} onChange={(event) => setStudentLimit(Math.max(1, Number(event.target.value)))} /></Field><Field label="Recurring cycle"><select value={cycle} onChange={(event) => { const nextCycle = event.target.value as School['subscriptionCycle']; setCycle(nextCycle); const fee = planPresetFee(plan, nextCycle); if (fee) { setSubscriptionFee(fee); setRenewAmount(fee) } }}><option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Yearly</option><option>Custom</option></select></Field><Field label="Recurring fee"><input type="number" min="0" value={subscriptionFee || ''} onChange={(event) => { const value = Number(event.target.value); setSubscriptionFee(value); setRenewAmount(value) }} /></Field>{cycle === 'Custom' && <Field label="Custom tenure days"><input type="number" min="1" value={customDays} onChange={(event) => setCustomDays(Number(event.target.value))} /></Field>}<Field label="Manual access start"><input type="date" value={accessFrom} onChange={(event) => setAccessFrom(event.target.value)} /></Field><Field label="Manual access end"><input type="date" value={accessUntil} onChange={(event) => setAccessUntil(event.target.value)} /></Field></div></section><section className="billing-section"><small className="eyebrow">ONBOARDING PAYMENT</small><h3>{school.onboardingPaid ? 'Record another onboarding adjustment if needed' : 'Activate after manual onboarding payment'}</h3><div className="form-grid"><Field label="Payment date"><input type="date" value={onboardDate} onChange={(event) => setOnboardDate(event.target.value)} /></Field><Field label="Amount received"><input type="number" min="0" value={onboardingFee || ''} onChange={(event) => setOnboardingFee(Number(event.target.value))} /></Field><Field label="Method"><select value={onboardMethod} onChange={(event) => setOnboardMethod(event.target.value)}><option>Manual</option><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option></select></Field><Field label="Reference"><input value={onboardReference} onChange={(event) => setOnboardReference(event.target.value)} /></Field></div><button className="button primary" type="button" onClick={recordOnboarding}>Record onboarding payment & activate free period</button></section><section className="billing-section"><small className="eyebrow">SUBSCRIPTION RENEWAL</small><h3>Record monthly, quarterly, half-yearly, yearly or custom renewal</h3><div className="form-grid"><Field label="Payment date"><input type="date" value={renewDate} onChange={(event) => setRenewDate(event.target.value)} /></Field><Field label="Amount received"><input type="number" min="0" value={renewAmount || ''} onChange={(event) => setRenewAmount(Number(event.target.value))} /></Field><Field label="Access from"><input type="date" value={renewFrom} onChange={(event) => setRenewFrom(event.target.value)} /></Field><Field label="Access until"><input type="date" value={renewUntil} onChange={(event) => setRenewUntil(event.target.value)} /></Field><Field label="Method"><select value={renewMethod} onChange={(event) => setRenewMethod(event.target.value)}><option>Manual</option><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option></select></Field><Field label="Reference"><input value={renewReference} onChange={(event) => setRenewReference(event.target.value)} /></Field><Field label="Notes"><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional billing note" /></Field></div><button className="button primary" type="button" onClick={recordRenewal}>Record subscription payment & extend access</button></section><section className="billing-section"><small className="eyebrow">PAYMENT HISTORY</small><h3>Administrator records</h3><div className="subscription-history">{school.subscriptionPayments.slice().reverse().map((payment) => <div className="history-item billing-history-item" key={payment.id}><span>{payment.type} · {formatDate(payment.paidAt)}</span><strong>{money(payment.amount)}</strong><small>{payment.method}{payment.reference ? ` · ${payment.reference}` : ''}{payment.accessUntil ? ` · access to ${formatDate(payment.accessUntil)}` : ''}</small><button className="button secondary receipt-download-button" type="button" onClick={async () => { try { await downloadPlatformPaymentReceipt(school, payment, administrator) } catch { notify('Unable to generate payment receipt') } }}><Download size={14} />Receipt</button></div>)}{!school.subscriptionPayments.length && <p className="empty-inline">No onboarding or subscription payments recorded.</p>}</div></section></div></div></ModalPortal>
}

function OnboardingModal({ school, administrator, close, notify }: { school: School; administrator?: EduFlowDB['administrator']; close: () => void; notify: Notify }) {
  const text = `Welcome to EduPro\nInstitution: ${school.name}\nLogin URL: ${typeof window !== 'undefined' ? window.location.origin : 'EduPro app'}\nEmail: ${school.adminEmail}\nTemporary Password: ${school.adminPassword}`
  return <ModalPortal><div className="backdrop"><div className="modal"><ModalHead eyebrow="Institution created" title="Share onboarding" close={close} /><div className="onboarding-card"><div className="brand-mark"><GraduationCap size={22} /></div><b>{school.name}</b><span>{school.adminEmail}</span><code>{school.adminPassword}</code></div><p className="modal-copy">Plan: <b>{school.subscriptionPlan}</b> · student cap <b>{school.studentLimit}</b> · {school.subscriptionCycle} renewal <b>{money(school.subscriptionFee || 0)}</b>. Onboarding fee: <b>{money(school.onboardingFee || 0)}</b>. These credentials are created now, but institution access remains locked until the Administrator records the onboarding payment and access period.</p><div className="quick-grid onboarding-actions"><button className="quick-action" onClick={async () => { try { await downloadWelcomeCertificate(school, administrator); notify('Welcome certificate downloaded') } catch { notify('Unable to generate welcome certificate') } }}><div className="quick-icon indigo"><Download size={18} /></div>Welcome certificate</button><button className="quick-action" onClick={async () => { await navigator.clipboard?.writeText(window.location.href); notify('Login link copied') }}><div className="quick-icon indigo"><FileText size={18} /></div>Copy link</button><button className="quick-action" onClick={async () => { await navigator.clipboard?.writeText(text); notify('Credentials copied') }}><div className="quick-icon green"><ShieldCheck size={18} /></div>Copy credentials</button><button className="quick-action" onClick={async () => { if (navigator.share) await navigator.share({ title: `${school.name} EduPro`, text }); else { await navigator.clipboard?.writeText(text); notify('Onboarding copied') } }}><div className="quick-icon amber"><Share2 size={18} /></div>Share</button><button className="quick-action" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')}><div className="quick-icon rose"><Share2 size={18} /></div>WhatsApp</button></div></div></div></ModalPortal>
}

function PrivacyPolicyModal({ close }: { close: () => void }) {
  return <ModalPortal><div className="backdrop"><div className="modal modal-large privacy-modal"><ModalHead eyebrow="Effective 16 August 2026" title="Privacy Policy & Service Terms" close={close} /><div className="privacy-copy"><p>EduPro is an institution operations platform used by registered institutions to manage students, staff, attendance, fees, examinations, documents, reports, and related administrative records. The institution remains responsible for having a lawful basis and appropriate authorization to enter and manage its community&apos;s information.</p><h3>Information processed</h3><p>Depending on features used, EduPro may process institution contact details; Administrator, Institution Admin and Teacher account information; student identity and admission details; guardian contact information; attendance; fee and receipt records; marks and report cards; staff salary records; and files uploaded by authorized institution users.</p><h3>Purpose and access</h3><p>Information is used only to provide institution-management functionality, authentication, reporting, security/audit records, and account/subscription administration. Role-based access is used so the platform Administrator manages institution tenants and subscriptions, Institution Admins manage their own institution, and Teachers receive only permitted academic access.</p><h3>Institution subscriptions</h3><p>Onboarding and recurring subscription payments are recorded manually by the EduPro Administrator. Institution access may be paused when onboarding is unpaid, an access period expires, or the Administrator suspends the tenant. Institution operational records are not transferred to another institution.</p><h3>Storage and security</h3><p>Production records are stored in the configured MongoDB database. EduPro is an online-only service and does not intentionally cache operational institution records for offline use. Passwords are stored as secure hashes on the server; authenticated access should only be used on trusted devices. Deployments should use HTTPS, backups, access monitoring and managed secret storage.</p><h3>Documents, receipts and report cards</h3><p>Generated receipts and report cards contain only the selected student/payment/result details. Printing and sharing use dedicated document output rather than capturing the surrounding dashboard. Users are responsible for sharing these records only with authorized recipients.</p><h3>Retention and deletion</h3><p>Institutions should retain student, attendance, finance and academic records only for periods required by their policies and applicable law. Authorized administrators may archive records in the application. Production operators should establish backup-retention and deletion procedures appropriate to their jurisdiction.</p><h3>Third parties</h3><p>EduPro uses the deployment&apos;s configured service providers. Uploaded logos, signatures and institution/student documents are stored in Cloudinary when file storage is enabled; MongoDB stores the related secure file URL/public identifier rather than embedding the file itself. Browser sharing, WhatsApp links, hosting, email recovery and database hosting may involve additional providers and are subject to those providers&apos; terms.</p><h3>Service terms</h3><p>Institutions must use EduPro only for authorized institution operations, protect account credentials, verify exported records before official use, and maintain appropriate parental/student/staff notices or consent where required. Subscription dates, fees, free-access periods and renewals are agreed and maintained manually by the EduPro Administrator.</p><h3>Contact and policy updates</h3><p>The deployment owner should publish its legal entity/contact details before public rollout. Material policy changes should be communicated to registered institutions and the policy version/effective date should be updated.</p><div className="privacy-note">This in-app policy is a product template and should be reviewed for the laws and contractual requirements of the countries/states where EduPro is deployed.</div></div><div className="modal-footer"><button className="button primary" type="button" onClick={close}>Close</button></div></div></div></ModalPortal>
}

function ResetPasswordModal({ close, requestOtp, reset }: { close: () => void; requestOtp: (email: string) => Promise<boolean>; reset: (email: string, otp: string, password: string) => Promise<boolean> }) {
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [password, setPassword] = useState('')
  const [step, setStep] = useState<'email' | 'verify'>('email')
  const [working, setWorking] = useState(false)
  const sendCode = async () => {
    if (!email.trim()) return
    setWorking(true)
    const ok = await requestOtp(email.trim().toLowerCase())
    setWorking(false)
    if (ok) setStep('verify')
  }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (step === 'email') return sendCode()
    if (!/^\d{6}$/.test(otp)) return
    setWorking(true)
    await reset(email.trim().toLowerCase(), otp, password)
    setWorking(false)
  }
  return <ModalPortal><div className="backdrop"><form className="modal" onSubmit={submit}><ModalHead eyebrow="Secure account recovery" title="Reset password" close={close} /><div className="recovery-steps"><span className={step === 'email' ? 'active' : 'done'}>1 · Email</span><span className={step === 'verify' ? 'active' : ''}>2 · Verify OTP</span></div><div className="form-grid single-grid"><Field label="Account email"><input required disabled={step === 'verify'} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></Field>{step === 'verify' && <><Field label="6-digit verification code"><input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoComplete="one-time-code" /></Field><Field label="New password"><input required type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></Field></>}</div><p className="modal-copy">{step === 'email' ? 'EduPro sends a one-time verification code to the registered account email without revealing whether an account exists.' : 'The code expires shortly, has limited attempts, and is deleted after a successful password reset. Use at least 8 characters with a letter and a number.'}</p>{step === 'verify' && <button className="text-button" type="button" disabled={working} onClick={sendCode}>Resend verification code</button>}<ModalFooter close={close} submit={working ? 'Please wait…' : step === 'email' ? 'Send verification code' : 'Verify & reset password'} disabled={working || (step === 'verify' && (!/^\d{6}$/.test(otp) || password.length < 8))} /></form></div></ModalPortal>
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
  return <ModalPortal><div className="backdrop auth-feedback-backdrop"><section className="modal auth-feedback-modal"><div className="auth-feedback-icon"><X size={20} /></div><p className="eyebrow">SIGN IN</p><h2>{title}</h2><p>{message}</p><button className="button primary wide" type="button" onClick={close}>Try again</button></section></div></ModalPortal>
}

function SchoolAccessBlockedModal({ block, logout, retry }: { block: ApiFailure; logout: () => void; retry: () => Promise<void> }) {
  const phone = block.supportPhone || DEFAULT_SUPPORT_PHONE
  const phoneHref = phone.replace(/[^+\d]/g, '')
  const title = block.code === 'SUBSCRIPTION_EXPIRED' ? 'Institution subscription has ended' : block.code === 'ONBOARDING_PAYMENT_REQUIRED' ? 'Institution onboarding is pending' : block.code === 'SCHOOL_SUSPENDED' ? 'Institution access is paused' : 'Institution service needs attention'
  return <ModalPortal><div className="backdrop subscription-lock-backdrop"><section className="modal subscription-lock-modal"><div className="subscription-lock-mark"><ShieldCheck size={25} /></div><p className="eyebrow">EDUPRO SERVICE ACCESS</p><h2>{title}</h2><p className="subscription-lock-copy">{block.message || 'Please contact the EduPro Team to restore institution service.'}</p>{block.schoolName && <div className="subscription-school-name">{block.schoolName}</div>}<div className="subscription-lock-details">{block.accessEndsAt && <div><span>Previous access ended</span><b>{formatDate(block.accessEndsAt)}</b></div>}{Number(block.subscriptionFee || 0) > 0 && <div><span>Configured renewal</span><b>{money(Number(block.subscriptionFee))} · {block.subscriptionCycle || 'Subscription'}</b></div>}<div><span>Support</span><b>{phone}</b></div></div><div className="subscription-contact"><b>Please contact the EduPro Team</b><span>Payments and renewals are handled manually right now. After the team updates your access, use “Check access again”.</span></div><div className="subscription-lock-actions"><a className="button primary" href={`tel:${phoneHref}`}>Contact EduPro Team</a><button className="button secondary" type="button" onClick={() => retry()}>Check access again</button><button className="text-button danger-text" type="button" onClick={logout}>Logout</button></div></section></div></ModalPortal>
}

function OnlineRequiredModal() {
  return <ModalPortal><div className="backdrop online-required-backdrop"><section className="modal online-required-modal"><div className="subscription-lock-mark"><Wifi size={25} /></div><p className="eyebrow">ONLINE SERVICE REQUIRED</p><h2>Internet connection lost</h2><p className="subscription-lock-copy">EduPro does not save attendance, payments, marks, registrations, or other institution operations offline. Reconnect to the internet before continuing.</p><div className="connection-safety-note"><ShieldCheck size={18} /><span>No unsent operation is intentionally stored in an offline queue on this device.</span></div><button className="button primary wide" type="button" onClick={() => window.location.reload()}>Retry connection</button></section></div></ModalPortal>
}

function ServiceUnavailableScreen({ message, retry, logout }: { message: string; retry: () => unknown; logout: () => void }) {
  return <main className="service-unavailable-screen"><section className="service-unavailable-card"><div className="brand-mark"><GraduationCap size={22} /></div><p className="eyebrow">EDUPRO ONLINE SERVICE</p><h1>Unable to load live institution data</h1><p>{message || 'The backend service could not be reached. EduPro will not open a cached operational workspace.'}</p><div className="service-unavailable-actions"><button className="button primary" type="button" onClick={() => retry()}>Retry</button><button className="button secondary" type="button" onClick={logout}>Sign out</button></div></section></main>
}

function ModalPortal({ children }: { children: React.ReactNode }) {
  return createPortal(<>{children}</>, document.body)
}

function ModalHead({ eyebrow, title, close }: { eyebrow: string; title: string; close: () => void }) { return <div className="modal-head"><div><small className="eyebrow">{eyebrow}</small><h2>{title}</h2></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={close}><X size={18} /></button></div> }
function ModalFooter({ close, submit, disabled = false }: { close: () => void; submit: string; disabled?: boolean }) { return <div className="modal-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button><button className="button primary" type="submit" disabled={disabled}>{submit}</button></div> }

type Commit = (mutate: (next: EduFlowDB) => void, audit?: { action: string; entity: string; entityId?: string }) => Promise<boolean>
type Notify = (message: string) => void

function studentName(data: SchoolData, id: string) { return data.students.find((student) => student.id === id)?.name ?? 'Student' }
function initials(name: string) { return name.split(' ').filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('') || 'EF' }
function splitClassKey(value: string) { const index = value.lastIndexOf('-'); return index >= 0 ? [value.slice(0, index), value.slice(index + 1)] : [value, ''] }
function sectionTitle(section: Section) { return section === 'Schools' ? 'Institutions' : section }
function roleLabel(role: Role) { return role === 'School Admin' ? 'Institution Admin' : role }
function roleSubtitle(role: Role) { return role === 'Administrator' ? 'Manage registered institutions and Institution Admin access.' : role === 'Teacher' ? 'Your classes, attendance and academics are ready.' : 'Here is what is happening across your institution today.' }
function todayIso() { return localDate() }
function formatDate(value: string) { if (!value) return '—'; return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }
function timeAgo(time: number) { const minutes = Math.max(1, Math.round((Date.now() - time) / 60000)); if (minutes < 60) return `${minutes}m ago`; const hours = Math.round(minutes / 60); if (hours < 24) return `${hours}h ago`; return `${Math.round(hours / 24)}d ago` }
function monthOptions() { return ['January','February','March','April','May','June','July','August','September','October','November','December'].map((label, index) => ({ label, value: index + 1 })) }
function randomPassword() { return `Edu${Math.random().toString(36).slice(2, 7)}!` }
function nextInstallment(data: SchoolData, school: School, student: Student) { for (const installment of feeInstallments(student, school)) { const status = installmentStatus(data, student, installment); if (status.status !== 'Paid') return { installment, status } } return null }
function markTotals(mark: MarkRecord) { const entries = Object.values(mark.scores); const obtained = entries.reduce((sum, item) => sum + Number(item.obtained), 0); const maximum = entries.reduce((sum, item) => sum + Number(item.maximum), 0); return { obtained, maximum, percentage: maximum ? obtained / maximum * 100 : 0 } }
function rankMarkRecords(data: SchoolData, marks: MarkRecord[], scope: 'Section' | 'Class' | 'Institution') {
  const rows = marks.flatMap((mark) => {
    const student = data.students.find((item) => item.id === mark.studentId)
    if (!student) return []
    const examName = data.exams.find((exam) => exam.id === mark.examId)?.name || 'Exam'
    const total = markTotals(mark)
    const group = scope === 'Section' ? `${mark.examId}|${student.className}|${student.section}` : scope === 'Class' ? `${mark.examId}|${student.className}` : mark.examId
    return [{ mark, student, examName, total, group, rank: 0 }]
  })
  const groups = new Map<string, typeof rows>()
  rows.forEach((row) => { const list = groups.get(row.group) || []; list.push(row); groups.set(row.group, list) })
  groups.forEach((groupRows) => {
    groupRows.sort((a, b) => b.total.percentage - a.total.percentage || b.total.obtained - a.total.obtained || a.student.name.localeCompare(b.student.name))
    let previousPercentage: number | null = null
    let previousRank = 0
    groupRows.forEach((row, index) => {
      const current = Math.round(row.total.percentage * 100000) / 100000
      row.rank = previousPercentage !== null && current === previousPercentage ? previousRank : index + 1
      previousPercentage = current
      previousRank = row.rank
    })
  })
  return rows.sort((a, b) => a.examName.localeCompare(b.examName) || a.group.localeCompare(b.group) || a.rank - b.rank || a.student.name.localeCompare(b.student.name))
}
function markRankSummary(data: SchoolData, mark: MarkRecord) {
  const student = data.students.find((item) => item.id === mark.studentId)
  if (!student) return { section: null, class: null, institution: null }
  const examMarks = data.marks.filter((item) => item.examId === mark.examId && item.academicYear === mark.academicYear)
  const readRank = (scope: 'Section' | 'Class' | 'Institution') => {
    const eligible = examMarks.filter((item) => {
      const candidate = data.students.find((studentItem) => studentItem.id === item.studentId)
      if (!candidate || candidate.status === 'Archived') return false
      if (scope === 'Section') return candidate.className === student.className && candidate.section === student.section
      if (scope === 'Class') return candidate.className === student.className
      return true
    })
    const ranked = rankMarkRecords(data, eligible, scope)
    const row = ranked.find((item) => item.mark.id === mark.id || (item.mark.studentId === mark.studentId && item.mark.examId === mark.examId))
    return row ? { rank: row.rank, total: eligible.length } : null
  }
  return { section: readRank('Section'), class: readRank('Class'), institution: readRank('Institution') }
}
function gradeFor(percent: number) { if (percent >= 90) return 'A+'; if (percent >= 80) return 'A'; if (percent >= 70) return 'B'; if (percent >= 60) return 'C'; if (percent >= 50) return 'D'; return 'F' }
function readFile(file: File) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file) }) }
function downloadCsv(filename: string, rows: Array<Array<string | number>>) { const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\n'); const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url) }

function downloadAdmissionReceipt(school: School, student: Student) {
  downloadBrandedPdf(`admission-${student.admissionNo}.pdf`, {
    branding: { schoolName: school.name, address: school.address, logo: school.logo, principalName: school.principalName, principalSignature: school.principalSignature },
    title: 'Admission Receipt',
    eyebrow: `${school.institutionType || 'Institution'} admission confirmation`,
    subtitle: `${student.admissionNo} · ${formatDate(student.admissionDate)}`,
    details: [
      { label: 'Student', value: student.name },
      { label: 'Admission no.', value: student.admissionNo },
      { label: `${school.classLabel || 'Class'} / ${school.sectionLabel || 'Section'}`, value: classKey(student) },
      { label: 'Roll no.', value: student.roll },
      { label: 'Parent / Guardian', value: student.parentName },
      { label: 'Parent phone', value: student.parentPhone },
      { label: 'Admission date', value: formatDate(student.admissionDate) },
      { label: 'Fee plan', value: student.feePlan },
    ],
    metrics: [
      { label: 'Annual tuition fee', value: money(student.annualFee) },
      { label: 'Admission fee', value: Number(student.admissionFee || 0) > 0 ? money(Number(student.admissionFee)) : 'Not applied' },
      { label: 'Transport fee', value: student.usesTransport && Number(student.vehicleFee || 0) > 0 ? money(Number(student.vehicleFee)) : 'Not applied' },
      { label: 'Academic year', value: school.activeAcademicYear },
      { label: 'Status', value: student.status },
    ],
    note: `Admission has been recorded for ${student.name}. This document confirms the admission information stored in EduPro.`,
    footer: `Admission receipt ${student.admissionNo} · Generated by EduPro.`,
  })
}
