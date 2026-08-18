import { useSyncExternalStore } from 'react'

export type ApiResult = {
  ok: boolean
  message?: string
}

export type ApiActivitySnapshot = {
  pendingCount: number
  pendingWriteCount: number
  currentLabel?: string
  lastResult?: ApiResult
}

let snapshot: ApiActivitySnapshot = {
  pendingCount: 0,
  pendingWriteCount: 0,
  currentLabel: undefined,
  lastResult: undefined,
}

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function updateSnapshot(
  updater:
    | ApiActivitySnapshot
    | ((current: ApiActivitySnapshot) => ApiActivitySnapshot)
) {
  snapshot =
    typeof updater === 'function'
      ? updater(snapshot)
      : updater

  emit()
}

export function subscribeApiActivity(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function getApiActivitySnapshot() {
  return snapshot
}

export function useApiActivity() {
  return useSyncExternalStore(
    subscribeApiActivity,
    getApiActivitySnapshot,
    getApiActivitySnapshot
  )
}

export function startApiActivity(options?: {
  label?: string
  isWrite?: boolean
}) {
  updateSnapshot((current) => ({
    ...current,

    pendingCount:
      current.pendingCount + 1,

    pendingWriteCount:
      current.pendingWriteCount +
      (options?.isWrite ? 1 : 0),

    currentLabel:
      options?.label ||
      current.currentLabel ||
      'Loading…',

    lastResult: undefined,
  }))
}

export function finishApiActivity(options?: {
  isWrite?: boolean
  ok?: boolean
  message?: string
}) {
  updateSnapshot((current) => {
    const pendingCount = Math.max(
      0,
      current.pendingCount - 1
    )

    const pendingWriteCount = Math.max(
      0,
      current.pendingWriteCount -
        (options?.isWrite ? 1 : 0)
    )

    return {
      ...current,

      pendingCount,

      pendingWriteCount,

      currentLabel:
        pendingCount === 0
          ? undefined
          : current.currentLabel,

      lastResult:
        options?.ok === undefined
          ? current.lastResult
          : {
              ok: options.ok,
              message: options.message,
            },
    }
  })
}

export function reportApiSuccess(
  message = 'Your changes were processed successfully.'
) {
  updateSnapshot((current) => ({
    ...current,

    lastResult: {
      ok: true,
      message,
    },
  }))
}

export function reportApiError(
  message = 'Please try again.'
) {
  updateSnapshot((current) => ({
    ...current,

    lastResult: {
      ok: false,
      message,
    },
  }))
}

export function clearApiResult() {
  updateSnapshot((current) => ({
    ...current,
    lastResult: undefined,
  }))
}