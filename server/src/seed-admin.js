import 'dotenv/config'
import mongoose from 'mongoose'
import { connectDb } from './config/db.js'
import { ensureAdministrator, DEFAULT_ADMIN_EMAIL } from './services/administrator-service.js'

async function run() {
  await connectDb()
  await ensureAdministrator({ resetPassword: true })
  console.log(`[EduFlow] Administrator credentials updated for ${DEFAULT_ADMIN_EMAIL}`)
  await mongoose.disconnect()
}

run().catch((error) => { console.error(error); process.exit(1) })
