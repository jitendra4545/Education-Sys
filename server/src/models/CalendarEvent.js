import mongoose from 'mongoose'

const calendarEventSchema = new mongoose.Schema({
  appId: { type: String, required: true, unique: true, index: true },
  schoolId: { type: String, default: null, index: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  type: { type: String, enum: ['Holiday', 'Event', 'Exam', 'Meeting', 'Reminder'], default: 'Event', index: true },
  startDate: { type: String, required: true, index: true },
  endDate: { type: String, required: true, index: true },
  allDay: { type: Boolean, default: true },
  visibility: { type: String, enum: ['All', 'School'], default: 'School' },
  createdBy: { type: String, required: true },
  createdByRole: { type: String, required: true },
}, { timestamps: true })

calendarEventSchema.index({ schoolId: 1, startDate: 1, endDate: 1 })
calendarEventSchema.index({ visibility: 1, schoolId: 1, startDate: 1 })
calendarEventSchema.index({ type: 1, startDate: 1 })

export const CalendarEvent = mongoose.model('CalendarEvent', calendarEventSchema)
