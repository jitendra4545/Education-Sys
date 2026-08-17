import type { CalendarEvent, EduFlowDB, Session } from './eduflow-store'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const TOKEN_KEY = 'eduflow-api-token-v2'

export type ApiFailure = {
  message: string
  code?: string
  schoolName?: string
  accessStartsAt?: string | null
  accessEndsAt?: string | null
  onboardingFee?: number
  onboardingPaid?: boolean
  subscriptionFee?: number
  subscriptionCycle?: string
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

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${API_URL}${path}`, { ...init, headers })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiRequestError(response.status, body as ApiFailure)
  return body as T
}


async function uploadRequest(file: File, purpose: string) {
  const token = getToken()
  const form = new FormData()
  form.append('file', file)
  form.append('purpose', purpose)
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${API_URL}/uploads`, { method: 'POST', headers, body: form })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiRequestError(response.status, body as ApiFailure)
  return body as { url: string; publicId: string; resourceType: 'image' | 'raw'; originalName: string; bytes: number }
}

export const api = {
  health: () => request<{ ok: boolean }>('/health'),
  login: (email: string, password: string) => request<{ token: string; session: Session; db: EduFlowDB }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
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
