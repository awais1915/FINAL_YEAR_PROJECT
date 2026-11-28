import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '@/lib/api'

export interface ProviderStatus { name: string; model: string; status: string; message?: string | null; is_local?: boolean }
export interface ChatMsg {
  id: number
  sender: 'user' | 'assistant'
  content: string
  created_at: string
  meta?: { intent?: string; denied?: boolean; provider?: ProviderStatus; citations?: string[] } | null
}
export interface Conversation { id: number; title: string; updated_at: string; last_message: string | null }
export interface Welcome { role: string; assistant_name: string; welcome: string; suggestions: string[] }
export interface ChatStatus { provider: string; model: string; configured: boolean; is_local: boolean; note: string; assistant_name: string; role: string }

const key = (uid: number) => `ips_chat_active_${uid}`

/** Single chatbot client logic shared by the full Chat page and the floating widget (no duplicated business logic).
 *  Identity is never sent: the server derives user and role from the sign-in token. */
export function useChatbot(userId: number | undefined) {
  const [welcome, setWelcome] = useState<Welcome | null>(null)
  const [status, setStatus] = useState<ChatStatus | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveIdState] = useState<number | null>(null)
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failedText, setFailedText] = useState<string | null>(null)
  const temp = useRef(-1)

  const setActive = useCallback((id: number | null) => {
    setActiveIdState(id)
    if (userId !== undefined) { if (id === null) sessionStorage.removeItem(key(userId)); else sessionStorage.setItem(key(userId), String(id)) }
  }, [userId])

  const loadConversations = useCallback(async () => {
    try { setConversations((await api<{ items: Conversation[] }>('/api/chatbot/conversations')).items) } catch { /* shown when the user acts */ }
  }, [])

  const loadMessages = useCallback(async (id: number) => {
    try { setMessages((await api<{ items: ChatMsg[] }>(`/api/chatbot/conversations/${id}/messages`)).items) }
    catch (e) { if (e instanceof ApiError && e.status === 404) { setActive(null); setMessages([]) } else setError('Could not load this conversation.') }
  }, [setActive])

  useEffect(() => {
    if (userId === undefined) return
    let live = true
    void Promise.all([api<Welcome>('/api/chatbot/welcome'), api<ChatStatus>('/api/chatbot/status')]).then(([w, s]) => { if (live) { setWelcome(w); setStatus(s) } }).catch(() => undefined)
    void loadConversations()
    const saved = Number(sessionStorage.getItem(key(userId)))
    if (saved > 0) { setActiveIdState(saved); void loadMessages(saved) }
    return () => { live = false }
  }, [userId, loadConversations, loadMessages])

  const select = useCallback(async (id: number) => { setError(null); setActive(id); setMessages([]); await loadMessages(id) }, [loadMessages, setActive])
  const newChat = useCallback(() => { setError(null); setFailedText(null); setActive(null); setMessages([]) }, [setActive])

  const send = useCallback(async (text: string) => {
    const q = text.trim()
    if (!q || loading) return
    setError(null); setFailedText(null); setLoading(true)
    setMessages((m) => [...m, { id: temp.current--, sender: 'user', content: q, created_at: new Date().toISOString() }])
    try {
      const r = await api<{ conversation_id: number }>('/api/chatbot/ask', { method: 'POST', body: JSON.stringify({ message: q, conversation_id: activeId }) })
      setActive(r.conversation_id)
      await loadMessages(r.conversation_id)
      void loadConversations()
    } catch (e) {
      setFailedText(q)
      setError(e instanceof ApiError ? (e.status === 429 ? 'Too many requests. Please wait a moment and retry.' : e.message) : 'Could not reach the assistant. Check your connection and retry.')
    } finally { setLoading(false) }
  }, [activeId, loading, loadConversations, loadMessages, setActive])

  const lastQuestion = [...messages].reverse().find((m) => m.sender === 'user')?.content ?? null
  const rename = useCallback(async (id: number, title: string) => { try { await api(`/api/chatbot/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }); await loadConversations() } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not rename.') } }, [loadConversations])
  const remove = useCallback(async (id: number) => {
    try { await api(`/api/chatbot/conversations/${id}`, { method: 'DELETE' }); if (id === activeId) newChat(); await loadConversations() } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not delete.') }
  }, [activeId, loadConversations, newChat])

  return { welcome, status, conversations, activeId, messages, loading, error, failedText, lastQuestion, clearError: () => setError(null), select, newChat, send, rename, remove, refresh: loadConversations }
}
