import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  stages: [
    { duration: '20s', target: Number(__ENV.VUS || 20) },
    { duration: '40s', target: Number(__ENV.VUS || 20) },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000'],
  },
}

const base = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '')

export function setup() {
  if (!__ENV.LOGIN_EMAIL || !__ENV.LOGIN_PASSWORD) return { token: '' }
  const response = http.post(`${base}/api/auth/login`, JSON.stringify({ email: __ENV.LOGIN_EMAIL, password: __ENV.LOGIN_PASSWORD }), {
    headers: { 'Content-Type': 'application/json' },
  })
  check(response, { 'login succeeds': (r) => r.status === 200 })
  return { token: response.json('token') || '' }
}

export default function (data) {
  const health = http.get(`${base}/api/health/ready`)
  check(health, { 'ready is 200': (r) => r.status === 200 })

  if (data.token) {
    const state = http.get(`${base}/api/state`, { headers: { Authorization: `Bearer ${data.token}` } })
    check(state, { 'state is 200': (r) => r.status === 200 })
  }
  sleep(Math.random() * 1.5 + 0.5)
}
