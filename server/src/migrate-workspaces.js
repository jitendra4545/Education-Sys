import 'dotenv/config'
import mongoose from 'mongoose'
import { connectDb } from './config/db.js'
import { Workspace } from './models/Workspace.js'
import { writeWorkspaceData } from './services/workspace-store.js'

async function run() {
  await connectDb()
  const cursor = Workspace.find({}).lean().cursor()
  let migrated = 0
  for await (const workspace of cursor) {
    await writeWorkspaceData(workspace.schoolId, workspace.data || {})
    migrated += 1
    if (migrated % 25 === 0) console.log(`[EduFlow] Migrated ${migrated} legacy workspaces`)
  }
  console.log(`[EduFlow] Workspace partition migration complete: ${migrated} school(s)`)
  await mongoose.disconnect()
}

run().catch((error) => { console.error(error); process.exit(1) })
