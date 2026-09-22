import { cacheGet, cacheSet } from './cache-service.js'

const DAY = 86400000
const FIXED = [['01-26', 'Republic Day'], ['08-15', 'Independence Day'], ['10-02', 'Gandhi Jayanti']]

export function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
}

export function holidayRange(from, to, now = new Date()) {
  const year = now.getUTCFullYear()
  from = from || `${to && validDate(to) ? to.slice(0, 4) : year}-01-01`
  to = to || `${from.slice(0, 4)}-12-31`
  if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * DAY || Number(from.slice(0, 4)) < 1900 || Number(to.slice(0, 4)) > 2200) {
    throw new Error('Choose a valid calendar range of at most 367 days between 1900 and 2200')
  }
  return { from, to }
}

function event(date, title, source, description = '') {
  return { id: `default:${source}:${date}:${encodeURIComponent(title)}`, title, description, type: 'Holiday', startDate: date, endDate: date, allDay: true, visibility: 'All', createdBy: 'Calendar defaults', createdByRole: 'Administrator', isDefault: true, source }
}

export function fixedHolidays(year) {
  return FIXED.map(([date, title]) => event(`${year}-${date}`, title, 'national', 'Fixed national holiday in India.'))
}

export function parseProviderHolidays(payload, year) {
  if (payload?.meta?.code !== 200 || !Array.isArray(payload?.response?.holidays)) throw new Error('Invalid holiday response')
  const result = new Map()
  for (const item of payload.response.holidays) {
    const date = item.date?.iso?.slice(0, 10)
    // Exclude regional, optional and observance-only entries, even if returned by the provider.
    if (typeof item.name !== 'string' || !item.name.trim() || !validDate(date || '') || !date.startsWith(`${year}-`) || !item.type?.includes('National holiday') || item.locations !== 'All') continue
    const title = item.name.trim()
    result.set(`${date}:${title.toLowerCase()}`, event(date, title, 'calendarific', typeof item.description === 'string' ? item.description : 'Nationwide public holiday in India.'))
  }
  return [...result.values()]
}

const pending = new Map()
export async function indianHolidays(year, { apiKey = process.env.CALENDARIFIC_API_KEY, fetcher = fetch, get = cacheGet, set = cacheSet } = {}) {
  if (!apiKey) return { events: fixedHolidays(year), status: 'built-in' }
  const key = `india-holidays:v1:${year}`
  const cached = await get(key)
  if (cached) return cached
  if (pending.has(key)) return pending.get(key)
  const task = (async () => {
    try {
      const query = new URLSearchParams({ api_key: apiKey, country: 'IN', year: String(year), type: 'national' })
      const response = await fetcher(`https://calendarific.com/api/v2/holidays?${query}`, { signal: AbortSignal.timeout(6000) })
      if (!response.ok) throw new Error('Holiday service unavailable')
      const imported = parseProviderHolidays(await response.json(), year)
      if (!imported.length) throw new Error('No nationwide holidays returned')
      const fixed = fixedHolidays(year)
      const result = { events: [...fixed, ...imported.filter((item) => !fixed.some((holiday) => holiday.startDate === item.startDate))], status: 'synced' }
      await set(key, result, 86400)
      return result
    } catch {
      // Never log the provider URL: it contains the API key. Retry after a short cooldown.
      const result = { events: fixedHolidays(year), status: 'unavailable' }
      await set(key, result, 300)
      return result
    }
  })()
  pending.set(key, task)
  try { return await task } finally { pending.delete(key) }
}

export async function defaultCalendarEvents(from, to, loader = indianHolidays) {
  const range = holidayRange(from, to)
  const years = Array.from({ length: Number(range.to.slice(0, 4)) - Number(range.from.slice(0, 4)) + 1 }, (_, index) => Number(range.from.slice(0, 4)) + index)
  const results = await Promise.all(years.map((year) => loader(year)))
  const events = results.flatMap((result) => result.events).filter((item) => item.startDate >= range.from && item.startDate <= range.to)
  for (let day = Date.parse(`${range.from}T00:00:00Z`); day <= Date.parse(`${range.to}T00:00:00Z`); day += DAY) {
    const date = new Date(day)
    if (date.getUTCDay() === 0) events.push(event(date.toISOString().slice(0, 10), 'Sunday', 'sunday', 'Weekly holiday.'))
  }
  const status = results.some((result) => result.status === 'unavailable') ? 'unavailable' : results.every((result) => result.status === 'synced') ? 'synced' : 'built-in'
  return { events, holidayStatus: status }
}

export function mergeCalendarEvents(manual, defaults) {
  // A matching manual holiday is authoritative; unrelated events on the same date remain visible.
  const keys = new Set(manual.filter((item) => item.type === 'Holiday').map((item) => `${item.startDate}:${item.title.trim().toLowerCase()}`))
  return [...manual, ...defaults.filter((item) => !keys.has(`${item.startDate}:${item.title.trim().toLowerCase()}`))].sort((a, b) => a.startDate.localeCompare(b.startDate) || Number(!!a.isDefault) - Number(!!b.isDefault) || a.title.localeCompare(b.title))
}
