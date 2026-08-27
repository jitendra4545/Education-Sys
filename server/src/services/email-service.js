const RESEND_ENDPOINT = 'https://api.resend.com/emails'

export function emailDeliveryStatus() {
  return {
    provider: process.env.EMAIL_PROVIDER || 'resend',
    configured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    from: process.env.EMAIL_FROM || '',
  }
}

export async function sendEmail({ to, subject, text, html }) {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM
  if (!apiKey || !from) {
    const error = new Error('Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.')
    error.code = 'EMAIL_NOT_CONFIGURED'
    throw error
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), Number(process.env.EMAIL_TIMEOUT_MS || 10000))
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
      signal: controller.signal,
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(body?.message || `Email provider rejected the request (${response.status})`)
      error.code = 'EMAIL_DELIVERY_FAILED'
      throw error
    }
    return body
  } finally {
    clearTimeout(timeout)
  }
}
