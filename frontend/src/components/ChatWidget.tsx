import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Bot, GripHorizontal, Maximize2, Minimize2, Minus, Send, Sparkles, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'
import { api, ApiError } from '@/lib/api'

interface Welcome {
  role: string
  assistant_name: string
  welcome: string
  suggestions: string[]
}

interface ChatItem {
  id: number
  sender: 'user' | 'assistant'
  content: string
  created_at: string
  denied?: boolean
}

interface AskReply {
  reply: string
  role: string
  intent: string
  denied: boolean
  sources: string[]
  message_id: number | null
}

export function ChatWidget() {
  const [view, setView] = useState<'closed' | 'minimized' | 'open'>('closed')
  const [expanded, setExpanded] = useState(false)
  const [welcome, setWelcome] = useState<Welcome | null>(null)
  const [messages, setMessages] = useState<ChatItem[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Draggable position offset from bottom-right (in px)
  const [offset, setOffset] = useState<{ right: number; bottom: number }>({ right: 20, bottom: 20 })
  const dragRef = useRef<{ startX: number; startY: number; origRight: number; origBottom: number; moved: boolean } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const seqRef = useRef<number>(1)

  useEffect(() => {
    let active = true
    Promise.all([
      api<Welcome>('/api/chatbot/welcome'),
      api<{ items: ChatItem[] }>('/api/chatbot/history'),
    ])
      .then(([w, h]) => {
        if (!active) return
        setWelcome(w)
        setMessages(h.items || [])
      })
      .catch(() => {
        /* ignore until opened */
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (view === 'open') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, view, loading])

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRight: offset.right,
      origBottom: offset.bottom,
      moved: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const d = dragRef.current
    if (!d) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true
    if (!d.moved) return
    const maxRight = Math.max(16, window.innerWidth - 80)
    const maxBottom = Math.max(16, window.innerHeight - 80)
    setOffset({
      right: Math.min(maxRight, Math.max(12, d.origRight - dx)),
      bottom: Math.min(maxBottom, Math.max(12, d.origBottom - dy)),
    })
  }

  function onPointerUp(e: ReactPointerEvent<HTMLElement>, onClickAction?: () => void) {
    const d = dragRef.current
    dragRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    if (d && !d.moved && onClickAction) {
      onClickAction()
    }
  }

  async function sendQuestion(text: string) {
    const q = text.trim()
    if (!q || loading) return
    setError(null)
    setInput('')
    seqRef.current += 1
    const tempId = -seqRef.current
    setMessages((prev) => [...prev, { id: tempId, sender: 'user', content: q, created_at: new Date().toISOString() }])
    setLoading(true)
    try {
      const res = await api<AskReply>('/api/chatbot/ask', {
        method: 'POST',
        body: JSON.stringify({ message: q }),
      })
      setMessages((prev) => [
        ...prev,
        {
          id: res.message_id ?? tempId + 1,
          sender: 'assistant',
          content: res.reply,
          created_at: new Date().toISOString(),
          denied: res.denied,
        },
      ])
    } catch (er) {
      setError(er instanceof ApiError ? er.message : 'Could not reach AI Assistant. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void sendQuestion(input)
  }

  async function clearChat() {
    try {
      await api('/api/chatbot/history', { method: 'DELETE' })
      setMessages([])
      setError(null)
    } catch (er) {
      setError(er instanceof ApiError ? er.message : 'Failed to clear history.')
    }
  }

  if (view === 'closed') {
    return (
      <div
        style={{ right: `${offset.right}px`, bottom: `${offset.bottom}px` }}
        className="fixed z-50 select-none"
      >
        <button
          type="button"
          title="AI Assistant (drag to move, click to open)"
          aria-label="Open AI Assistant"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => onPointerUp(e, () => setView('open'))}
          className="group flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-medium text-white shadow-lg transition hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-primary/50"
        >
          <Bot size={20} />
          <span className="hidden sm:inline">AI Assistant</span>
        </button>
      </div>
    )
  }

  if (view === 'minimized') {
    return (
      <div
        style={{ right: `${offset.right}px`, bottom: `${offset.bottom}px` }}
        className="fixed z-50 flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
      >
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => onPointerUp(e, () => setView('open'))}
          className="flex cursor-pointer items-center gap-2 font-medium text-slate-800 dark:text-slate-100"
        >
          <Sparkles size={16} className="text-primary dark:text-blue-400" />
          <span>{welcome?.assistant_name ?? 'AI Assistant'}</span>
        </div>
        <button
          type="button"
          aria-label="Restore AI Assistant"
          onClick={() => setView('open')}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Maximize2 size={14} />
        </button>
        <button
          type="button"
          aria-label="Close AI Assistant"
          onClick={() => setView('closed')}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X size={14} />
        </button>
      </div>
    )
  }

  return (
    <div
      style={{ right: `${offset.right}px`, bottom: `${offset.bottom}px` }}
      role="dialog"
      aria-label={welcome?.assistant_name ?? 'AI Assistant'}
      className={`fixed z-50 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 ${
        expanded ? 'h-[78vh] w-[92vw] sm:w-[540px]' : 'h-[500px] max-h-[82vh] w-[92vw] sm:w-[390px]'
      }`}
    >
      {/* Header (draggable) */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerUp(e)}
        className="flex cursor-move select-none items-center justify-between gap-2 bg-navy px-3.5 py-2.5 text-white dark:bg-slate-950"
      >
        <div className="flex min-w-0 items-center gap-2">
          <GripHorizontal size={16} className="shrink-0 opacity-70" />
          <Bot size={18} className="shrink-0 text-blue-300" />
          <div className="truncate text-sm font-semibold">{welcome?.assistant_name ?? 'AI Assistant'}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
          {messages.length > 0 && (
            <button
              type="button"
              title="Clear conversation"
              aria-label="Clear conversation"
              onClick={() => void clearChat()}
              className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <Trash2 size={15} />
            </button>
          )}
          <button
            type="button"
            title={expanded ? 'Compact size' : 'Expand window'}
            aria-label={expanded ? 'Compact size' : 'Expand window'}
            onClick={() => setExpanded((x) => !x)}
            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button
            type="button"
            title="Minimize"
            aria-label="Minimize AI Assistant"
            onClick={() => setView('minimized')}
            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            title="Close"
            aria-label="Close AI Assistant"
            onClick={() => setView('closed')}
            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-sm">
        <div className="rounded-lg bg-slate-100 p-3 text-xs leading-relaxed text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          <p className="font-medium text-slate-900 dark:text-white">
            {welcome?.welcome ?? 'Ask me anything within your role permissions.'}
          </p>
          {welcome?.suggestions && welcome.suggestions.length > 0 && messages.length === 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {welcome.suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendQuestion(s)}
                  className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-left text-xs text-slate-700 transition hover:border-primary hover:text-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] whitespace-pre-line rounded-lg px-3 py-2 text-xs leading-relaxed ${
                m.sender === 'user'
                  ? 'bg-primary text-white'
                  : m.denied
                    ? 'border border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                    : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex justify-start">
            <div className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Retrieving authorized records…
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input form */}
      <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
        <Input
          aria-label="Ask AI Assistant"
          placeholder="Ask a question…"
          value={input}
          maxLength={2000}
          disabled={loading}
          onChange={(e) => setInput(e.target.value)}
          className="h-9 flex-1 text-xs"
        />
        <Button type="submit" size="sm" disabled={loading || !input.trim()} aria-label="Send message" className="h-9 px-3">
          <Send size={14} />
        </Button>
      </form>
    </div>
  )
}
