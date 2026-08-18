import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, LoaderCircle, TriangleAlert } from 'lucide-react'
import { API_ACTIVITY_EVENT, type ApiActivitySnapshot } from '../lib/api'

const EMPTY: ApiActivitySnapshot = { requests: [], activeCount: 0, blockingCount: 0 }

export default function ApiActivityIndicator() {
  const [snapshot, setSnapshot] = useState<ApiActivitySnapshot>(EMPTY)
  const [resultVisible, setResultVisible] = useState(false)
  const latestResultId = useRef<string | null>(null)

  useEffect(() => {
    const handler = (event: Event) => {
      const next = (event as CustomEvent<ApiActivitySnapshot>).detail || EMPTY
      setSnapshot(next)
      if (next.lastResult && next.lastResult.id !== latestResultId.current) {
        latestResultId.current = next.lastResult.id
        // GET completions are intentionally quiet. Mutations still show explicit completion/failure feedback.
        setResultVisible(next.lastResult.method !== 'GET' || !next.lastResult.ok)
      }
    }
    window.addEventListener(API_ACTIVITY_EVENT, handler)
    return () => window.removeEventListener(API_ACTIVITY_EVENT, handler)
  }, [])

  useEffect(() => {
    if (!resultVisible || snapshot.activeCount > 0) return
    const timer = window.setTimeout(() => setResultVisible(false), snapshot.lastResult?.ok ? 1400 : 3200)
    return () => window.clearTimeout(timer)
  }, [resultVisible, snapshot.activeCount, snapshot.lastResult])

  const primaryRequest = useMemo(() => {
    const blocking = snapshot.requests.find((request) => request.blocking)
    return blocking || snapshot.requests[0]
  }, [snapshot.requests])

  const showActive = snapshot.activeCount > 0 && primaryRequest
  const showResult = !showActive && resultVisible && snapshot.lastResult

  return <>
    {snapshot.blockingCount > 0 && <div className="api-blocking-guard" aria-hidden="true" />}
    <div className={`api-activity-region ${showActive || showResult ? 'visible' : ''}`} aria-live="polite" aria-atomic="true">
      {showActive && <div className="api-activity-card loading" role="status">
        <LoaderCircle className="api-spinner" size={19} />
        <div><b>{primaryRequest.label}…</b><span>Please wait. Your request is being processed.</span></div>
        {snapshot.activeCount > 1 && <em>+{snapshot.activeCount - 1}</em>}
      </div>}
      {showResult && <div className={`api-activity-card ${snapshot.lastResult.ok ? 'success' : 'error'}`} role="status">
        {snapshot.lastResult.ok ? <CheckCircle2 size={19} /> : <TriangleAlert size={19} />}
        <div><b>{snapshot.lastResult.ok ? 'Request completed' : 'Request failed'}</b><span>{snapshot.lastResult.message || (snapshot.lastResult.ok ? 'Your changes were processed successfully.' : 'Please try again.')}</span></div>
      </div>}
    </div>
  </>
}
