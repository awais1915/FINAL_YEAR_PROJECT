import { Captions, Hand, LayoutGrid, Lock, MessageSquare, Mic, MicOff, Monitor, PhoneOff, Settings, Smile, Users, Video, VideoOff, Maximize2, Info, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { Participant, RemoteParticipant } from 'livekit-client'
import { ConfirmDialog } from '@/components/Dialog'
import { api, ApiError, postKeepalive } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDuration, isOver, type JoinAllowed, type JoinResult, type MeetingItem, type ParticipantRow } from '@/lib/meetings'
import { ChatPanel, InfoPanel, ParticipantsPanel } from '@/meeting/Panels'
import { PreJoin, type PreJoinChoice } from '@/meeting/PreJoin'
import { RemoteAudio, VideoTile } from '@/meeting/Tiles'
import { useMeetingRoom } from '@/meeting/useMeetingRoom'

type Stage = 'prejoin' | 'waiting' | 'room' | 'left' | 'ended' | 'removed'
type Panel = null | 'chat' | 'people' | 'info'
const EMOJIS = ['👍', '👏', '❤️', '😂', '🎉', '😮']

interface SpeechRec { continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; start(): void; stop(): void }
type SpeechCtor = new () => SpeechRec

function gridCols(n: number): string {
  if (n <= 1) return 'grid-cols-1'
  if (n <= 4) return 'grid-cols-1 sm:grid-cols-2'
  if (n <= 9) return 'grid-cols-2 lg:grid-cols-3'
  return 'grid-cols-2 lg:grid-cols-4'
}

function ToolBtn({ label, onClick, active, tone = 'neutral', badge, children, disabled }: { label: string; onClick: () => void; active?: boolean; tone?: 'neutral' | 'green' | 'blue' | 'purple' | 'red' | 'amber'; badge?: number; children: ReactNode; disabled?: boolean }) {
  const on: Record<string, string> = { neutral: 'bg-slate-600', green: 'bg-emerald-600', blue: 'bg-blue-600', purple: 'bg-violet-600', red: 'bg-rose-600', amber: 'bg-amber-500 text-slate-900' }
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}
      className={`relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors disabled:opacity-40 ${tone === 'red' ? 'bg-rose-600 hover:bg-rose-500' : active ? on[tone] : 'bg-slate-700/80 hover:bg-slate-600'}`}>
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
  const recRef = useRef<SpeechRec | null>(null)
  const isHost = meeting?.is_host ?? false

  const say = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text })
    setTimeout(() => setToast((t) => (t && t.text === text ? null : t)), 4000)
  }, [])

  const loadMeeting = useCallback(async () => {
    try { setMeeting(await api<MeetingItem>(`/api/meetings/${mid}`)); setLoadError(null) }
    catch (e) { setLoadError(e instanceof ApiError ? (e.status === 404 ? 'This meeting does not exist or you are not a participant.' : e.message) : 'Could not load the meeting.') }
  }, [mid])

  useEffect(() => { void loadMeeting() }, [loadMeeting])
  useEffect(() => {
    api<{ configured: boolean; message: string | null }>('/api/meetings/server-status').then((s) => { setServerReady(s.configured); if (!s.configured) setNotice(s.message) }).catch(() => setServerReady(null))
  }, [])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const requestJoin = useCallback(() => api<JoinResult>(`/api/meetings/${mid}/join`, { method: 'POST' }), [mid])

  const enter = useCallback(async (j: JoinAllowed) => {
    setStage('room')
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
    if (room.phase === 'ended') setStage('ended')
    if (room.phase === 'removed') setStage('removed')
  }, [room.phase])
  useEffect(() => { if (stage === 'room' && meeting && isOver(meeting)) { void room.leave(); setStage('ended') } }, [stage, meeting, room])

  useEffect(() => {                                    // closing the tab still records that you left
    const h = () => { if (stage === 'room' || stage === 'waiting') postKeepalive(`/api/meetings/${mid}/leave`) }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [stage, mid])

  async function leave() {
    try { await api(`/api/meetings/${mid}/leave`, { method: 'POST' }) } catch { /* the server also times out stale participants */ }
    await room.leave()
    stopCaptions()
    setStage('left')
  }
  async function endForAll() {
    setBusy(true)
    try { await api(`/api/meetings/${mid}/end`, { method: 'POST', body: JSON.stringify({}) }); await room.leave(); stopCaptions(); setStage('ended') }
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
            {serverReady === false && <p role="alert" className="mx-auto mt-4 max-w-3xl rounded-xl bg-amber-400/10 p-3 text-center text-sm text-amber-200">{notice}</p>}
            {!isHost && meeting.status === 'scheduled' && <p className="mx-auto mt-4 max-w-3xl rounded-xl bg-blue-500/10 p-3 text-center text-sm text-blue-200">The host has not started the meeting yet. You can set up your camera and microphone now.</p>}
            <PreJoin meeting={meeting} busy={busy || serverReady === false || (!isHost && meeting.status !== 'live')} notice={serverReady === false ? null : notice} onJoin={(c) => void onJoin(c)} />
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
    <div className="flex gap-2 overflow-x-auto md:w-56 md:shrink-0 md:flex-col md:overflow-y-auto md:overflow-x-hidden">
      {list.map((p) => <div key={p.identity} className="h-28 w-44 shrink-0 md:h-32 md:w-full"><VideoTile p={p} handRaised={hands.has(p.identity)} /></div>)}
    </div>
  )
  let stageView: ReactNode
  if (all.length === 0) stageView = <Message title="Connecting…" spinner />
  else if (sharer) stageView = (
    <div className="flex h-full flex-col gap-2 md:flex-row"><div className="min-h-0 flex-1"><VideoTile p={sharer} source="screen" focus label={`${sharer.name || sharer.identity} is presenting`} /></div>{strip(all)}</div>)
  else if (view === 'speaker' && speaker && all.length > 1) stageView = (
    <div className="flex h-full flex-col gap-2 md:flex-row"><div className="min-h-0 flex-1"><VideoTile p={speaker} focus handRaised={hands.has(speaker.identity)} /></div>{strip(all.filter((p) => p.identity !== speaker.identity))}</div>)
  else stageView = <div className={`grid h-full auto-rows-fr gap-2 ${gridCols(all.length)}`}>{all.map((p) => <VideoTile key={p.identity} p={p} handRaised={hands.has(p.identity)} />)}</div>

  const panelEl = panel && (
    <div className="absolute inset-0 z-20 p-2 sm:static sm:inset-auto sm:p-0">
      {panel === 'chat' && <ChatPanel meetingId={mid} myIdentity={`u${user?.id}`} canSend={canChat} onClose={() => setPanel(null)} onUnread={setUnread} visible />}
      {panel === 'people' && <ParticipantsPanel meetingId={mid} isHost={isHost} live={all} rows={rows} onClose={() => setPanel(null)} onChanged={() => void loadRows()} flash={say} />}
      {panel === 'info' && <InfoPanel m={meeting} onClose={() => setPanel(null)} flash={say} />}
    </div>)

  const menuItem = 'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10'
  return (
    <Shell>
      <div className="flex items-center justify-between px-4 py-2 text-xs text-slate-300">
        <div className="flex min-w-0 items-center gap-3"><span className="truncate font-semibold text-white">{meeting.title}</span><span className="rounded-md bg-white/10 px-2 py-0.5 font-mono" aria-label="Meeting duration">{fmtDuration(elapsed)}</span>
          {meeting.locked && <span className="inline-flex items-center gap-1 text-amber-300"><Lock size={12} /> Locked</span>}</div>
        <span className="hidden text-slate-500 sm:inline">Not recorded</span>
      </div>
      {(room.phase === 'reconnecting' || room.phase === 'lost' || room.phase === 'failed' || poor || room.error) && (
        <div role="status" className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-400/15 px-3 py-2 text-xs text-amber-100">
          <span className="flex items-center gap-2"><WifiOff size={14} />
            {room.phase === 'reconnecting' ? 'Connection interrupted. Reconnecting…' : room.phase === 'lost' ? 'Connection lost. We could not reconnect automatically.' : room.phase === 'failed' ? (room.error ?? 'Could not connect.') : poor ? 'Your connection is weak. Switch to low bandwidth mode or audio only to keep the call stable.' : room.error}</span>
          <span className="flex gap-2">
            {room.phase === 'lost' && <button className="rounded-lg bg-white/15 px-2.5 py-1 font-medium" onClick={() => void guard(async () => { const j = await requestJoin(); if (j.status === 'allowed') await enter(j) })}>Rejoin</button>}
            {poor && !room.lowBandwidth && <button className="rounded-lg bg-white/15 px-2.5 py-1 font-medium" onClick={() => void guard(() => room.setLowBandwidth(true))}>Low bandwidth</button>}
            {poor && <button className="rounded-lg bg-white/15 px-2.5 py-1 font-medium" onClick={() => void guard(room.audioOnly)}>Audio only</button>}
            {room.error && room.phase !== 'failed' && <button className="rounded-lg bg-white/15 px-2.5 py-1" onClick={room.clearError}>Dismiss</button>}
          </span>
        </div>)}
      <div className="relative flex min-h-0 flex-1 gap-2 px-2 pb-2 sm:px-4">
        <div className="relative min-h-0 min-w-0 flex-1">
          {stageView}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full overflow-hidden" aria-hidden>
            {room.reactions.map((r) => <span key={r.id} className="ips-float-up absolute bottom-4 flex flex-col items-center text-3xl" style={{ left: `${r.x}%` }}>{r.emoji}<span className="rounded bg-black/50 px-1 text-[10px] text-white">{r.name}</span></span>)}
          </div>
          {captionsOn && caps.length > 0 && <div aria-live="polite" className="absolute inset-x-4 bottom-3 space-y-1 text-center">{caps.map((c) => <p key={c.identity} className="mx-auto w-fit max-w-2xl rounded-lg bg-black/70 px-3 py-1.5 text-sm text-white"><strong>{c.name}:</strong> {c.text}</p>)}</div>}
        </div>
        {panelEl}
      </div>
      <RemoteAudio participants={remotes} />
      {toast && <div role="status" className={`fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-xl px-4 py-2 text-sm text-white shadow-lg ${toast.ok ? 'bg-emerald-600' : 'bg-rose-600'}`}>{toast.text}</div>}

      <nav className="relative flex flex-wrap items-center justify-center gap-2 border-t border-white/10 bg-[#0d1220] px-3 py-3" aria-label="Meeting controls">
        <ToolBtn label={room.local?.isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'} active={room.local?.isMicrophoneEnabled} tone="green" onClick={() => void guard(room.toggleMic)}>{room.local?.isMicrophoneEnabled ? <Mic size={19} /> : <MicOff size={19} />}</ToolBtn>
        <ToolBtn label={room.local?.isCameraEnabled ? 'Turn camera off' : 'Turn camera on'} active={room.local?.isCameraEnabled} tone="green" onClick={() => void guard(room.toggleCam)}>{room.local?.isCameraEnabled ? <Video size={19} /> : <VideoOff size={19} />}</ToolBtn>
        <ToolBtn label={room.local?.isScreenShareEnabled ? 'Stop sharing' : canShare ? 'Share screen' : 'Screen sharing is host only'} active={room.local?.isScreenShareEnabled} tone="purple" disabled={!canShare} onClick={() => void guard(room.toggleShare)}><Monitor size={19} /></ToolBtn>
        <ToolBtn label="Participants" active={panel === 'people'} tone="blue" badge={isHost ? waitingCount : 0} onClick={() => setPanel(panel === 'people' ? null : 'people')}><Users size={19} /></ToolBtn>
        <ToolBtn label="Chat" active={panel === 'chat'} tone="blue" badge={panel === 'chat' ? 0 : unread} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}><MessageSquare size={19} /></ToolBtn>
        {!isHost && <ToolBtn label={handUp ? 'Lower hand' : 'Raise hand'} active={handUp} tone="amber" onClick={() => void toggleHand()}><Hand size={19} /></ToolBtn>}
        <div className="relative"><ToolBtn label="Reactions" active={menu === 'emoji'} tone="blue" onClick={() => setMenu(menu === 'emoji' ? null : 'emoji')}><Smile size={19} /></ToolBtn>
          {menu === 'emoji' && <div className="absolute bottom-14 left-1/2 flex -translate-x-1/2 gap-1 rounded-2xl border border-white/10 bg-[#111827] p-2 shadow-xl">{EMOJIS.map((e) => <button key={e} className="rounded-lg p-1.5 text-2xl hover:bg-white/10" aria-label={`Send ${e}`} onClick={() => { void room.sendData('reaction', { emoji: e }); setMenu(null) }}>{e}</button>)}</div>}</div>
        <ToolBtn label={captionsOn ? 'Turn captions off' : 'Turn captions on'} active={captionsOn} tone="blue" onClick={() => (captionsOn ? stopCaptions() : startCaptions())}><Captions size={19} /></ToolBtn>
        <div className="relative"><ToolBtn label="More options" active={menu === 'more'} tone="blue" onClick={() => setMenu(menu === 'more' ? null : 'more')}><Settings size={19} /></ToolBtn>
          {menu === 'more' && (
            <div className="absolute bottom-14 right-0 z-30 w-72 rounded-2xl border border-white/10 bg-[#111827] p-2 text-slate-100 shadow-xl">
              <button className={menuItem} onClick={() => { setView(view === 'gallery' ? 'speaker' : 'gallery'); setMenu(null) }}><span className="flex items-center gap-2"><LayoutGrid size={15} /> {view === 'gallery' ? 'Speaker view' : 'Gallery view'}</span></button>
              <button className={menuItem} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => undefined); setMenu(null) }}><span className="flex items-center gap-2"><Maximize2 size={15} /> Full screen</span></button>
              <button className={menuItem} onClick={() => { setPanel('info'); setMenu(null) }}><span className="flex items-center gap-2"><Info size={15} /> Meeting details and invitation</span></button>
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
        <ToolBtn label="Leave meeting" tone="red" onClick={() => void leave()}><PhoneOff size={19} /></ToolBtn>
        {isHost && <button onClick={() => setEndAsk(true)} className="h-11 rounded-full bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-600">End for everyone</button>}
      </nav>
      <ConfirmDialog open={endAsk} title="End meeting for everyone?" message="All participants will be disconnected. Chat, attendance and notes are kept in the meeting history." confirmLabel="End meeting" destructive busy={busy} onConfirm={() => void endForAll()} onCancel={() => setEndAsk(false)} />
    </Shell>
  )
}

function DeviceSwitch({ room }: { room: ReturnType<typeof useMeetingRoom> }) {
  const [devs, setDevs] = useState<MediaDeviceInfo[]>([])
  useEffect(() => { navigator.mediaDevices?.enumerateDevices().then(setDevs).catch(() => undefined) }, [])
  const mk = (kind: MediaDeviceKind, title: string) => {
    const list = devs.filter((d) => d.kind === kind && d.deviceId)
    if (list.length < 2) return null
    return <label className="block px-3 py-1 text-xs text-slate-400">{title}<select className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-white/5 px-2 text-sm text-white" onChange={(e) => void room.switchDevice(kind, e.target.value).catch(() => undefined)}>{list.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${title} ${i + 1}`}</option>)}</select></label>
  }
  return <>{mk('audioinput', 'Microphone')}{mk('videoinput', 'Camera')}{mk('audiooutput', 'Speaker')}</>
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
