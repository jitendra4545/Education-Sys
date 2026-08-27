import mongoose from 'mongoose'
import { SALES_LOST_REASONS, SALES_STAGES } from '../domain/sales-rules.js'

const salesLeadSchema = new mongoose.Schema({
  appId: { type: String, required: true, unique: true, index: true },
  schoolName: { type: String, required: true, trim: true, index: true },
  contactPerson: { type: String, default: '', trim: true },
  phone: { type: String, default: '', trim: true },
  email: { type: String, default: '', lowercase: true, trim: true },
  city: { type: String, default: '', trim: true, index: true },
  estimatedStudents: { type: Number, default: 0, min: 0 },
  stage: { type: String, enum: SALES_STAGES, default: 'LEAD', index: true },
  lostReason: { type: String, enum: ['', ...SALES_LOST_REASONS], default: '' },
  notes: { type: String, default: '', maxlength: 4000 },
  nextFollowUp: { type: String, default: '', index: true },
  source: { type: String, default: 'Direct visit', trim: true },
  linkedSchoolId: { type: String, default: '', index: true },
}, { timestamps: true })

salesLeadSchema.index({ stage: 1, nextFollowUp: 1 })
salesLeadSchema.index({ createdAt: -1 })

export const SalesLead = mongoose.model('SalesLead', salesLeadSchema)
