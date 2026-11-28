import { AlertTriangle, Bot, Check, Copy, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer'
import type { ChatMsg } from '@/lib/useChatbot'

export function TypingIndicator() {
  return (
    <div className="flex items-end gap-2" role="status" aria-label="Assistant is typing">
      <AssistantAvatar />
      <div className="flex gap-1 rounded-2xl rounded-bl-sm bg-white px-4 py-3 shadow-sm dark:bg-slate-800" aria-hidden>
        {[0, 120, 240].map((d) => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: `${d}ms` }} />)}
      </div>
    </div>
  )
}

export function AssistantAvatar({ size = 28 }: { size?: number }) {
  return <span style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-full bg-navy text-white" aria-hidden><Bot size={size * 0.55} /></span>
}

/** One chat bubble. Assistant answers render through the safe MarkdownRenderer; provider problems are shown honestly. */
export function ChatMessage({ m, name, canRegenerate, onRegenerate }: { m: ChatMsg; name: string; canRegenerate: boolean; onRegenerate: () => void }) {
  const [copied, setCopied] = useState(false)
  const mine = m.sender === 'user'
  const p = m.meta?.provider
  async function copy() { try { await navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* ignore */ } }
  return (
    <div className={`flex items-end gap-2 ${mine ? 'justify-end' : ''}`}>
      {!mine && <AssistantAvatar />}
      <div className={`flex max-w-[88%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
        <div className={`rounded-2xl px-3.5 py-2.5 shadow-sm ${mine ? 'rounded-br-sm bg-navy text-white' : 'rounded-bl-sm bg-white text-slate-800 dark:bg-slate-800 dark:text-slate-100'}`}>
          {mine ? <p className="whitespace-pre-line text-[13px]">{m.content}</p> : <MarkdownRenderer text={m.content} />}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[10px] text-slate-500 dark:text-slate-400">
          <span>{mine ? 'You' : name} · <time dateTime={m.created_at}>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></span>
          {!mine && p && p.status === 'used' && <span title={`${p.name} · ${p.model}`}>AI: {p.is_local ? 'local model' : p.name}</span>}
          {!mine && p && p.status !== 'used' && p.status !== 'not_used' && <span className="inline-flex items-center gap-1 text-amber-600"><AlertTriangle size={10} /> AI model not used</span>}
          {!mine && m.id > 0 && <button type="button" onClick={copy} aria-label="Copy reply" className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-white">{copied ? <Check size={11} /> : <Copy size={11} />}{copied ? 'Copied' : 'Copy'}</button>}
          {!mine && canRegenerate && <button type="button" onClick={onRegenerate} aria-label="Regenerate reply" className="inline-flex items-center gap-1 text-purple-600 hover:text-purple-800 dark:text-purple-400"><RefreshCw size={11} /> Regenerate</button>}
        </div>
      </div>
    </div>
  )
}
