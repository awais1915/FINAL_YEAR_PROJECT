import { Captions, Hand, LayoutGrid, Lock, MessageSquare, Mic, MicOff, Monitor, MoreVertical, PhoneOff, Smile, Users, Video, VideoOff, Maximize2, Info, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { Participant, RemoteParticipant } from 'livekit-client'
import { ConfirmDialog } from '@/components/Dialog'
import { api, ApiError, postKeepalive } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { DARK_OPTION, DARK_SELECT, canPickSpeaker, deviceOptions, fmtDuration, isOver, type JoinAllowed, type JoinResult, type MeetingItem, type ParticipantRow } from '@/lib/meetings'
import { ChatPanel, InfoPanel, ParticipantsPanel } from '@/meeting/Panels'
import { PreJoin, type PreJoinChoice } from '@/meeting/PreJoin'
import { playEndSound, playJoinSound, playReconnectSound } from '@/meeting/sounds'
import { RemoteAudio, VideoTile } from '@/meeting/Tiles'
import { useMeetingRoom } from '@/meeting/useMeetingRoom'

type Stage = 'prejoin' | 'waiting' | 'room' | 'left' | 'ended' | 'removed'
type Panel = null | 'chat' | 'people' | 'info'
const EMOJIS = ['👍', '👏', '❤️', '😂', '🎉', '😮']

interface SpeechRec { continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; start(): void; stop(): void }
type SpeechCtor = new () => SpeechRec

function gridCols(n: number): string {
  if (n <= 1) return 'mx-auto w-full max-w-5xl grid-cols-1'
  if (n === 2) return 'mx-auto w-full max-w-6xl grid-cols-1 sm:grid-cols-2'
  if (n <= 4) return 'mx-auto w-full max-w-6xl grid-cols-2'
  if (n <= 6) return 'mx-auto w-full max-w-7xl grid-cols-2 md:grid-cols-3'
  if (n <= 9) return 'mx-auto w-full max-w-7xl grid-cols-2 sm:grid-cols-3'
  return 'w-full grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'
}

function ToolBtn({ label, onClick, active, tone = 'neutral', badge, children, disabled, className = '' }: { label: string; onClick: () => void; active?: boolean; tone?: 'neutral' | 'green' | 'blue' | 'purple' | 'red' | 'amber'; badge?: number; children: ReactNode; disabled?: boolean; className?: string }) {
  const on: Record<string, string> = { neutral: 'bg-slate-600', green: 'bg-emerald-600', blue: 'bg-blue-600', purple: 'bg-violet-600', red: 'bg-rose-600', amber: 'bg-amber-500 text-slate-900' }
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}
      className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition-colors disabled:opacity-40 sm:h-11 sm:w-11 ${tone === 'red' ? 'bg-rose-600 hover:bg-rose-500' : active ? on[tone] : 'bg-slate-700/80 hover:bg-slate-600'} ${className}`}>
      {children}
      {badge ? <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold">{badge > 9 ? '9+' : badge}</span> : null}
    </button>
  )
}

export default function MeetingRoomPage() {
  const { id } = useParams()
  const mid = Number(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const room = useMeetingRoom()
  const [meeting, setMeeting] = useState<MeetingItem | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [serverReady, setServerReady] = useState<boolean | null>(null)
  const [stage, setStage] = useState<Stage>('prejoin')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [unread, setUnread] = useState(0)
  const [rows, setRows] = useState<ParticipantRow[]>([])
  const [view, setView] = useState<'gallery' | 'speaker'>('gallery')
  const [handUp, setHandUp] = useState(false)
  const [menu, setMenu] = useState<'more' | 'emoji' | null>(null)
  const [endAsk, setEndAsk] = useState(false)
  const [captionsOn, setCaptionsOn] = useState(false)
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const choice = useRef<PreJoinChoice>({ mic: true, cam: true })
  const waitingSeen = useRef(0)
  const prevRemotes = useRef<number | null>(null)
  const recRef = useRef<SpeechRec | null>(null)
  const isHost = meeting?.is_host ?? false
  const isCoordinator = user?.role === 'coordinator'   // optional observer: cannot moderate or raise a hand

  const say = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text })
    setTimeout(() => setToast((t) => (t && t.text === text ? null : t)), 4000)
  }, [])

  const loadMeeting = useCallback(async () => {
    try { setMeeting(await api<MeetingItem>(`/api/meetings/${mid}`)); setLoadError(null) }
    catch (e) { setLoadError(e instanceof ApiError ? (e.status === 404 ? 'This meeting does not exist or you are not a participant.' : e.message) : 'Could not load the meeting.') }
  }, [mid])

  useEffect(() => { void loadMeeting() }, [loadMeeting])
  const [checking, setChecking] = useState(false)
  const checkServer = useCallback(async () => {
    setChecking(true)
    try {
      const s = await api<{ configured: boolean; reachable?: boolean; message: string | null }>('/api/meetings/server-status')
      const ok = s.configured && s.reachable !== false
      setServerReady(ok)
      setNotice(ok ? null : s.message)
    } catch { setServerReady(null) } finally { setChecking(false) }
  }, [])
  useEffect(() => { void checkServer() }, [checkServer])
  useEffect(() => {                                   // while the server is down, look again every 15 s
    if (serverReady !== false) return
    const t = setInterval(() => { void checkServer() }, 15000)
    return () => clearInterval(t)
  }, [serverReady, checkServer])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const requestJoin = useCallback(() => api<JoinResult>(`/api/meetings/${mid}/join`, { method: 'POST' }), [mid])

  const enter = useCallback(async (j: JoinAllowed) => {
    setStage('room')
    playJoinSound()
    await room.connect({
      join: j, mic: choice.current.mic, cam: choice.current.cam, audioDeviceId: choice.current.audioDeviceId, videoDeviceId: choice.current.videoDeviceId,
      refresh: async () => { const r = await requestJoin(); if (r.status !== 'allowed') throw new ApiError(409, 'Not admitted', 'waiting'); return r },
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestJoin])

  async function onJoin(c: PreJoinChoice) {
    choice.current = c
    setBusy(true)
    setNotice(null)
    try {
      if (meeting?.is_host && meeting.status === 'scheduled') await api(`/api/meetings/${mid}/start`, { method: 'POST' })
      const r = await requestJoin()
      if (r.status === 'waiting') { setStage('waiting'); setNotice(r.message) } else await enter(r)
      await loadMeeting()
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : 'Could not join the meeting.')
      if (e instanceof ApiError && e.code === 'ended') setStage('ended')
    } finally { setBusy(false) }
  }

  // waiting room: ask again every 3 s; the host's decision decides
  useEffect(() => {
    if (stage !== 'waiting') return
    const t = setInterval(async () => {
      try { const r = await requestJoin(); if (r.status === 'allowed') await enter(r) }
      catch (e) { if (e instanceof ApiError && e.status !== 409) { setNotice(e.message); setStage('removed') } else if (e instanceof ApiError && e.code === 'ended') setStage('ended') }
    }, 3000)
    return () => clearInterval(t)
  }, [stage, requestJoin, enter])

  // in the room: refresh participants (hand raises, waiting list) and meeting state
  const loadRows = useCallback(async () => {
    try { setRows((await api<{ items: ParticipantRow[] }>(`/api/meetings/${mid}/participants`)).items) } catch { /* not admitted yet */ }
  }, [mid])
  useEffect(() => {
    if (stage !== 'room') return
    void loadRows()
    const a = setInterval(() => void loadRows(), 3000)
    const b = setInterval(() => void loadMeeting(), 5000)
    return () => { clearInterval(a); clearInterval(b) }
  }, [stage, loadRows, loadMeeting])

  useEffect(() => {
    const waiting = rows.filter((r) => r.status === 'waiting').length
    if (isHost && waiting > waitingSeen.current) say(true, `${waiting} waiting to join`)
    waitingSeen.current = waiting
  }, [rows, isHost, say])

  useEffect(() => {
    if (room.phase === 'ended') {
      if (stage === 'room') playEndSound()
      setStage('ended')
    }
    if (room.phase === 'removed') {
      if (stage === 'room' || stage === 'waiting') playEndSound()
      setStage('removed')
    }
  }, [room.phase, stage])

  // Soft low-volume pulse while reconnecting
  useEffect(() => {
    if (stage !== 'room' || room.phase !== 'reconnecting') return
    playReconnectSound()
    const t = setInterval(playReconnectSound, 4000)
    return () => clearInterval(t)
  }, [stage, room.phase])
  useEffect(() => { if (stage === 'room' && meeting && isOver(meeting)) { playEndSound(); void room.leave(); setStage('ended') } }, [stage, meeting, room])

  useEffect(() => {                                    // closing the tab still records that you left
    const h = () => { if (stage === 'room' || stage === 'waiting') postKeepalive(`/api/meetings/${mid}/leave`) }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [stage, mid])

  async function leave() {
    playEndSound()
    try { await api(`/api/meetings/${mid}/leave`, { method: 'POST' }) } catch { /* the server also times out stale participants */ }
    await room.leave()
    stopCaptions()
    setStage('left')
  }
  async function endForAll() {
    setBusy(true)
    try { await api(`/api/meetings/${mid}/end`, { method: 'POST', body: JSON.stringify({}) }); playEndSound(); await room.leave(); stopCaptions(); setStage('ended') }
    catch (e) { say(false, e instanceof ApiError ? e.message : 'Could not end the meeting.') }
    finally { setBusy(false); setEndAsk(false) }
  }
  async function setting(body: Record<string, boolean>, okText: string) {
    try { setMeeting(await api<MeetingItem>(`/api/meetings/${mid}/settings`, { method: 'POST', body: JSON.stringify(body) })); say(true, okText) }
    catch (e) { say(false, e instanceof ApiError ? e.message : 'Could not change the setting.') }
  }
  async function toggleHand() {
    try { const r = await api<{ hand_raised: boolean }>(`/api/meetings/${mid}/hand`, { method: 'POST', body: JSON.stringify({ raised: !handUp }) }); setHandUp(r.hand_raised); void loadRows() }
    catch (e) { say(false, e instanceof ApiError ? e.message : 'Could not raise your hand.') }
  }
  const guard = async (fn: () => Promise<unknown>) => { try { await fn() } catch (e) { say(false, e instanceof Error && !(e instanceof ApiError) ? 'The browser could not start that. Check permissions and try again.' : (e as Error).message) } }

  // live captions: each person's own browser transcribes their speech (Chrome/Edge) and shares the text
  function stopCaptions() { recRef.current?.stop(); recRef.current = null; setCaptionsOn(false) }
  function startCaptions() {
    const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if (!Ctor) { say(false, 'Live captions are not supported by this browser (use Chrome or Edge).'); return }
    const rec = new Ctor()
    rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US'
    let lastSent = 0
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1]
      const text = r[0].transcript.trim()
      if (text && (r.isFinal || Date.now() - lastSent > 1200)) { lastSent = Date.now(); void room.sendData('caption', { text }) }
    }
    rec.onend = () => { if (recRef.current === rec) { try { rec.start() } catch { /* already running */ } } }
    recRef.current = rec
    try { rec.start(); setCaptionsOn(true) } catch { say(false, 'Could not start captions.') }
  }
  useEffect(() => () => { recRef.current?.stop(); recRef.current = null }, [])

  const remotes: RemoteParticipant[] = useMemo(() => (room.room ? Array.from(room.room.remoteParticipants.values()) : []), [room.room, room.tick])
  useEffect(() => {
    if (stage !== 'room' || room.phase !== 'connected') {
      prevRemotes.current = null
      return
    }
    if (prevRemotes.current !== null && remotes.length > prevRemotes.current) {
      playReconnectSound()
    }
    prevRemotes.current = remotes.length
  }, [stage, room.phase, remotes.length])
  const all: Participant[] = room.local ? [room.local, ...remotes] : remotes
  const hands = new Set(rows.filter((r) => r.hand_raised).map((r) => r.identity))
  const sharer = all.find((p) => p.isScreenShareEnabled)
  const speaker = room.room?.activeSpeakers.find((p) => !p.isLocal) ?? remotes[0] ?? room.local
  const waitingCount = rows.filter((r) => r.status === 'waiting').length
  const elapsed = meeting?.started_at ? (now - new Date(meeting.started_at).getTime()) / 1000 : 0
  const poor = room.poorSince !== null && now - room.poorSince > 8000
  const canChat = isHost || (meeting?.allow_chat ?? false)
  const canShare = isHost || (meeting?.allow_screen_share ?? false)
  const caps = room.captions.filter((c) => now - c.at < 6000)

  if (!Number.isFinite(mid)) return <Shell><Message title="Invalid meeting link" /></Shell>
  if (loadError) return <Shell><Message title="Cannot open this meeting" text={loadError} action={{ label: 'Back to meetings', onClick: () => navigate(`/${user?.role ?? 'student'}/meetings`) }} /></Shell>
  if (!meeting) return <Shell><Message title="Loading meeting…" /></Shell>
  const back = () => navigate(`/${user?.role ?? 'student'}/meetings`)

  if (stage === 'prejoin') {
    return (
      <Shell>
        <div className="flex items-center justify-between px-6 pt-5 text-sm text-slate-400"><button onClick={back} className="hover:text-white">← Back to meetings</button></div>
        {isOver(meeting) ? <Message title={meeting.status === 'cancelled' ? 'This meeting was cancelled' : 'This meeting has ended'} text="Open the Meetings page to see the minutes and history." action={{ label: 'Back to meetings', onClick: back }} /> : (
          <>
            {serverReady === false && (
              <div role="alert" className="mx-auto mt-4 flex max-w-3xl flex-col items-center gap-2 rounded-xl bg-amber-400/10 p-3 text-center text-sm text-amber-200 sm:flex-row sm:justify-between sm:text-left">
                <span>{notice}</span>
                <button onClick={() => void checkServer()} disabled={checking} className="shrink-0 rounded-lg bg-amber-300/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-300/30 disabled:opacity-60">{checking ? 'Checking…' : 'Check again'}</button>
              </div>)}
            {isCoordinator && <p className="mx-auto mt-4 max-w-3xl rounded-xl bg-violet-500/10 p-3 text-center text-sm text-violet-200">You are joining as the Internship Coordinator. Participation is optional; the supervisor and students will see that you joined.</p>}
            {!isHost && meeting.status === 'scheduled' && <p className="mx-auto mt-4 max-w-3xl rounded-xl bg-blue-500/10 p-3 text-center text-sm text-blue-200">The host has not started the meeting yet. You can set up your camera and microphone now.</p>}
            <PreJoin meeting={meeting} busy={busy} blocked={serverReady === false ? 'Meeting server is offline' : (!isHost && meeting.status !== 'live') ? 'Waiting for the host to start' : null} notice={serverReady === false ? null : notice} onJoin={(c) => void onJoin(c)} />
          </>
        )}
      </Shell>
    )
  }
  if (stage === 'waiting') {
    return <Shell><Message title="Waiting for the host to let you in…" text={notice ?? 'You will join automatically once you are admitted.'} action={{ label: 'Cancel', onClick: () => { void api(`/api/meetings/${mid}/leave`, { method: 'POST' }).catch(() => undefined); back() } }} spinner /></Shell>
  }
  if (stage === 'removed') return <Shell><Message title="You are no longer in this meeting" text={notice ?? room.error ?? 'The host removed you or declined your request.'} action={{ label: 'Back to meetings', onClick: back }} /></Shell>
  if (stage === 'left' || stage === 'ended') return <Shell><Summary meeting={meeting} ended={stage === 'ended'} isHost={isHost} onBack={back} onRejoin={() => { setStage('prejoin'); void loadMeeting() }} say={say} toast={toast} /></Shell>

  // ------------------------------------------------------------------ the room
  const strip = (list: Participant[]) => (
    <div className="flex gap-2 overflow-x-auto pb-1 md:w-52 md:shrink-0 md:flex-col md:overflow-y-auto md:overflow-x-hidden md:pb-0 lg:w-64">
      {list.map((p) => <div key={p.identity} className="h-24 w-36 shrink-0 sm:h-28 sm:w-44 md:h-32 md:w-full lg:h-36"><VideoTile p={p} handRaised={hands.has(p.identity)} /></div>)}
    </div>
  )
  let stageView: ReactNode
  if (all.length === 0) stageView = <Message title="Connecting…" spinner />
  else if (sharer) stageView = (
    <div className="flex h-full flex-col gap-2 md:flex-row"><div className="min-h-0 flex-1"><VideoTile p={sharer} source="screen" focus label={`${sharer.name || sharer.identity} is presenting`} /></div>{strip(all)}</div>)
  else if (view === 'speaker' && speaker && all.length > 1) stageView = (
    <div className="flex h-full flex-col gap-2 md:flex-row"><div className="min-h-0 flex-1"><VideoTile p={speaker} focus handRaised={hands.has(speaker.identity)} /></div>{strip(all.filter((p) => p.identity !== speaker.identity))}</div>)
  else stageView = <div className={`grid h-full auto-rows-fr gap-2 sm:gap-3 ${gridCols(all.length)}`}>{all.map((p) => <VideoTile key={p.identity} p={p} handRaised={hands.has(p.identity)} />)}</div>

  const panelEl = panel && (
    <div className="fixed inset-0 z-30 bg-black/60 p-2 backdrop-blur-sm md:static md:inset-auto md:z-auto md:bg-transparent md:p-0 md:backdrop-blur-none">
      {panel === 'chat' && <ChatPanel meetingId={mid} myIdentity={`u${user?.id}`} canSend={canChat} onClose={() => setPanel(null)} onUnread={setUnread} visible />}
      {panel === 'people' && <ParticipantsPanel meetingId={mid} isHost={isHost} live={all} rows={rows} onClose={() => setPanel(null)} onChanged={() => void loadRows()} flash={say} />}
      {panel === 'info' && <InfoPanel m={meeting} onClose={() => setPanel(null)} flash={say} />}
    </div>)

  const menuItem = 'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10'
  return (
    <Shell>
      <header className="flex items-center justify-between gap-2 border-b border-white/5 px-3 py-2 text-xs text-slate-300 sm:px-5 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="truncate text-sm font-semibold text-white">{meeting.title}</span>
          <span className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 font-mono" aria-label="Meeting duration">{fmtDuration(elapsed)}</span>
          {meeting.locked && <span className="inline-flex shrink-0 items-center gap-1 text-amber-300"><Lock size={12} /> <span className="hidden sm:inline">Locked</span></span>}
          {(isHost || isCoordinator) && <span className={`hidden shrink-0 rounded-md px-2 py-0.5 font-medium sm:inline ${isHost ? 'bg-blue-500/20 text-blue-200' : 'bg-violet-500/20 text-violet-200'}`}>{isHost ? 'Host' : 'Coordinator'}</span>}
          <span
            role="status"
            className="inline-flex shrink-0 items-center gap-1.5"
            title={room.phase === 'connected' ? (poor ? 'Weak connection' : 'Connected') : room.phase === 'reconnecting' ? 'Reconnecting' : 'Not connected'}
          >
            <span className={`h-2 w-2 rounded-full ${room.phase === 'connected' ? (poor ? 'bg-amber-400' : 'bg-green-400') : room.phase === 'reconnecting' ? 'animate-pulse bg-amber-400' : 'bg-rose-500'}`} />
            <span className="hidden md:inline">{room.phase === 'connected' ? (poor ? 'Weak connection' : 'Connected') : room.phase === 'reconnecting' ? 'Reconnecting…' : room.phase === 'connecting' ? 'Connecting…' : 'Disconnected'}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => setView(view === 'gallery' ? 'speaker' : 'gallery')}
            className="hidden items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/15 sm:inline-flex"
            title="Switch layout"
          >
            <LayoutGrid size={13} /> {view === 'gallery' ? 'Speaker' : 'Gallery'}
          </button>
          <span className="hidden items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-slate-400 md:inline-flex">
            <Users size={12} /> {all.length}
          </span>
          <span className="hidden text-slate-500 lg:inline">Not recorded</span>
        </div>
      </header>
      {(room.phase === 'reconnecting' || room.phase === 'lost' || room.phase === 'failed' || poor || room.error) && (
        <div role="status" className="mx-3 my-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-400/15 px-3 py-2 text-xs text-amber-100 sm:mx-4">
          <span className="flex items-center gap-2"><WifiOff size={14} />
            {room.phase === 'reconnecting' ? 'Connection interrupted. Reconnecting…' : room.phase === 'lost' ? 'Connection lost. We could not reconnect automatically.' : room.phase === 'failed' ? (room.error ?? 'Could not connect.') : poor ? 'Your connection is weak. Switch to low bandwidth mode or audio only to keep the call stable.' : room.error}</span>
          <span className="flex gap-2">
            {room.phase === 'lost' && <button className="rounded-lg bg-white/15 px-2.5 py-1 font-medium" onClick={() => void guard(async () => { const j = await requestJoin(); if (j.status === 'allowed') await enter(j) })}>Rejoin</button>}
            {poor && !room.lowBandwidth && <button className="rounded-lg bg-white/15 px-2.5 py-1 font-medium" onClick={() => void guard(() => room.setLowBandwidth(true))}>Low bandwidth</button>}
            {poor && <button className="rounded-lg bg-white/15 px-2.5 py-1 font-medium" onClick={() => void guard(room.audioOnly)}>Audio only</button>}
            {room.error && room.phase !== 'failed' && <button className="rounded-lg bg-white/15 px-2.5 py-1" onClick={room.clearError}>Dismiss</button>}
          </span>
        </div>)}
      <div className="relative flex min-h-0 flex-1 gap-2 p-2 sm:gap-3 sm:p-4">
        <div className="relative min-h-0 min-w-0 flex-1">
          {stageView}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full overflow-hidden" aria-hidden>
            {room.reactions.map((r) => <span key={r.id} className="ips-float-up absolute bottom-4 flex flex-col items-center text-3xl" style={{ left: `${r.x}%` }}>{r.emoji}<span className="rounded bg-black/50 px-1 text-[10px] text-white">{r.name}</span></span>)}
          </div>
          {captionsOn && caps.length > 0 && <div aria-live="polite" className="absolute inset-x-2 bottom-2 space-y-1 text-center sm:inset-x-4 sm:bottom-3">{caps.map((c) => <p key={c.identity} className="mx-auto w-fit max-w-2xl rounded-lg bg-black/75 px-3 py-1.5 text-xs text-white sm:text-sm"><strong>{c.name}:</strong> {c.text}</p>)}</div>}
        </div>
        {panelEl}
      </div>
      <RemoteAudio participants={remotes} />
      {toast && <div role="status" className={`fixed left-1/2 top-4 z-50 max-w-[90vw] -translate-x-1/2 rounded-xl px-4 py-2 text-center text-sm text-white shadow-lg ${toast.ok ? 'bg-emerald-600' : 'bg-rose-600'}`}>{toast.text}</div>}

      <nav className="relative flex items-center justify-between gap-2 border-t border-white/10 bg-[#0d1220] px-2.5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:justify-center sm:gap-2.5 sm:px-4 sm:py-3" aria-label="Meeting controls">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <ToolBtn label={room.local?.isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'} active={room.local?.isMicrophoneEnabled} tone="green" onClick={() => void guard(room.toggleMic)}>{room.local?.isMicrophoneEnabled ? <Mic size={19} /> : <MicOff size={19} />}</ToolBtn>
          <ToolBtn label={room.local?.isCameraEnabled ? 'Turn camera off' : 'Turn camera on'} active={room.local?.isCameraEnabled} tone="green" onClick={() => void guard(room.toggleCam)}>{room.local?.isCameraEnabled ? <Video size={19} /> : <VideoOff size={19} />}</ToolBtn>
          <ToolBtn className="hidden sm:inline-flex" label={room.local?.isScreenShareEnabled ? 'Stop sharing' : canShare ? 'Share screen' : 'Screen sharing is host only'} active={room.local?.isScreenShareEnabled} tone="purple" disabled={!canShare} onClick={() => void guard(room.toggleShare)}><Monitor size={19} /></ToolBtn>
          <ToolBtn label="Participants" active={panel === 'people'} tone="blue" badge={isHost ? waitingCount : 0} onClick={() => setPanel(panel === 'people' ? null : 'people')}><Users size={19} /></ToolBtn>
          <ToolBtn label="Chat" active={panel === 'chat'} tone="blue" badge={panel === 'chat' ? 0 : unread} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}><MessageSquare size={19} /></ToolBtn>
          {!isHost && !isCoordinator && <ToolBtn className="hidden md:inline-flex" label={handUp ? 'Lower hand' : 'Raise hand'} active={handUp} tone="amber" onClick={() => void toggleHand()}><Hand size={19} /></ToolBtn>}
          <div className="relative hidden md:block">
            <ToolBtn label="Reactions" active={menu === 'emoji'} tone="blue" onClick={() => setMenu(menu === 'emoji' ? null : 'emoji')}><Smile size={19} /></ToolBtn>
            {menu === 'emoji' && (
              <div className="fixed inset-x-3 bottom-20 z-30 flex justify-center gap-1 rounded-2xl border border-white/10 bg-[#111827] p-2 shadow-xl sm:absolute sm:inset-x-auto sm:bottom-14 sm:left-1/2 sm:-translate-x-1/2">
                {EMOJIS.map((e) => <button key={e} className="rounded-lg p-1.5 text-2xl hover:bg-white/10" aria-label={`Send ${e}`} onClick={() => { void room.sendData('reaction', { emoji: e }); setMenu(null) }}>{e}</button>)}
              </div>
            )}
          </div>
          <ToolBtn className="hidden md:inline-flex" label={captionsOn ? 'Turn captions off' : 'Turn captions on'} active={captionsOn} tone="blue" onClick={() => (captionsOn ? stopCaptions() : startCaptions())}><Captions size={19} /></ToolBtn>
          <div className="relative">
            <ToolBtn label="More options" active={menu === 'more'} tone="blue" onClick={() => setMenu(menu === 'more' ? null : 'more')}><MoreVertical size={19} /></ToolBtn>
            {menu === 'more' && (
              <div className="fixed inset-x-3 bottom-20 z-30 max-h-[65vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#111827] p-2 text-slate-100 shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-14 sm:right-0 sm:w-72">
                {/* Mobile & tablet quick actions that hide from the compact bar */}
                <div className="mb-1 border-b border-white/10 pb-1 md:hidden">
                  <button className={`${menuItem} sm:hidden disabled:opacity-40`} disabled={!canShare} onClick={() => { void guard(room.toggleShare); setMenu(null) }}>
                    <span className="flex items-center gap-2"><Monitor size={15} /> {room.local?.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}</span>
                  </button>
                  {!isHost && !isCoordinator && (
                    <button className={menuItem} onClick={() => { void toggleHand(); setMenu(null) }}>
                      <span className="flex items-center gap-2"><Hand size={15} /> {handUp ? 'Lower hand' : 'Raise hand'}</span>
                    </button>
                  )}
                  <button className={menuItem} onClick={() => { if (captionsOn) stopCaptions(); else startCaptions(); setMenu(null) }}>
                    <span className="flex items-center gap-2"><Captions size={15} /> {captionsOn ? 'Turn captions off' : 'Live captions'}</span>
                  </button>
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                    {EMOJIS.map((e) => (
                      <button key={e} className="rounded-lg p-1.5 text-xl hover:bg-white/10" aria-label={`Send ${e}`} onClick={() => { void room.sendData('reaction', { emoji: e }); setMenu(null) }}>{e}</button>
                    ))}
                  </div>
                </div>
                <button className={menuItem} onClick={() => { setView(view === 'gallery' ? 'speaker' : 'gallery'); setMenu(null) }}><span className="flex items-center gap-2"><LayoutGrid size={15} /> {view === 'gallery' ? 'Speaker view' : 'Gallery view'}</span></button>
                <button className={menuItem} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => undefined); setMenu(null) }}><span className="flex items-center gap-2"><Maximize2 size={15} /> Full screen</span></button>
                <button className={menuItem} onClick={() => { setPanel('info'); setMenu(null) }}><span className="flex items-center gap-2"><Info size={15} /> Meeting details &amp; invite</span></button>
                <button className={menuItem} onClick={() => void guard(() => room.setLowBandwidth(!room.lowBandwidth))}><span>Low bandwidth mode</span><span className="text-xs text-slate-400">{room.lowBandwidth ? 'On' : 'Off'}</span></button>
                <button className={menuItem} onClick={() => room.setIncomingVideoOff(!room.incomingVideoOff)}><span>Turn off incoming video</span><span className="text-xs text-slate-400">{room.incomingVideoOff ? 'On' : 'Off'}</span></button>
                <button className={menuItem} onClick={() => void guard(room.audioOnly)}><span>Audio only</span></button>
                <DeviceSwitch room={room} />
                {isHost && (<div className="mt-1 border-t border-white/10 pt-1">
                  <button className={menuItem} onClick={() => void setting({ locked: !meeting.locked }, meeting.locked ? 'Meeting unlocked.' : 'Meeting locked. New people cannot join.')}><span>Lock meeting</span><span className="text-xs text-slate-400">{meeting.locked ? 'On' : 'Off'}</span></button>
                  <button className={menuItem} onClick={() => void setting({ waiting_room: !meeting.waiting_room }, 'Waiting room updated.')}><span>Waiting room</span><span className="text-xs text-slate-400">{meeting.waiting_room ? 'On' : 'Off'}</span></button>
                  <button className={menuItem} onClick={() => void setting({ allow_screen_share: !meeting.allow_screen_share }, 'Screen-sharing permission updated for new joiners.')}><span>Students can share screen</span><span className="text-xs text-slate-400">{meeting.allow_screen_share ? 'Yes' : 'No'}</span></button>
                  <button className={menuItem} onClick={() => void setting({ allow_chat: !meeting.allow_chat }, 'Chat setting updated.')}><span>Students can chat</span><span className="text-xs text-slate-400">{meeting.allow_chat ? 'Yes' : 'No'}</span></button>
                </div>)}
                <p className="px-3 py-1 text-[11px] text-slate-500">Recording is not available in this release.</p>
              </div>)}
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <ToolBtn label="Leave meeting" tone="red" onClick={() => void leave()}><PhoneOff size={19} /></ToolBtn>
          {isHost && (
            <button onClick={() => setEndAsk(true)} className="h-10 shrink-0 rounded-full bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-600 sm:h-11 sm:px-4 sm:text-sm">
              <span className="sm:hidden">End</span>
              <span className="hidden sm:inline">End for all</span>
            </button>
          )}
        </div>
      </nav>
      <ConfirmDialog open={endAsk} title="End meeting for everyone?" message="All participants will be disconnected. Chat, attendance and notes are kept in the meeting history." confirmLabel="End meeting" destructive busy={busy} onConfirm={() => void endForAll()} onCancel={() => setEndAsk(false)} />
    </Shell>
  )
}

function DeviceSwitch({ room }: { room: ReturnType<typeof useMeetingRoom> }) {
  const [devs, setDevs] = useState<MediaDeviceInfo[]>([])
  const [active, setActive] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    const md = navigator.mediaDevices
    if (!md) return
    const load = () => { void md.enumerateDevices().then(setDevs).catch(() => undefined) }
    load()
    md.addEventListener?.('devicechange', load)
    return () => md.removeEventListener?.('devicechange', load)
  }, [])
  // what the room is really using right now ('' = system default)
  const current = (kind: MediaDeviceKind) => {
    if (active[kind] !== undefined) return active[kind]
    const id = (room.room as unknown as { getActiveDevice?: (k: MediaDeviceKind) => string | undefined } | null)?.getActiveDevice?.(kind)
    return id && id !== 'default' && devs.some((d) => d.deviceId === id) ? id : ''
  }
  const pick = async (kind: MediaDeviceKind, value: string) => {
    setErr(null)
    setActive((a) => ({ ...a, [kind]: value }))
    try { await room.switchDevice(kind, value || 'default') }
    catch { setErr('Could not switch to that device. It may be in use by another app.'); setActive((a) => { const n = { ...a }; delete n[kind]; return n }) }
  }
  const mk = (kind: MediaDeviceKind, title: string) => {
    if (!devs.some((d) => d.kind === kind)) return null
    const opts = deviceOptions(devs, kind, title)
    return (
      <label className="block px-3 py-1.5">
        <span className="mb-1 block text-xs font-medium text-slate-400">{title}</span>
        <select aria-label={title} className={`${DARK_SELECT} h-9 rounded-lg text-xs`} value={current(kind)} onChange={(e) => void pick(kind, e.target.value)}>
          {opts.map((o) => <option key={o.value || 'default'} value={o.value} className={DARK_OPTION}>{o.label}</option>)}
        </select>
      </label>
    )
  }
  return (
    <div className="mt-1 border-t border-white/10 pt-1">
      <p className="px-3 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Devices</p>
      {mk('audioinput', 'Microphone')}{mk('videoinput', 'Camera')}{canPickSpeaker && mk('audiooutput', 'Speaker')}
      {err && <p role="alert" className="px-3 py-1 text-[11px] text-rose-300">{err}</p>}
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="fixed inset-0 z-[60] flex flex-col bg-[#080b14] text-white">{children}</div>
}

function Message({ title, text, action, spinner }: { title: string; text?: string; action?: { label: string; onClick: () => void }; spinner?: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      {spinner && <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-blue-500" aria-hidden />}
      <h1 className="text-lg font-semibold">{title}</h1>
      {text && <p className="max-w-md text-sm text-slate-400">{text}</p>}
      {action && <button onClick={action.onClick} className="rounded-xl bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20">{action.label}</button>}
    </div>
  )
}

function Summary({ meeting, ended, isHost, onBack, onRejoin, say, toast }: { meeting: MeetingItem; ended: boolean; isHost: boolean; onBack: () => void; onRejoin: () => void; say: (ok: boolean, t: string) => void; toast: { ok: boolean; text: string } | null }) {
  const [minutes, setMinutes] = useState(meeting.minutes ?? '')
  const [items, setItems] = useState('')
  const [saved, setSaved] = useState(false)
  async function save() {
    try { await api(`/api/meetings/${meeting.id}/notes`, { method: 'POST', body: JSON.stringify({ minutes: minutes || null, action_items: items.split('\n').map((x) => x.trim()).filter(Boolean) }) }); setSaved(true); say(true, 'Notes saved to the meeting history.') }
    catch (e) { say(false, e instanceof ApiError ? e.message : 'Could not save the notes.') }
  }
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">{ended ? 'The meeting has ended' : 'You left the meeting'}</h1>
      <p className="text-sm text-slate-400">{meeting.title}{meeting.duration_seconds ? ` · ${fmtDuration(meeting.duration_seconds)}` : ''}</p>
      {isHost && (
        <div className="space-y-2 rounded-2xl bg-white/5 p-4 text-left text-sm">
          <label className="block text-xs text-slate-400">Meeting minutes<textarea value={minutes} onChange={(e) => setMinutes(e.target.value)} rows={4} maxLength={8000} className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white outline-none focus:border-blue-500" /></label>
          <label className="block text-xs text-slate-400">Action items (one per line)<textarea value={items} onChange={(e) => setItems(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white outline-none focus:border-blue-500" /></label>
          <button onClick={() => void save()} disabled={saved} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold disabled:opacity-50">{saved ? 'Saved' : 'Save notes'}</button>
        </div>)}
      <div className="flex justify-center gap-3">
        {!ended && <button onClick={onRejoin} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold hover:bg-blue-500">Rejoin</button>}
        <button onClick={onBack} className="rounded-xl bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20">Back to meetings</button>
      </div>
      {toast && <p role="status" className={`text-xs ${toast.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{toast.text}</p>}
    </div>
  )
}
