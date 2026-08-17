import 'dotenv/config'
import mongoose from 'mongoose'
import { connectDb } from './config/db.js'
import { School } from './models/School.js'
import { writeWorkspaceData } from './services/workspace-store.js'
import { seedState } from './seed-data.js'
import { syncUsersForSchool } from './services/state-service.js'
import { ensureAdministrator } from './services/administrator-service.js'

async function run() {
  if (process.env.ALLOW_SAMPLE_SEED !== 'true') throw new Error('Set ALLOW_SAMPLE_SEED=true to load sample school data')
  await connectDb()
  await ensureAdministrator()
  const state = seedState()
  for (const school of state.schools) {
    const { id, adminPassword: _password, ...rest } = school
    await School.findOneAndUpdate({ appId: id }, { $set: { appId: id, ...rest } }, { upsert: true, new: true })
    await syncUsersForSchool(school, state.data[id])
    const stored = { ...state.data[id], teachers: (state.data[id].teachers || []).map((teacher) => ({ ...teacher, password: '' })) }
    await writeWorkspaceData(id, stored)
  }
  console.log('[EduFlow] Optional sample school data loaded')
  await mongoose.disconnect()
}

run().catch((error) => { console.error(error); process.exit(1) })
