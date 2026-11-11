import { useCallback, useState } from 'react'
import { ApiError } from '@/lib/api'

export interface FlashState {
  msg: { ok: boolean; text: string } | null
  ok: (text: string) => void
  fail: (e: unknown) => void
  clear: () => void
}

/** Success/error banner state. `fail` turns an ApiError into its readable message. */
export function useFlash(): FlashState {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const ok = useCallback((text: string) => setMsg({ ok: true, text }), [])
  const fail = useCallback((e: unknown) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : e instanceof TypeError ? 'Could not reach the server. Check your connection.' : e instanceof Error ? e.message : 'Something went wrong. Please try again.' }), [])
  const clear = useCallback(() => setMsg(null), [])
  return { msg, ok, fail, clear }
}
