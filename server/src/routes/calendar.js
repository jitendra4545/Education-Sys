import express from 'express'
import { authRequired, requireActiveSchool } from '../middleware/auth.js'
import { writeRateLimiter } from '../middleware/rate-limits.js'
import { CalendarEvent } from '../models/CalendarEvent.js'
import { cacheDeletePrefix, cacheRemember } from '../services/cache-service.js'

import { defaultCalendarEvents, holidayRange, mergeCalendarEvents } from '../services/holiday-service.js'

export const calendarRouter = express.Router()
calendarRouter.use(authRequired, requireActiveSchool)

function calendarCacheKey(req, from, to) {
  const scope = req.user.role === 'Administrator' ? 'platform' : req.user.schoolId
  return `calendar:${req.user.role}:${scope}:${from || 'any'}:${to || 'any'}`
}

async function invalidateCalendar(schoolId = null) {
  await cacheDeletePrefix('calendar:Administrator:platform:')
  if (schoolId) {
    await cacheDeletePrefix(`calendar:School Admin:${schoolId}:`)
    await cacheDeletePrefix(`calendar:Teacher:${schoolId}:`)
  } else {
    await cacheDeletePrefix('calendar:School Admin:')
    await cacheDeletePrefix('calendar:Teacher:')
  }
}

calendarRouter.get('/', async (req, res, next) => {
  try {
    const from = String(req.query.from || '')
    const to = String(req.query.to || '')
    try { holidayRange(from, to) } catch (error) { return res.status(400).json({ message: error.message }) }
    const events = await cacheRemember(calendarCacheKey(req, from, to), Number(process.env.CALENDAR_CACHE_TTL_SECONDS || 60), async () => {
      const base = req.user.role === 'Administrator'
        ? {}
        : { $or: [{ schoolId: req.user.schoolId }, { visibility: 'All', schoolId: null }] }
      const range = {}
      if (from) range.endDate = { ...(range.endDate || {}), $gte: from }
      if (to) range.startDate = { ...(range.startDate || {}), $lte: to }
      const query = Object.keys(range).length ? { $and: [base, range] } : base
      const rows = await CalendarEvent.find(query).sort({ startDate: 1, title: 1 }).lean()
      return rows.map((item) => ({ id: item.appId, schoolId: item.schoolId || undefined, title: item.title, description: item.description, type: item.type, startDate: item.startDate, endDate: item.endDate, allDay: item.allDay, visibility: item.visibility, createdBy: item.createdBy, createdByRole: item.createdByRole }))
    })
    res.set('Cache-Control', 'private, no-cache')
    const defaults = await defaultCalendarEvents(from, to)
    res.json({ events: mergeCalendarEvents(events, defaults.events), holidayStatus: defaults.holidayStatus })
  } catch (error) { next(error) }
})

calendarRouter.post('/', writeRateLimiter(), async (req, res, next) => {
  try {
    if (!['Administrator', 'School Admin'].includes(req.user.role)) return res.status(403).json({ message: 'Only Administrator or Institution Admin can create calendar events' })
    const body = req.body || {}
    if (String(body.id || '').startsWith('default:')) return res.status(400).json({ message: 'This event identifier is reserved for automatic holidays' })
    if (!body.title || !body.startDate || !body.endDate) return res.status(400).json({ message: 'Title, start date and end date are required' })
    if (body.endDate < body.startDate) return res.status(400).json({ message: 'End date cannot be before start date' })
    const schoolId = req.user.role === 'Administrator' ? (body.schoolId || null) : req.user.schoolId
    const visibility = req.user.role === 'Administrator' && !schoolId ? 'All' : 'School'
    const event = await CalendarEvent.create({
      appId: body.id || `cal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      schoolId,
      title: body.title,
      description: body.description || '',
      type: body.type || 'Event',
      startDate: body.startDate,
      endDate: body.endDate,
      allDay: body.allDay !== false,
      visibility,
      createdBy: req.user.name,
      createdByRole: req.user.role,
    })
    await invalidateCalendar(schoolId)
    res.status(201).json({ event: { id: event.appId, schoolId: event.schoolId || undefined, title: event.title, description: event.description, type: event.type, startDate: event.startDate, endDate: event.endDate, allDay: event.allDay, visibility: event.visibility, createdBy: event.createdBy, createdByRole: event.createdByRole } })
  } catch (error) { next(error) }
})

calendarRouter.put('/:id', writeRateLimiter(), async (req, res, next) => {
  try {
    if (req.params.id.startsWith('default:')) return res.status(403).json({ message: 'Default holidays are read-only. Add an institution event for additional notes.' })
    if (!['Administrator', 'School Admin'].includes(req.user.role)) return res.status(403).json({ message: 'Permission denied' })
    const existing = await CalendarEvent.findOne({ appId: req.params.id })
    if (!existing) return res.status(404).json({ message: 'Calendar event not found' })
    if (req.user.role === 'School Admin' && existing.schoolId !== req.user.schoolId) return res.status(403).json({ message: 'Permission denied' })
    const fields = ['title', 'description', 'type', 'startDate', 'endDate', 'allDay']
    for (const key of fields) if (req.body?.[key] !== undefined) existing[key] = req.body[key]
    if (existing.endDate < existing.startDate) return res.status(400).json({ message: 'End date cannot be before start date' })
    await existing.save()
    await invalidateCalendar(existing.schoolId)
    res.json({ message: 'Calendar event updated' })
  } catch (error) { next(error) }
})

calendarRouter.delete('/:id', writeRateLimiter(), async (req, res, next) => {
  try {
    if (req.params.id.startsWith('default:')) return res.status(403).json({ message: 'Default holidays are read-only. Add an institution event for additional notes.' })
    if (!['Administrator', 'School Admin'].includes(req.user.role)) return res.status(403).json({ message: 'Permission denied' })
    const existing = await CalendarEvent.findOne({ appId: req.params.id })
    if (!existing) return res.status(404).json({ message: 'Calendar event not found' })
    if (req.user.role === 'School Admin' && existing.schoolId !== req.user.schoolId) return res.status(403).json({ message: 'Permission denied' })
    const schoolId = existing.schoolId
    await existing.deleteOne()
    await invalidateCalendar(schoolId)
    res.json({ message: 'Calendar event deleted' })
  } catch (error) { next(error) }
})
