import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'

export type ModelState = 'checking' | 'connected' | 'unverified' | 'model_missing' | 'unavailable' | 'error' | 'not_configured'
export interface ModelStatus { state: ModelState; label: string; model: string; message: string; checkedAt: string | null }

interface StatusResponse {
  configured: boolean
  model: string
  connection?: { state: Exclude<ModelState, 'checking'>; message: string; model: string; checked_at: string } | null
}

const LABEL: Record<ModelState, string> = {
  checking: 'Checking connection…',
  connected: 'Connected',
  unverified: 'Reachable (model not verified)',
  model_missing: 'Unavailable',
  unavailable: 'Unavailable',
  error: 'Connection Error',
  not_configured: 'Unavailable',
}

/** Live AI-model status from the backend (the backend pings the configured provider; nothing is assumed here).
 *  Re-checks every 60 s and when the tab becomes visible, so a changed model or a stopped service shows up. */
export function useModelStatus(enabled = true): ModelStatus & { recheck: () => void } {
  const [s, setS] = useState<ModelStatus>({ state: 'checking', label: LABEL.checking, model: '', message: '', checkedAt: null })
  const load = useCallback(async () => {
    try {
      const r = await api<StatusResponse>('/api/chatbot/status?check=true')
      const c = r.connection
      const state: ModelState = c?.state ?? (r.configured ? 'error' : 'not_configured')
      setS({ state, label: LABEL[state] ?? LABEL.error, model: state === 'connected' ? c?.model || r.model : '', message: c?.message ?? '', checkedAt: c?.checked_at ?? null })
    } catch {
      setS({ state: 'error', label: LABEL.error, model: '', message: 'Could not reach the server to check the AI model.', checkedAt: null })
    }
  }, [])
  const recheck = useCallback(() => {
    setS((p) => ({ ...p, state: 'checking', label: LABEL.checking }))
    void load()
  }, [load])
  useEffect(() => {
    if (!enabled) return
    void load()
    const t = setInterval(() => void load(), 60_000)
    const onVis = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [enabled, load])
  return { ...s, recheck }
}

export const modelDotClass = (state: ModelState) =>
  state === 'connected' ? 'bg-emerald-400' : state === 'checking' ? 'animate-pulse bg-slate-300' : state === 'unverified' ? 'bg-sky-300' : state === 'error' ? 'bg-rose-500' : 'bg-amber-400'
