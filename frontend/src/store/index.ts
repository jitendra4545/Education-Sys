import { configureStore } from '@reduxjs/toolkit'
import eduflow from './eduflowSlice'

export const store = configureStore({ reducer: { eduflow } })
export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch
