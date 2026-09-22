import express from 'express'
import multer from 'multer'
import { allowRoles, authRequired, requireActiveSchool } from '../middleware/auth.js'
import { uploadRateLimiter } from '../middleware/rate-limits.js'
import { cloudinary, cloudinaryConfigured, configureCloudinary } from '../config/cloudinary.js'

export const uploadsRouter = express.Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    cb(allowed.includes(file.mimetype) ? null : new Error('Only JPG, PNG, WEBP and PDF files are supported'), allowed.includes(file.mimetype))
  },
})

uploadsRouter.use(authRequired, requireActiveSchool, allowRoles('Administrator', 'School Admin'), uploadRateLimiter())

uploadsRouter.post('/', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'File is required' })
    if (!cloudinaryConfigured()) return res.status(503).json({ message: 'Cloudinary is not configured on the server' })
    configureCloudinary()
    const schoolFolder = req.user.role === 'Administrator' ? 'platform' : (req.user.schoolId || 'platform')
    const purpose = String(req.body?.purpose || 'documents').replace(/[^a-zA-Z0-9_-]/g, '')
    const resourceType = req.file.mimetype === 'application/pdf' ? 'raw' : 'image'
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({
        folder: `eduflow/${schoolFolder}/${purpose}`,
        resource_type: resourceType,
        use_filename: true,
        unique_filename: true,
        overwrite: false,
      }, (error, uploaded) => error ? reject(error) : resolve(uploaded))
      stream.end(req.file.buffer)
    })
    res.status(201).json({
      url: result.secure_url,
      publicId: result.public_id,
      resourceType: result.resource_type,
      originalName: req.file.originalname,
      bytes: result.bytes,
      format: result.format,
    })
  } catch (error) { next(error) }
})

uploadsRouter.delete('/', async (req, res, next) => {
  try {
    const publicId = String(req.body?.publicId || '')
    if (!publicId) return res.status(400).json({ message: 'publicId is required' })
    if (!cloudinaryConfigured()) return res.status(503).json({ message: 'Cloudinary is not configured on the server' })
    configureCloudinary()
    const resourceType = req.body?.resourceType === 'raw' ? 'raw' : 'image'
    if (req.user.role === 'School Admin' && !publicId.startsWith(`eduflow/${req.user.schoolId}/`)) return res.status(403).json({ message: 'Cannot delete a file outside this institution' })
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true })
    res.json({ message: 'File removed' })
  } catch (error) { next(error) }
})
