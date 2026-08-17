import { redactSecrets, type EduFlowDB } from './eduflow-store'

const DB_NAME = 'eduflow-offline-v1'
const STORE = 'snapshots'
const KEY = 'latest'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function cacheOfflineDb(db: EduFlowDB) {
  if (!('indexedDB' in window)) return
  const idb = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(redactSecrets(db), KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  idb.close()
}

export async function readOfflineDb(): Promise<EduFlowDB | null> {
  if (!('indexedDB' in window)) return null
  const idb = await openDb()
  const result = await new Promise<EduFlowDB | null>((resolve, reject) => {
    const tx = idb.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(KEY)
    request.onsuccess = () => resolve(request.result || null)
    request.onerror = () => reject(request.error)
  })
  idb.close()
  return result
}

export async function clearOfflineDb() {
  if (!('indexedDB' in window)) return
  const idb = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  idb.close()
}
