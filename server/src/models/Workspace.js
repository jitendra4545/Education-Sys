import mongoose from 'mongoose'

const workspaceSchema = new mongoose.Schema({
  schoolId: { type: String, required: true, unique: true, index: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
}, { timestamps: true, minimize: false })

export const Workspace = mongoose.model('Workspace', workspaceSchema)
