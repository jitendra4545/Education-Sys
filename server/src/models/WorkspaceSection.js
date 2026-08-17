import mongoose from 'mongoose'

const workspaceSectionSchema = new mongoose.Schema({
  schoolId: { type: String, required: true, index: true },
  section: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  checksum: { type: String, required: true },
}, { timestamps: true, minimize: false })

workspaceSectionSchema.index({ schoolId: 1, section: 1 }, { unique: true })
workspaceSectionSchema.index({ schoolId: 1, updatedAt: -1 })

export const WorkspaceSection = mongoose.model('WorkspaceSection', workspaceSectionSchema)
