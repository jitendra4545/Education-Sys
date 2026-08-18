import type { CalendarEvent, EduFlowDB, Session } from './eduflow-store'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const TOKEN_KEY = 'eduflow-api-token-v2'
const REQUEST_TIMEOUT_MS = Number(import.meta.env.VITE_API_TIMEOUT_MS || 30000)

export const API_ACTIVITY_EVENT = 'edupro:api-activity'

export type ApiActivityRequest = {
  id: string
  path: string
  method: string
  label: string
  startedAt: number
  blocking: boolean
}

export type ApiActivitySnapshot = {
  requests: ApiActivityRequest[]
  activeCount: number
  blockingCount: number
  lastResult?: {
    id: string
    ok: boolean
    label: string
    method: string
    message?: string
    finishedAt: number
  }
}

const activeRequests = new Map<string, ApiActivityRequest>()
let lastResult: ApiActivitySnapshot['lastResult']

function activityLabel(path: string, method: string) {
  const upper = method.toUpperCase()
  if (path.includes('/auth/login')) return 'Signing in'
  if (path.includes('/auth/reset')) return 'Resetting password'
  if (path.includes('/auth/change-password')) return 'Updating password'
  if (path.includes('/uploads') && upper === 'POST') return 'Uploading file'
  if (path.includes('/uploads') && upper === 'DELETE') return 'Removing file'
  if (path.includes('/calendar') && upper === 'GET') return 'Loading calendar'
  if (path.includes('/calendar') && upper === 'POST') return 'Creating calendar event'
  if (path.includes('/calendar') && upper === 'PUT') return 'Updating calendar event'
  if (path.includes('/calendar') && upper === 'DELETE') return 'Deleting calendar event'
  if (path === '/state' && upper === 'GET') return 'Loading school data'
  if (path === '/state' && upper === 'PUT') return 'Saving changes'
  if (path.includes('/health')) return 'Checking service status'
  if (upper === 'GET') return 'Loading data'
  if (upper === 'DELETE') return 'Deleting record'
  if (upper === 'POST') return 'Submitting request'
  if (upper === 'PUT' || upper === 'PATCH') return 'Saving changes'
  return 'Processing request'
}

function emitActivity() {
  if (typeof window === 'undefined') return
  const requests = Array.from(activeRequests.values())
  const snapshot: ApiActivitySnapshot = {
    requests,
    activeCount: requests.length,
    blockingCount: requests.filter((request) => request.blocking).length,
    lastResult,
  }
  window.dispatchEvent(new CustomEvent<ApiActivitySnapshot>(API_ACTIVITY_EVENT, { detail: snapshot }))
}

function beginActivity(path: string, method: string) {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  const normalizedMethod = method.toUpperCase()
  const request: ApiActivityRequest = {
    id,
    path,
    method: normalizedMethod,
    label: activityLabel(path, normalizedMethod),
    startedAt: Date.now(),
    blocking: !['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod),
  }
  activeRequests.set(id, request)
  emitActivity()
  return request
}

function finishActivity(request: ApiActivityRequest, ok: boolean, message?: string) {
  activeRequests.delete(request.id)
  lastResult = {
    id: request.id,
    ok,
    label: request.label,
    method: request.method,
    message,
    finishedAt: Date.now(),
  }
  emitActivity()
}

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
  const activity = beginActivity(path, method)
  const timeoutSignal = createTimeoutSignal(init.signal)
  try {
    const headers = new Headers(init.headers)
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const response = await fetch(`${API_URL}${path}`, { ...init, headers, signal: timeoutSignal.signal })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const failure = body as ApiFailure
      finishActivity(activity, false, failure.message || `Request failed (${response.status})`)
      throw new ApiRequestError(response.status, failure)
    }
    finishActivity(activity, true)
    return body as T
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    const message = error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
      ? 'The request took too long. Please check your connection and try again.'
      : (error instanceof Error ? error.message : 'Network request failed')
    finishActivity(activity, false, message)
    throw new ApiRequestError(0, { message })
  } finally {
    timeoutSignal.cleanup()
  }
}

async function uploadRequest(file: File, purpose: string) {
  const path = '/uploads'
  const activity = beginActivity(path, 'POST')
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
      const failure = body as ApiFailure
      finishActivity(activity, false, failure.message || `Upload failed (${response.status})`)
      throw new ApiRequestError(response.status, failure)
    }
    finishActivity(activity, true)
    return body as { url: string; publicId: string; resourceType: 'image' | 'raw'; originalName: string; bytes: number }
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    const message = error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
      ? 'The upload took too long. Please check your connection and try again.'
      : (error instanceof Error ? error.message : 'Upload failed')
    finishActivity(activity, false, message)
    throw new ApiRequestError(0, { message })
  } finally {
    timeoutSignal.cleanup()
  }
}

export const api = {
  health: () => request<{ ok: boolean }>('/health'),
  login: (email: string, password: string) => request<{ token: string; session: Session; db: EduFlowDB; accessRestriction?: ApiFailure | null }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  resetPassword: (email: string, newPassword: string) => request<{ message: string }>('/auth/reset', { method: 'POST', body: JSON.stringify({ email, newPassword }) }),
  changePassword: (currentPassword: string, newPassword: string) => request<{ message: string }>('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  loadState: () => request<{ db: EduFlowDB }>('/state'),
  saveState: (db: EduFlowDB) => request<{ db: EduFlowDB }>('/state', { method: 'PUT', body: JSON.stringify({ db }) }),
  uploadFile: (file: File, purpose = 'documents') => uploadRequest(file, purpose),
  deleteFile: (publicId: string, resourceType: 'image' | 'raw' = 'image') => request<{ message: string }>('/uploads', { method: 'DELETE', body: JSON.stringify({ publicId, resourceType }) }),
  calendar: (from?: string, to?: string) => request<{ events: CalendarEvent[] }>(`/calendar${from || to ? `?from=${encodeURIComponent(from || '')}&to=${encodeURIComponent(to || '')}` : ''}`),
  createCalendarEvent: (event: Partial<CalendarEvent>) => request<{ event: CalendarEvent }>('/calendar', { method: 'POST', body: JSON.stringify(event) }),
  updateCalendarEvent: (id: string, event: Partial<CalendarEvent>) => request<{ message: string }>(`/calendar/${id}`, { method: 'PUT', body: JSON.stringify(event) }),
  deleteCalendarEvent: (id: string) => request<{ message: string }>(`/calendar/${id}`, { method: 'DELETE' }),
}
