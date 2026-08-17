import mongoose from 'mongoose'

export async function connectDb() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/eduflow'
  mongoose.set('strictQuery', true)
  mongoose.set('autoIndex', process.env.MONGO_AUTO_INDEX !== 'false')
  await mongoose.connect(uri, {
    maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE || 50),
    minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE || 5),
    serverSelectionTimeoutMS: Number(process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS || 5000),
    socketTimeoutMS: Number(process.env.MONGO_SOCKET_TIMEOUT_MS || 45000),
    maxIdleTimeMS: Number(process.env.MONGO_MAX_IDLE_TIME_MS || 30000),
  })
  console.log(`[EduFlow] MongoDB connected: ${mongoose.connection.name} (pool ${process.env.MONGO_MIN_POOL_SIZE || 5}-${process.env.MONGO_MAX_POOL_SIZE || 50})`)
}

export function mongoHealth() {
  return { connected: mongoose.connection.readyState === 1, readyState: mongoose.connection.readyState }
}
