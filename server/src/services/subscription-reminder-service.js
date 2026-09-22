import { School } from '../models/School.js'
import { subscriptionReminderThreshold } from '../domain/production-rules.js'
import { sendEmail, emailDeliveryStatus } from './email-service.js'
import { captureOperationalAlert } from './monitoring-service.js'

let reminderTimer = null

function reminderCopy(school, days) {
  return {
    subject: `EduPro subscription expires in ${days} day${days === 1 ? '' : 's'}`,
    text: `Hello ${school.adminName || 'Institution Admin'},\n\nYour EduPro subscription for ${school.name} expires in ${days} day${days === 1 ? '' : 's'} on ${school.accessEndsAt}. Please contact the EduPro Team to renew service and avoid interruption.\n\nSupport: ${process.env.SUPPORT_PHONE || '+91 90000 00000'}`,
  }
}

export async function runSubscriptionReminders(now = new Date()) {
  if (!emailDeliveryStatus().configured) return { checked: 0, sent: 0, skipped: 'email-not-configured' }
  const schools = await School.find({ active: true, onboardingPaid: true, accessEndsAt: { $nin: ['', null] } })
  let sent = 0
  for (const school of schools) {
    const threshold = subscriptionReminderThreshold(school.accessEndsAt, now)
    if (!threshold) continue
    const key = `${school.accessEndsAt}:${threshold}`
    if ((school.subscriptionReminderKeys || []).includes(key)) continue
    try {
      const copy = reminderCopy(school, threshold)
      await sendEmail({ to: school.adminEmail, subject: copy.subject, text: copy.text })
      school.subscriptionReminderKeys = [...new Set([...(school.subscriptionReminderKeys || []), key])].slice(-24)
      await school.save()
      sent += 1
    } catch (error) {
      await captureOperationalAlert(error, { key: `subscription-reminder:${school.appId}:${key}`, area: 'subscription-reminder', schoolId: school.appId })
    }
  }
  return { checked: schools.length, sent }
}

export function startSubscriptionReminderScheduler() {
  if (reminderTimer) return () => undefined
  const run = () => runSubscriptionReminders().catch((error) => captureOperationalAlert(error, { key: 'subscription-reminder-job', area: 'subscription-reminder' }))
  const startup = setTimeout(run, 8000)
  startup.unref?.()
  reminderTimer = setInterval(run, Math.max(3600000, Number(process.env.SUBSCRIPTION_REMINDER_INTERVAL_MS || 21600000)))
  reminderTimer.unref?.()
  return () => { clearInterval(reminderTimer); reminderTimer = null }
}
