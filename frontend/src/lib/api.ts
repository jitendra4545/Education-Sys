import type { CalendarEvent, EduFlowDB, Session } from './eduflow-store'
import { finishApiActivity, startApiActivity } from './api-activity'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const TOKEN_KEY = 'eduflow-api-token-v2'
const REQUEST_TIMEOUT_MS = Number(import.meta.env.VITE_API_TIMEOUT_MS || 30000)

export type ApiFailure = {
  message: string
  code?: string
  schoolName?: string
  accessStartsAt?: string | null
  accessEndsAt?: string | null
  onboardingFee?: number
  onboardingPaid?: boolean
  subscriptionPlan?: string
  studentLimit?: number
  subscriptionFee?: number
  subscriptionCycle?: string
  supportPhone?: string
}



export type PlatformAnalyticsSchool = {
  id: string
  name: string
  code: string
  city: string
  active: boolean
  subscriptionPlan: string
  subscriptionCycle: string
  subscriptionFee: number
  onboardingFee: number
  onboardingPaid: boolean
  accessStartsAt: string | null
  accessEndsAt: string | null
  billing: {
    status: 'Current' | 'Renewal due soon' | 'Renewal overdue' | 'Onboarding pending' | 'Suspended'
    pending: boolean
    pendingAmount: number
    reason: string
    paidTotal: number
    daysToExpiry: number | null
    latestPayment: { amount: number; paidAt: string; type: string; method: string } | null
  }
  performance: {
    academicYear: string
    students: number
    teachers: number
    attendancePct: number
    academicAverage: number
    feeCollected: number
    feePayments: number
    resultRecords: number
    attendanceSessions: number
    monthly: Array<{ key: string; label: string; attendance: number; academicAverage: number; feeCollected: number; admissions: number }>
  }
}

export type PlatformAnalyticsResponse = {
  generatedAt: string
  summary: {
    totalSchools: number
    schoolsWithPayments: number
    currentSchools: number
    pendingSchools: number
    totalRevenue: number
    pendingAmount: number
  }
  schools: PlatformAnalyticsSchool[]
}

export class ApiRequestError extends Error {
  status: number
  details: ApiFailure
  constructor(status: number, details: ApiFailure) {
    super(details.message || `Request failed (${status})`)
    this.status = status
    this.details = details
  }
}

export function getToken() { return window.localStorage.getItem(TOKEN_KEY) }
export function setToken(token: string | null) {
  if (token) window.localStorage.setItem(TOKEN_KEY, token)
  else window.localStorage.removeItem(TOKEN_KEY)
}


export function getTokenExpiryMs(token = getToken()) {
  if (!token) return null
  try {
    const encoded = token.split('.')[1]
    if (!encoded) return null
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    const payload = JSON.parse(window.atob(padded)) as { exp?: number }
    return payload.exp ? Number(payload.exp) * 1000 : null
  } catch { return null }
}

function expireLocalAuth(path: string, status: number) {
  if (status !== 401 || !getToken()) return
  if (path.includes('/auth/login') || path.includes('/auth/password-recovery')) return
  setToken(null)
  window.dispatchEvent(new CustomEvent('eduflow:auth-expired'))
}

function activityLabel(path: string, method: string) {
  const upper = method.toUpperCase()
  if (path.includes('/auth/login')) return 'Signing in'
  if (path.includes('/auth/password-recovery/request')) return 'Sending verification code'
  if (path.includes('/auth/password-recovery/confirm')) return 'Resetting password'
  if (path.includes('/auth/reset')) return 'Resetting password'
  if (path.includes('/auth/change-password')) return 'Updating password'
  if (path.includes('/uploads') && upper === 'POST') return 'Uploading file'
  if (path.includes('/uploads') && upper === 'DELETE') return 'Removing file'
  if (path.includes('/calendar') && upper === 'GET') return 'Loading calendar'
  if (path.includes('/calendar') && upper === 'POST') return 'Creating calendar event'
  if (path.includes('/calendar') && upper === 'PUT') return 'Updating calendar event'
  if (path.includes('/calendar') && upper === 'DELETE') return 'Deleting calendar event'
  if (path === '/state' && upper === 'GET') return 'Loading institution data'
  if (path === '/state' && upper === 'PUT') return 'Saving changes'
  if (path.includes('/health')) return 'Checking service status'
  if (upper === 'GET') return 'Loading data'
  if (upper === 'DELETE') return 'Deleting record'
  if (upper === 'POST') return 'Submitting request'
  if (upper === 'PUT' || upper === 'PATCH') return 'Saving changes'
  return 'Processing request'
}

function activitySuccessMessage(path: string, method: string) {
  const upper = method.toUpperCase()
  if (path.includes('/auth/login')) return 'Signed in successfully.'
  if (path.includes('/auth/password-recovery/request')) return 'Verification code requested.'
  if (path.includes('/auth/password-recovery/confirm')) return 'Password reset successfully.'
  if (path.includes('/auth/reset')) return 'Password reset successfully.'
  if (path.includes('/auth/change-password')) return 'Password updated successfully.'
  if (path.includes('/uploads') && upper === 'POST') return 'File uploaded successfully.'
  if (path.includes('/uploads') && upper === 'DELETE') return 'File removed successfully.'
  if (path.includes('/calendar') && upper === 'POST') return 'Calendar event created successfully.'
  if (path.includes('/calendar') && upper === 'PUT') return 'Calendar event updated successfully.'
  if (path.includes('/calendar') && upper === 'DELETE') return 'Calendar event deleted successfully.'
  if (path === '/state' && upper === 'PUT') return 'Changes saved successfully.'
  if (!['GET', 'HEAD', 'OPTIONS'].includes(upper)) return 'Request completed successfully.'
  return undefined
}

function createTimeoutSignal(existingSignal?: AbortSignal | null) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), REQUEST_TIMEOUT_MS)
  const abortFromExisting = () => controller.abort(existingSignal?.reason)
  existingSignal?.addEventListener('abort', abortFromExisting, { once: true })
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timeout)
      existingSignal?.removeEventListener('abort', abortFromExisting)
    },
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase()
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method)
  startApiActivity({ label: activityLabel(path, method), isWrite })
  const timeoutSignal = createTimeoutSignal(init.signal)

  try {
    const headers = new Headers(init.headers)
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)

    const response = await fetch(`${API_URL}${path}`, { ...init, headers, signal: timeoutSignal.signal })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      expireLocalAuth(path, response.status)
      const failure = body as ApiFailure
      const message = failure.message || `Request failed (${response.status})`
      finishApiActivity({ isWrite, ok: false, message })
      throw new ApiRequestError(response.status, { ...failure, message })
    }

    finishApiActivity({ isWrite, ok: isWrite ? true : undefined, message: activitySuccessMessage(path, method) })
    return body as T
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    const message = error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
      ? 'The request took too long. Please check your connection and try again.'
      : (error instanceof Error ? error.message : 'Network request failed')
    finishApiActivity({ isWrite, ok: false, message })
    throw new ApiRequestError(0, { message })
  } finally {
    timeoutSignal.cleanup()
  }
}

async function uploadRequest(file: File, purpose: string) {
  const path = '/uploads'
  const isWrite = true
  startApiActivity({ label: activityLabel(path, 'POST'), isWrite })
  const timeoutSignal = createTimeoutSignal()
  try {
    const token = getToken()
    const form = new FormData()
    form.append('file', file)
    form.append('purpose', purpose)
    const headers = new Headers()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const response = await fetch(`${API_URL}${path}`, { method: 'POST', headers, body: form, signal: timeoutSignal.signal })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      expireLocalAuth(path, response.status)
      const failure = body as ApiFailure
      const message = failure.message || `Upload failed (${response.status})`
      finishApiActivity({ isWrite, ok: false, message })
      throw new ApiRequestError(response.status, { ...failure, message })
    }
    finishApiActivity({ isWrite, ok: true, message: activitySuccessMessage(path, 'POST') })
    return body as { url: string; publicId: string; resourceType: 'image' | 'raw'; originalName: string; bytes: number }
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    const message = error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
      ? 'The upload took too long. Please check your connection and try again.'
      : (error instanceof Error ? error.message : 'Upload failed')
    finishApiActivity({ isWrite, ok: false, message })
    throw new ApiRequestError(0, { message })
  } finally {
    timeoutSignal.cleanup()
  }
}

export const api = {
  health: () => request<{ ok: boolean }>('/health'),
  login: (email: string, password: string) => request<{ token: string; session: Session; db: EduFlowDB; accessRestriction?: ApiFailure | null }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  requestPasswordOtp: (email: string) => request<{ message: string }>('/auth/password-recovery/request', { method: 'POST', body: JSON.stringify({ email }) }),
  confirmPasswordReset: (email: string, otp: string, newPassword: string) => request<{ message: string }>('/auth/password-recovery/confirm', { method: 'POST', body: JSON.stringify({ email, otp, newPassword }) }),
  changePassword: (currentPassword: string, newPassword: string) => request<{ message: string }>('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  loadState: () => request<{ db: EduFlowDB }>('/state'),
  saveState: (db: EduFlowDB) => request<{ db: EduFlowDB }>('/state', { method: 'PUT', body: JSON.stringify({ db }) }),
  uploadFile: (file: File, purpose = 'documents') => uploadRequest(file, purpose),
  deleteFile: (publicId: string, resourceType: 'image' | 'raw' = 'image') => request<{ message: string }>('/uploads', { method: 'DELETE', body: JSON.stringify({ publicId, resourceType }) }),
  calendar: (from?: string, to?: string) => request<{ events: CalendarEvent[]; holidayStatus?: 'built-in' | 'synced' | 'unavailable' }>(`/calendar${from || to ? `?from=${encodeURIComponent(from || '')}&to=${encodeURIComponent(to || '')}` : ''}`),
  createCalendarEvent: (event: Partial<CalendarEvent>) => request<{ event: CalendarEvent }>('/calendar', { method: 'POST', body: JSON.stringify(event) }),
  updateCalendarEvent: (id: string, event: Partial<CalendarEvent>) => request<{ message: string }>(`/calendar/${id}`, { method: 'PUT', body: JSON.stringify(event) }),
  deleteCalendarEvent: (id: string) => request<{ message: string }>(`/calendar/${id}`, { method: 'DELETE' }),
  systemStats: () => request<{ mongo: { connected: boolean }; redis: { configured: boolean; connected: boolean }; email: { configured: boolean; provider: string }; monitoring: { configured: boolean; webhookConfigured: boolean; alertEmailConfigured: boolean; recent: Array<{ id: string; at: string; level: string; message: string }> }; uptimeSeconds: number }>('/system/stats'),
  platformAnalytics: () => request<PlatformAnalyticsResponse>('/system/admin-analytics'),
}
