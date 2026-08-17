import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['Administrator', 'School Admin', 'Teacher'], required: true, index: true },
  schoolId: { type: String, default: null, index: true },
  teacherId: { type: String, default: null },
  active: { type: Boolean, default: true, index: true },
}, { timestamps: true })

userSchema.index({ schoolId: 1, role: 1, active: 1 })
userSchema.index({ schoolId: 1, teacherId: 1 })

export const User = mongoose.model('User', userSchema)
