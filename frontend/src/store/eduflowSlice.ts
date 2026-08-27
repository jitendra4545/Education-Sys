import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { api, ApiRequestError, setToken, type ApiFailure } from '../lib/api'
import { loadSession, saveSession, seedDb, type EduFlowDB, type Session } from '../lib/eduflow-store'

export type EduFlowState = {
  db: EduFlowDB
  session: Session | null
  booted: boolean
  apiConnected: boolean
  busy: boolean
  error: string | null
}

const initialState: EduFlowState = {
  db: seedDb(),
  session: null,
  booted: false,
  apiConnected: false,
  busy: false,
  error: null,
}

export const bootstrapApp = createAsyncThunk('eduflow/bootstrap', async (_, { rejectWithValue }) => {
  const localSession = loadSession()
  if (!localSession) return { db: seedDb(), session: null, apiConnected: false }

  // Restricted users stay authenticated only so the renewal/contact screen can be shown.
  // No operational data is cached locally or offered offline.
  if (localSession.schoolAccessRestricted) {
    return { db: seedDb(), session: localSession, apiConnected: true }
  }

  try {
    const { db } = await api.loadState()
    return { db, session: localSession, apiConnected: true }
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      setToken(null)
      saveSession(null)
      return { db: seedDb(), session: null, apiConnected: true }
    }
    if (error instanceof ApiRequestError && error.status === 402) {
      const details = error.details
      const restrictedSession: Session = {
        ...localSession,
        schoolAccessRestricted: true,
        schoolAccessCode: details.code,
        schoolAccessMessage: details.message,
        schoolSupportPhone: details.supportPhone,
      }
      saveSession(restrictedSession)
      return { db: seedDb(), session: restrictedSession, apiConnected: true }
    }
    return rejectWithValue({
      session: localSession,
      message: error instanceof Error ? error.message : 'Unable to reach the EduFlow server',
    })
  }
})

export const loginUser = createAsyncThunk('eduflow/login', async ({ email, password }: { email: string; password: string }, { rejectWithValue }) => {
  try {
    const result = await api.login(email, password)
    setToken(result.token)
    saveSession(result.session)
    return result
  } catch (error) {
    if (error instanceof ApiRequestError) return rejectWithValue(error.details)
    return rejectWithValue({ message: error instanceof Error ? error.message : 'Unable to sign in' } satisfies ApiFailure)
  }
})

export const persistDb = createAsyncThunk('eduflow/persist', async (db: EduFlowDB, { rejectWithValue }) => {
  try {
    const result = await api.saveState(db)
    return { db: result.db, apiConnected: true }
  } catch (error) {
    if (error instanceof ApiRequestError) return rejectWithValue(error.details)
    return rejectWithValue({ message: error instanceof Error ? error.message : 'Unable to save changes' } satisfies ApiFailure)
  }
})

const slice = createSlice({
  name: 'eduflow',
  initialState,
  reducers: {
    replaceDb(state, action: PayloadAction<EduFlowDB>) {
      state.db = action.payload
    },
    setSession(state, action: PayloadAction<Session | null>) {
      state.session = action.payload
      saveSession(action.payload)
      if (!action.payload) setToken(null)
    },
    clearError(state) { state.error = null },
  },
  extraReducers: (builder) => {
    builder
      .addCase(bootstrapApp.pending, (state) => { state.error = null })
      .addCase(bootstrapApp.fulfilled, (state, action) => {
        state.db = action.payload.db
        state.session = action.payload.session
        state.apiConnected = action.payload.apiConnected
        state.booted = true
        state.error = null
      })
      .addCase(bootstrapApp.rejected, (state, action) => {
        const payload = action.payload as { session?: Session | null; message?: string } | undefined
        state.db = seedDb()
        state.session = payload?.session ?? loadSession()
        state.apiConnected = false
        state.booted = true
        state.error = payload?.message || 'Unable to reach the EduFlow server'
      })
      .addCase(loginUser.pending, (state) => { state.busy = true; state.error = null })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.busy = false
        state.session = action.payload.session
        state.db = action.payload.db
        state.apiConnected = true
        state.error = null
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.busy = false
        const payload = action.payload as ApiFailure | undefined
        state.error = payload?.message || 'Login failed'
      })
      .addCase(persistDb.pending, (state) => { state.error = null })
      .addCase(persistDb.fulfilled, (state, action) => {
        state.db = action.payload.db
        state.apiConnected = true
        state.error = null
      })
      .addCase(persistDb.rejected, (state, action) => {
        state.apiConnected = false
        const payload = action.payload as ApiFailure | string | undefined
        const failure = typeof payload === 'string' ? undefined : payload
        state.error = typeof payload === 'string' ? payload : (failure?.message || 'Unable to save changes')
        if (failure?.code && state.session && ['ONBOARDING_PAYMENT_REQUIRED', 'SUBSCRIPTION_REQUIRED', 'SUBSCRIPTION_EXPIRED', 'ACCESS_NOT_STARTED', 'SCHOOL_SUSPENDED'].includes(failure.code)) {
          state.session = {
            ...state.session,
            schoolAccessRestricted: true,
            schoolAccessCode: failure.code,
            schoolAccessMessage: failure.message,
            schoolSupportPhone: failure.supportPhone,
          }
          saveSession(state.session)
        }
      })
  },
})

export const { replaceDb, setSession, clearError } = slice.actions
export default slice.reducer
