import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { api, ApiRequestError, setToken, type ApiFailure } from '../lib/api'
import { loadDb, loadSession, saveDb, saveSession, seedDb, type EduFlowDB, type Session } from '../lib/eduflow-store'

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
  const localDb = loadDb()
  const localSession = loadSession()
  try {
    if (!localSession) return { db: localDb, session: null, apiConnected: false }
    // A restricted school remains authenticated so the renewal/contact screen can be shown.
    // Operational APIs remain protected by requireActiveSchool on the backend.
    if (localSession.schoolAccessRestricted) {
      return { db: localDb, session: localSession, apiConnected: true }
    }
    const { db } = await api.loadState()
    saveDb(db)
    return { db, session: localSession, apiConnected: true }
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 402) {
      const details = error.details
      const restrictedSession = localSession ? {
        ...localSession,
        schoolAccessRestricted: true,
        schoolAccessCode: details.code,
        schoolAccessMessage: details.message,
        schoolSupportPhone: details.supportPhone,
      } : null
      if (restrictedSession) saveSession(restrictedSession)
      return { db: localDb, session: restrictedSession, apiConnected: true }
    }
    return rejectWithValue({ db: localDb, session: localSession, message: error instanceof Error ? error.message : 'Offline mode' })
  }
})

export const loginUser = createAsyncThunk('eduflow/login', async ({ email, password }: { email: string; password: string }, { rejectWithValue }) => {
  try {
    const result = await api.login(email, password)
    setToken(result.token)
    saveSession(result.session)
    saveDb(result.db)
    return result
  } catch (error) {
    if (error instanceof ApiRequestError) return rejectWithValue(error.details)
    return rejectWithValue({ message: error instanceof Error ? error.message : 'Unable to sign in' } satisfies ApiFailure)
  }
})

export const persistDb = createAsyncThunk('eduflow/persist', async (db: EduFlowDB, { rejectWithValue }) => {
  saveDb(db)
  try {
    const result = await api.saveState(db)
    saveDb(result.db)
    return { db: result.db, apiConnected: true }
  } catch (error) {
    if (error instanceof ApiRequestError) return rejectWithValue(error.details)
    return rejectWithValue(error instanceof Error ? error.message : 'Saved locally; backend unavailable')
  }
})

const slice = createSlice({
  name: 'eduflow',
  initialState,
  reducers: {
    replaceDb(state, action: PayloadAction<EduFlowDB>) {
      state.db = action.payload
      saveDb(action.payload)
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
      .addCase(bootstrapApp.fulfilled, (state, action) => { state.db = action.payload.db; state.session = action.payload.session; state.apiConnected = action.payload.apiConnected; state.booted = true })
      .addCase(bootstrapApp.rejected, (state, action) => { const payload = action.payload as { db?: EduFlowDB; session?: Session | null; message?: string } | undefined; state.db = payload?.db || loadDb(); state.session = payload?.session ?? loadSession(); state.apiConnected = false; state.booted = true; state.error = payload?.message || null })
      .addCase(loginUser.pending, (state) => { state.busy = true; state.error = null })
      .addCase(loginUser.fulfilled, (state, action) => { state.busy = false; state.session = action.payload.session; state.db = action.payload.db; state.apiConnected = true })
      .addCase(loginUser.rejected, (state, action) => { state.busy = false; const payload = action.payload as ApiFailure | undefined; state.error = payload?.message || 'Login failed' })
      .addCase(persistDb.fulfilled, (state, action) => { state.db = action.payload.db; state.apiConnected = true })
      .addCase(persistDb.rejected, (state, action) => {
        state.apiConnected = false
        const payload = action.payload as ApiFailure | string | undefined
        const failure = typeof payload === 'string' ? undefined : payload
        state.error = typeof payload === 'string' ? payload : (failure?.message || 'Saved locally')
        if (failure?.code && state.session && ['ONBOARDING_PAYMENT_REQUIRED', 'SUBSCRIPTION_REQUIRED', 'SUBSCRIPTION_EXPIRED', 'ACCESS_NOT_STARTED', 'SCHOOL_SUSPENDED'].includes(failure.code)) {
          state.session = { ...state.session, schoolAccessRestricted: true, schoolAccessCode: failure.code, schoolAccessMessage: failure.message, schoolSupportPhone: failure.supportPhone }
          saveSession(state.session)
        }
      })
  },
})

export const { replaceDb, setSession, clearError } = slice.actions
export default slice.reducer
