import { Bot, ChevronRight, MessageSquare, Pencil, Plus, Search, Send, Trash2, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ChatMessage, TypingIndicator, AssistantAvatar } from '@/components/chat/ChatParts'
import { ConfirmDialog, PromptDialog } from '@/components/Dialog'
import { useAuth } from '@/lib/auth'
import { fmtDateTime } from '@/lib/format'
import { modelDotClass, useModelStatus } from '@/lib/useModelStatus'
import { useChatbot, type Conversation } from '@/lib/useChatbot'

/** Full-page AI assistant. The assistant is chosen from the signed-in role on the server; there is no role switch. */
export function ChatPage() {
  const { user } = useAuth()
  const bot = useChatbot(user?.id)
  const ms = useModelStatus(!!user)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [listOpen, setListOpen] = useState(false)
  const [delAsk, setDelAsk] = useState<Conversation | null>(null)
  const [renameAsk, setRenameAsk] = useState<Conversation | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const name = bot.welcome?.assistant_name ?? 'AI Assistant'
  const shown = useMemo(() => bot.conversations.filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase())), [bot.conversations, q])

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [bot.messages, bot.loading])

  function submit(e: FormEvent) { e.preventDefault(); const t = text; setText(''); void bot.send(t) }
  const onKey = (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const t = text; setText(''); void bot.send(t) } }

  return (
    <div className="flex h-[calc(100vh-7.5rem)] min-h-[520px] overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-[0_2px_14px_rgba(30,58,138,0.07)] dark:border-slate-800 dark:bg-slate-900">
      {/* conversation list */}
      <aside className={`${listOpen ? 'absolute inset-y-0 left-0 z-20 flex' : 'hidden'} w-80 shrink-0 flex-col border-r border-slate-200 bg-white p-4 md:static md:flex dark:border-slate-800 dark:bg-slate-900`} aria-label="Conversations">
        <div className="flex gap-2">
          <label className="relative flex-1"><Search size={15} className="absolute left-3 top-3 text-slate-400" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search conversations" aria-label="Search conversations" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-primary dark:border-slate-700 dark:bg-slate-800" /></label>
          <button onClick={() => { bot.newChat(); setListOpen(false) }} aria-label="New conversation" title="New conversation" className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-white hover:bg-primary-dark"><Plus size={18} /></button>
        </div>
        <h2 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">Conversations</h2>
        <ul className="flex-1 space-y-1 overflow-y-auto">
          {shown.length === 0 && <li className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500 dark:bg-slate-800">{bot.conversations.length === 0 ? 'No conversations yet. Ask your first question.' : 'No match.'}</li>}
          {shown.map((c) => (
            <li key={c.id} className={`group flex items-center gap-2 rounded-xl p-2.5 ${c.id === bot.activeId ? 'bg-primary/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
              <button onClick={() => { void bot.select(c.id); setListOpen(false) }} className="min-w-0 flex-1 text-left">
                <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{c.title}</p>
                <p className="truncate text-xs text-slate-500">{c.last_message ?? fmtDateTime(c.updated_at)}</p>
              </button>
              <button onClick={() => setRenameAsk(c)} aria-label={`Rename ${c.title}`} className="rounded p-1 text-slate-400 opacity-0 hover:text-slate-700 group-hover:opacity-100 focus:opacity-100"><Pencil size={14} /></button>
              <button onClick={() => setDelAsk(c)} aria-label={`Delete ${c.title}`} className="rounded p-1 text-slate-400 opacity-0 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"><Trash2 size={14} /></button>
            </li>))}
        </ul>
        <p className="mt-3 text-[11px] text-slate-500">Conversations are private to you. Nobody else, including the Coordinator, can read them.</p>
      </aside>

      {/* conversation */}
      <section className="flex min-w-0 flex-1 flex-col bg-slate-100 dark:bg-slate-950" aria-label="Conversation">
        <header className="flex items-center gap-3 bg-navy px-4 py-3 text-white">
          <button onClick={() => setListOpen(!listOpen)} aria-label="Show conversations" className="rounded-lg p-1.5 hover:bg-white/10 md:hidden"><MessageSquare size={18} /></button>
          <span className="relative"><span className="inline-flex h-10 w-10 items-center justify-center rounded-full ring-2 ring-white/80"><Bot size={20} /></span>
            <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-navy ${modelDotClass(ms.state)}`} title={`AI Model: ${ms.label}`} /></span>
          <div className="min-w-0 flex-1"><h1 className="truncate text-base font-semibold">{name}</h1>
            <p className="truncate text-xs text-blue-200" role="status" title={ms.message || undefined}>
              AI Model: <span className="font-medium text-white">{ms.label}</span>
              {ms.state === 'connected' && ms.model && <> · Model: <span className="font-medium text-white">{ms.model}</span></>}
              {ms.state !== 'connected' && ms.state !== 'checking' && <span className="hidden sm:inline"> · {ms.message || 'answers use database summaries and policy excerpts only'}</span>}
            </p></div>
          <button onClick={ms.recheck} aria-label="Check AI model connection again" title="Check again" className="rounded-lg p-1.5 hover:bg-white/10"><RefreshCw size={16} className={ms.state === 'checking' ? 'animate-spin' : ''} /></button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
          {bot.messages.length === 0 && (
            <div className="mx-auto max-w-xl space-y-3 pt-4">
              <div className="flex items-end gap-2"><AssistantAvatar /><div className="rounded-2xl rounded-bl-sm bg-white px-4 py-3 text-sm shadow-sm dark:bg-slate-800"><p className="font-semibold">{bot.welcome?.welcome ?? 'Ask me anything within your role permissions.'}</p></div></div>
              <div className="space-y-2 pl-9">
                <p className="text-xs text-slate-500">Try one of these:</p>
                {(bot.welcome?.suggestions ?? []).map((s) => (
                  <button key={s} disabled={bot.loading} onClick={() => void bot.send(s)} className="flex w-full items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 text-left text-sm text-primary shadow-sm transition hover:shadow-md disabled:opacity-60 dark:bg-slate-800 dark:text-blue-300">
                    <span className="underline-offset-2 hover:underline">{s}</span><ChevronRight size={16} />
                  </button>))}
              </div>
            </div>)}
          {bot.messages.map((m, i) => <ChatMessage key={m.id} m={m} name={name} canRegenerate={i === bot.messages.length - 1 && m.sender === 'assistant' && !!bot.lastQuestion && !bot.loading} onRegenerate={() => bot.lastQuestion && void bot.send(bot.lastQuestion)} />)}
          {bot.loading && <TypingIndicator />}
          {bot.error && (
            <div role="alert" className="mx-auto flex max-w-xl items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
              <span>{bot.error}</span>
              {bot.failedText && <button onClick={() => void bot.send(bot.failedText ?? '')} className="shrink-0 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white">Retry</button>}
            </div>)}
          <div ref={end} />
        </div>

        <form onSubmit={submit} className="flex items-end gap-2 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} rows={1} maxLength={2000} aria-label="Message" placeholder="Send a message…"
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm outline-none focus:border-primary dark:border-slate-700 dark:bg-slate-800" />
          <button type="submit" disabled={bot.loading || !text.trim()} aria-label="Send message" className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-navy text-white transition hover:bg-navy-light disabled:opacity-40"><Send size={18} /></button>
        </form>
      </section>

      <ConfirmDialog open={!!delAsk} title="Delete this conversation?" message="The messages in it will be permanently removed." confirmLabel="Delete" destructive onConfirm={() => { if (delAsk) void bot.remove(delAsk.id); setDelAsk(null) }} onCancel={() => setDelAsk(null)} />
      <PromptDialog open={!!renameAsk} title="Rename conversation" message="Choose a short, descriptive title." initialValue={renameAsk?.title ?? ''} confirmLabel="Save" onConfirm={(v: string) => { if (renameAsk && v.trim()) void bot.rename(renameAsk.id, v.trim()); setRenameAsk(null) }} onCancel={() => setRenameAsk(null)} />
    </div>
  )
}
