import {
  CheckCircle2,
  LoaderCircle,
  TriangleAlert,
  UploadCloud,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useApiActivity } from '../lib/api-activity'

export default function ApiActivityIndicator() {
  const snapshot = useApiActivity()
  const [showResult, setShowResult] = useState(false)

  const result = snapshot.lastResult

  useEffect(() => {
    if (!result) {
      setShowResult(false)
      return
    }

    setShowResult(true)

    const timer = window.setTimeout(() => {
      setShowResult(false)
    }, 3500)

    return () => {
      window.clearTimeout(timer)
    }
  }, [result])

  const isBusy = snapshot.pendingCount > 0
  const isWriteBusy = snapshot.pendingWriteCount > 0

  const isUpload =
    snapshot.currentLabel
      ?.toLowerCase()
      .includes('upload') ?? false

  return (
    <div
      className="api-activity-layer"
      aria-live="polite"
      aria-atomic="true"
    >
      {isBusy && (
        <div
          className={`api-activity-card loading ${
            isWriteBusy ? 'write-loading' : 'read-loading'
          }`}
          role="status"
        >
          <div className="api-activity-icon">
            {isUpload ? (
              <UploadCloud size={19} />
            ) : (
              <LoaderCircle
                size={19}
                className="api-spinner"
              />
            )}
          </div>

          <div className="api-activity-content">
            <b>
              {snapshot.currentLabel ||
                (isWriteBusy
                  ? 'Processing request…'
                  : 'Loading…')}
            </b>

            <span>
              {isWriteBusy
                ? 'Please wait while EduPro processes your request.'
                : 'Fetching the latest information.'}
            </span>
          </div>
        </div>
      )}

      {showResult && result && (
        <div
          className={`api-activity-card ${
            result.ok ? 'success' : 'error'
          }`}
          role="status"
        >
          <div className="api-activity-icon">
            {result.ok ? (
              <CheckCircle2 size={19} />
            ) : (
              <TriangleAlert size={19} />
            )}
          </div>

          <div className="api-activity-content">
            <b>
              {result.ok
                ? 'Request completed'
                : 'Request failed'}
            </b>

            <span>
              {result.message ||
                (result.ok
                  ? 'Your changes were processed successfully.'
                  : 'Please try again.')}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}