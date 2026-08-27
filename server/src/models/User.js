import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  // Incremented whenever the password changes so previously issued JWTs become invalid.
  passwordVersion: { type: Number, default: 0, min: 0 },
  role: { type: String, enum: ['Administrator', 'School Admin', 'Teacher'], required: true, index: true },
  schoolId: { type: String, default: null, index: true },
  teacherId: { type: String, default: null },
  active: { type: Boolean, default: true, index: true },
  founderName: { type: String, default: '', trim: true },
  founderSignature: { type: String, default: '' },
  founderSignaturePublicId: { type: String, default: '' },
}, { timestamps: true })

userSchema.index({ schoolId: 1, role: 1, active: 1 })
userSchema.index({ schoolId: 1, teacherId: 1 })

export const User = mongoose.model('User', userSchema)
