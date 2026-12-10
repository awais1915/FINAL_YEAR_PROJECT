import { Bot, ChevronRight, ExternalLink, Maximize2, Minus, Plus, Send, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ChatMessage, TypingIndicator } from '@/components/chat/ChatParts'
import { useAuth } from '@/lib/auth'
import { useChatbot } from '@/lib/useChatbot'
import { modelDotClass, useModelStatus } from '@/lib/useModelStatus'

interface Pos { right: number; bottom: number }

/** Floating assistant: same backend, same conversations and same renderer as the full Chat page (one hook, no duplicated logic).
 *  The launcher can be dragged; the window can be minimised; on small screens it fills the viewport. */
export function ChatWidget() {
  const { user } = useAuth()
  const bot = useChatbot(user?.id)
  const posKey = `ips_chat_pos_${user?.id ?? 0}`
  const [open, setOpen] = useState(false)
  const ms = useModelStatus(open)   // checked only while the widget is open
  const [pos, setPos] = useState<Pos>(() => { try { const p = JSON.parse(localStorage.getItem(posKey) ?? 'null') as Pos | null; if (p && Number.isFinite(p.right) && Number.isFinite(p.bottom)) return p } catch { /* default */ } return { right: 20, bottom: 20 } })
  const [text, setText] = useState('')
  const drag = useRef<{ x: number; y: number; r: number; b: number; moved: boolean } | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const name = bot.welcome?.assistant_name ?? 'AI Assistant'

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [bot.messages, bot.loading, open])
  useEffect(() => { localStorage.setItem(posKey, JSON.stringify(pos)) }, [pos, posKey])

  const clamp = (r: number, b: number): Pos => ({ right: Math.max(8, Math.min(window.innerWidth - 64, r)), bottom: Math.max(8, Math.min(window.innerHeight - 64, b)) })
  const onDown = (e: { clientX: number; clientY: number; pointerId: number; currentTarget: { setPointerCapture: (id: number) => void } }) => {
    drag.current = { x: e.clientX, y: e.clientY, r: pos.right, b: pos.bottom, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: { clientX: number; clientY: number }) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
    if (d.moved) setPos(clamp(d.r - dx, d.b - dy))
  }
  const onUp = () => { const d = drag.current; drag.current = null; if (d && !d.moved) setOpen(true) }   // a click (no drag) opens the window

  function submit(e: FormEvent) { e.preventDefault(); const t = text; setText(''); void bot.send(t) }

  if (!user) return null
  if (!open) {
    return (
      <button aria-label={`Open ${name}`} title="Drag to move, click to open" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        style={{ right: pos.right, bottom: pos.bottom, touchAction: 'none' }}
        className="fixed z-40 inline-flex h-14 w-14 cursor-grab items-center justify-center rounded-full bg-navy text-white shadow-lg ring-2 ring-white/70 transition hover:scale-105 active:cursor-grabbing">
        <Bot size={26} />
      </button>
    )
  }
  return (
    <div role="dialog" aria-label={name} style={{ right: pos.right, bottom: pos.bottom }}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-100 shadow-2xl sm:inset-auto sm:h-[600px] sm:max-h-[calc(100vh-2rem)] sm:w-[380px] sm:rounded-2xl dark:bg-slate-950">
      <header className="flex items-center gap-2.5 bg-navy px-3.5 py-3 text-white">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full ring-2 ring-white/80"><Bot size={18} /></span>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{name}</p>
          <p className="flex items-center gap-1.5 truncate text-[11px] text-blue-200" role="status" title={ms.message || undefined}>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${modelDotClass(ms.state)}`} />
            <span className="truncate">AI Model: {ms.label}{ms.state === 'connected' && ms.model ? ` · ${ms.model}` : ''}</span>
          </p></div>
        <button onClick={bot.newChat} aria-label="New conversation" title="New conversation" className="rounded-lg p-1.5 hover:bg-white/10"><Plus size={16} /></button>
        <Link to={`/${user.role}/assistant`} onClick={() => setOpen(false)} aria-label="Open full chat page" title="Open full chat page" className="rounded-lg p-1.5 hover:bg-white/10"><Maximize2 size={16} /></Link>
        <button onClick={() => setOpen(false)} aria-label="Minimise assistant" title="Minimise" className="rounded-lg p-1.5 hover:bg-white/10"><Minus size={16} /></button>
        <button onClick={() => setOpen(false)} aria-label="Close assistant" title="Close" className="rounded-lg p-1.5 hover:bg-white/10 sm:hidden"><X size={16} /></button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-live="polite">
        {bot.messages.length === 0 && (
          <div className="space-y-2">
            <div className="rounded-2xl rounded-bl-sm bg-white px-3.5 py-2.5 text-[13px] shadow-sm dark:bg-slate-800">{bot.welcome?.welcome ?? 'Ask me anything within your role permissions.'}</div>
            {(bot.welcome?.suggestions ?? []).slice(0, 4).map((s) => (
              <button key={s} disabled={bot.loading} onClick={() => void bot.send(s)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-left text-xs text-primary shadow-sm hover:shadow disabled:opacity-60 dark:bg-slate-800 dark:text-blue-300"><span>{s}</span><ChevronRight size={14} /></button>))}
          </div>)}
        {bot.messages.map((m, i) => <ChatMessage key={m.id} m={m} name={name} canRegenerate={i === bot.messages.length - 1 && m.sender === 'assistant' && !!bot.lastQuestion && !bot.loading} onRegenerate={() => bot.lastQuestion && void bot.send(bot.lastQuestion)} />)}
        {bot.loading && <TypingIndicator />}
        {bot.error && (
          <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
            {bot.error} {bot.failedText && <button onClick={() => void bot.send(bot.failedText ?? '')} className="ml-1 font-semibold underline">Retry</button>}
          </div>)}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Message" placeholder="Send a message…" className="h-10 flex-1 rounded-xl bg-slate-50 px-3 text-sm outline-none dark:bg-slate-800" />
        <button type="submit" disabled={bot.loading || !text.trim()} aria-label="Send message" className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-navy text-white disabled:opacity-40"><Send size={16} /></button>
      </form>
      <Link to={`/${user.role}/assistant`} onClick={() => setOpen(false)} className="flex items-center justify-center gap-1 bg-white pb-2 text-[11px] text-slate-500 hover:text-primary dark:bg-slate-900"><ExternalLink size={11} /> Open the full chat page for history</Link>
    </div>
  )
}
