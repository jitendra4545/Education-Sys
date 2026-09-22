import mongoose from 'mongoose' 

const schoolSchema = new mongoose.Schema({
  appId: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, trim: true, uppercase: true, index: true },
  institutionType: { type: String, enum: ['School', 'College', 'Institute', 'Coaching Centre', 'Tuition Centre', 'Other'], default: 'School' },
  classLabel: { type: String, default: 'Class', trim: true },
  sectionLabel: { type: String, default: 'Section', trim: true },
  city: { type: String, default: '' },
  address: { type: String, default: '' },
  phone: { type: String, default: '' },
  email: { type: String, default: '', lowercase: true, trim: true },
  logo: { type: String, default: '' },
  logoPublicId: { type: String, default: '' },
  principalName: { type: String, default: '' },
  principalSignature: { type: String, default: '' },
  principalSignaturePublicId: { type: String, default: '' },
  adminName: { type: String, required: true, trim: true },
  adminEmail: { type: String, required: true, lowercase: true, trim: true },
  activeAcademicYear: { type: String, required: true },
  academicStartMonth: { type: Number, default: 4, min: 1, max: 12 },
  receiptPrefix: { type: String, default: 'EDF', trim: true, uppercase: true },
  active: { type: Boolean, default: true, index: true },
  onboardingFee: { type: Number, default: 0, min: 0 },
  onboardingPaid: { type: Boolean, default: false, index: true },
  onboardingPaidAt: { type: String, default: '' },
  onboardingFreeDays: { type: Number, default: 0, min: 0 },
  subscriptionPlan: { type: String, enum: ['Starter', 'Growth', 'Pro', 'Custom'], default: 'Growth', index: true },
  studentLimit: { type: Number, default: 500, min: 1 },
  subscriptionCycle: { type: String, enum: ['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly', 'Custom'], default: 'Yearly' },
  subscriptionFee: { type: Number, default: 0, min: 0 },
  customTenureDays: { type: Number, default: 30, min: 1 },
  accessStartsAt: { type: String, default: '' },
  accessEndsAt: { type: String, default: '', index: true },
  privacyAcceptedAt: { type: String, default: '' },
  privacyVersion: { type: String, default: '' },
  registeredAt: { type: String, default: '' },
  subscriptionReminderKeys: [{ type: String }],
  subscriptionPayments: [{
    id: { type: String, required: true },
    type: { type: String, enum: ['Onboarding', 'Subscription'], required: true },
    amount: { type: Number, required: true, min: 0 },
    paidAt: { type: String, required: true },
    method: { type: String, default: 'Manual' },
    reference: { type: String, default: '' },
    accessFrom: { type: String, default: '' },
    accessUntil: { type: String, default: '' },
    notes: { type: String, default: '' },
    recordedBy: { type: String, default: 'Administrator' },
  }],
}, { timestamps: true })

schoolSchema.index({ code: 1 }, { unique: true })
schoolSchema.index({ active: 1, accessEndsAt: 1 })
schoolSchema.index({ onboardingPaid: 1, active: 1 })
schoolSchema.index({ createdAt: -1 })

export const School = mongoose.model('School', schoolSchema)
