import { Copy, Hand, Lock, MicOff, Send, UserX, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Participant } from 'livekit-client'
import { api, ApiError } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { MEETING_KIND, type ChatItem, type MeetingItem, type ParticipantRow } from '@/lib/meetings'
import { QualityIcon } from '@/meeting/Tiles'

export function PanelShell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="flex h-full w-full flex-col rounded-2xl border border-white/10 bg-[#111827] text-slate-100 shadow-2xl md:w-80 lg:w-96" aria-label={title}>
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button onClick={onClose} aria-label={`Close ${title}`} className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"><X size={16} /></button>
      </div>
      {children}
    </aside>
  )
}

/** Meeting chat. Messages are stored by the server (meeting-scoped permissions) and fetched every 2 s. */
export function ChatPanel({ meetingId, myIdentity, canSend, onClose, onUnread, visible }: {
  meetingId: number; myIdentity: string; canSend: boolean; onClose: () => void; onUnread: (n: number) => void; visible: boolean
}) {
  const [items, setItems] = useState<ChatItem[]>([])
  const [text, setText] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const last = useRef(0)
  const bottom = useRef<HTMLDivElement>(null)
  const seen = useRef(0)

  const poll = useCallback(async () => {
    try {
      const r = await api<{ items: ChatItem[] }>(`/api/meetings/${meetingId}/messages?after_id=${last.current}`)
      if (r.items.length) {
        last.current = r.items[r.items.length - 1].id
        setItems((prev) => [...prev, ...r.items])
      }
    } catch { /* transient: the next poll retries */ }
  }, [meetingId])

  useEffect(() => {
    void poll()
    const t = setInterval(() => void poll(), 2000)
    return () => clearInterval(t)
  }, [poll])

  useEffect(() => {
    if (visible) { seen.current = items.length; onUnread(0); bottom.current?.scrollIntoView({ block: 'end' }) }
    else onUnread(items.slice(seen.current).filter((m) => m.kind === 'chat' && m.sender?.identity !== myIdentity).length)
  }, [items, visible, myIdentity, onUnread])

  async function send() {
    const body = text.trim()
    if (!body) return
    setText('')
    try { await api(`/api/meetings/${meetingId}/messages`, { method: 'POST', body: JSON.stringify({ body }) }); await poll() }
    catch (e) { setText(body); setErr(e instanceof ApiError ? e.message : 'Message not sent') }
  }

  return (
    <PanelShell title="Meeting chat" onClose={onClose}>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm" aria-live="polite">
        {items.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No messages yet.</p>}
        {items.map((m) => m.kind === 'system'
          ? <p key={m.id} className="text-center text-[11px] text-slate-400">{m.body}</p>
          : (
            <div key={m.id} className={`flex flex-col ${m.sender?.identity === myIdentity ? 'items-end' : 'items-start'}`}>
              <span className="mb-0.5 text-[11px] text-slate-400">{m.sender?.name ?? 'Unknown'} · {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 ${m.sender?.identity === myIdentity ? 'bg-blue-600 text-white' : 'bg-white/10'}`}>{m.body}</p>
            </div>
          ))}
        <div ref={bottom} />
      </div>
      {err && <p role="alert" className="px-4 pb-1 text-xs text-rose-400">{err}</p>}
      <form className="flex gap-2 border-t border-white/10 p-3" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <input value={text} onChange={(e) => { setText(e.target.value); setErr(null) }} disabled={!canSend} maxLength={2000} aria-label="Message"
          placeholder={canSend ? 'Type a message' : 'Chat is turned off'} className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-blue-500" />
        <button type="submit" disabled={!canSend || !text.trim()} aria-label="Send" className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white disabled:opacity-40"><Send size={16} /></button>
      </form>
    </PanelShell>
  )
}

export function ParticipantsPanel({ meetingId, isHost, live, rows, onClose, onChanged, flash }: {
  meetingId: number; isHost: boolean; live: Participant[]; rows: ParticipantRow[]; onClose: () => void; onChanged: () => void; flash: (ok: boolean, text: string) => void
}) {
  async function act(uid: number, action: 'admit' | 'deny' | 'remove' | 'mute', done: string) {
    try { await api(`/api/meetings/${meetingId}/participants/${uid}/${action}`, { method: 'POST' }); flash(true, done); onChanged() }
    catch (e) { flash(false, e instanceof ApiError ? e.message : 'Action failed') }
  }
  const waiting = rows.filter((r) => r.status === 'waiting')
  const inRoom = rows.filter((r) => r.status === 'admitted')
  const liveBy = new Map(live.map((p) => [p.identity, p]))
  return (
    <PanelShell title={`Participants (${inRoom.length})`} onClose={onClose}>
      <div className="flex-1 space-y-4 overflow-y-auto p-3 text-sm">
        {isHost && waiting.length > 0 && (
          <section aria-label="Waiting room">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-300">Waiting room ({waiting.length})</h3>
            <ul className="space-y-2">{waiting.map((r) => (
              <li key={r.user_id} className="flex items-center justify-between gap-2 rounded-xl bg-amber-400/10 p-2">
                <span className="truncate">{r.name}</span>
                <span className="flex gap-1.5">
                  <button onClick={() => act(r.user_id, 'admit', `${r.name} admitted.`)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white">Admit</button>
                  <button onClick={() => act(r.user_id, 'deny', `${r.name} declined.`)} className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white">Decline</button>
                </span>
              </li>))}</ul>
          </section>
        )}
        <ul className="space-y-1.5">
          {inRoom.map((r) => {
            const p = liveBy.get(r.identity)
            return (
              <li key={r.user_id} className="flex items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-white/5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${p ? 'bg-emerald-400' : 'bg-slate-500'}`} title={p ? 'In the meeting' : 'Not connected right now'} />
                  <span className="truncate">{r.name}</span>
                  {r.role === 'host' && <span className="rounded bg-blue-600/30 px-1.5 text-[10px] text-blue-200">Host</span>}
                  {r.role === 'observer' && <span className="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200">Coordinator</span>}
                  {r.hand_raised && <Hand size={14} className="shrink-0 text-amber-300" aria-label="Hand raised" />}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {p && !p.isMicrophoneEnabled && <MicOff size={14} className="text-rose-400" aria-label="Muted" />}
                  {p && <QualityIcon q={p.connectionQuality} />}
                  {isHost && r.role !== 'host' && (
                    <>
                      <button onClick={() => act(r.user_id, 'mute', `${r.name} muted.`)} title="Mute" aria-label={`Mute ${r.name}`} className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"><MicOff size={14} /></button>
                      <button onClick={() => act(r.user_id, 'remove', `${r.name} removed.`)} title="Remove from meeting" aria-label={`Remove ${r.name}`} className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/20"><UserX size={14} /></button>
                    </>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
        {!isHost && <p className="text-xs text-slate-400">Only people who are in the meeting are shown.</p>}
      </div>
    </PanelShell>
  )
}

export function InfoPanel({ m, onClose, flash }: { m: MeetingItem; onClose: () => void; flash: (ok: boolean, text: string) => void }) {
  const link = `${window.location.origin}/meet/${m.id}`
  async function copy() {
    try { await navigator.clipboard.writeText(link); flash(true, 'Invitation link copied. Only invited people can join.') } catch { flash(false, 'Could not copy. Select the link and copy it manually.') }
  }
  return (
    <PanelShell title="Meeting details" onClose={onClose}>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        <h3 className="text-base font-semibold">{m.title}</h3>
        <p className="text-xs text-slate-400">{MEETING_KIND[m.kind] ?? m.kind} · {fmtDateTime(m.scheduled_at)} · {m.duration_min} min</p>
        {m.host && <p>Host: <span className="font-medium">{m.host.name}</span></p>}
        {m.agenda && <p className="whitespace-pre-line text-slate-300">{m.agenda}</p>}
        <div className="space-y-1 rounded-xl bg-white/5 p-3 text-xs">
          <p>Meeting ID: <span className="font-mono">{m.id}</span></p>
          <p className="break-all text-slate-300">{link}</p>
          <button onClick={copy} className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 font-medium hover:bg-white/20"><Copy size={13} /> Copy invitation link</button>
          <p className="pt-1 text-slate-400">People still need to be invited by the host and sign in to join.</p>
        </div>
        <ul className="space-y-1 text-xs text-slate-300">
          <li className="flex items-center gap-2"><Lock size={12} /> {m.locked ? 'Meeting is locked' : 'Meeting is open'}</li>
          <li>Waiting room: {m.waiting_room ? 'on' : 'off'}</li>
          <li>Student screen sharing: {m.allow_screen_share ? 'allowed' : 'host only'}</li>
          <li>Chat: {m.allow_chat ? 'on' : 'off'}</li>
          <li>Recording: not available in this release</li>
        </ul>
      </div>
    </PanelShell>
  )
}
