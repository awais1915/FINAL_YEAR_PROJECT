import { Mic, MicOff, Video, VideoOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fmtDateTime } from '@/lib/format'
import { MEETING_KIND, mediaErrorMessage, type MeetingItem } from '@/lib/meetings'

export interface PreJoinChoice { mic: boolean; cam: boolean; audioDeviceId?: string; videoDeviceId?: string }

/** Pre-join lobby: permission check, camera preview, microphone level and device selection. The preview is stopped before joining
 *  so the room can take over the devices. */
export function PreJoin({ meeting, busy, notice, onJoin }: { meeting: MeetingItem; busy: boolean; notice: string | null; onJoin: (c: PreJoinChoice) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [mic, setMic] = useState(true)
  const [cam, setCam] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [cams, setCams] = useState<MediaDeviceInfo[]>([])
  const [micId, setMicId] = useState('')
  const [camId, setCamId] = useState('')
  const [level, setLevel] = useState(0)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  const start = useCallback(async (wantMic: boolean, wantCam: boolean, audioId: string, videoId: string) => {
    stop()
    if (!wantMic && !wantCam) { setProblem(null); return }
    if (!navigator.mediaDevices?.getUserMedia) { setProblem('This browser cannot access the camera or microphone. Use a recent Chrome, Edge, Firefox or Safari over https.'); return }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: wantMic ? (audioId ? { deviceId: { exact: audioId }, echoCancellation: true, noiseSuppression: true } : { echoCancellation: true, noiseSuppression: true }) : false,
        video: wantCam ? (videoId ? { deviceId: { exact: videoId }, width: 640, height: 360 } : { width: 640, height: 360 }) : false,
      })
      streamRef.current = s
      setProblem(null)
      if (videoRef.current) videoRef.current.srcObject = s
      const devs = await navigator.mediaDevices.enumerateDevices()       // labels are available only after permission
      setMics(devs.filter((d) => d.kind === 'audioinput'))
      setCams(devs.filter((d) => d.kind === 'videoinput'))
    } catch (e) {
      setProblem(mediaErrorMessage(e))
    }
  }, [stop])

  useEffect(() => {
    void start(mic, cam, micId, camId)
    return stop
  }, [mic, cam, micId, camId, start, stop])

  useEffect(() => {                                                          // simple microphone level meter
    const s = streamRef.current
    if (!mic || !s || s.getAudioTracks().length === 0) { setLevel(0); return }
    const ctx = new AudioContext()
    const src = ctx.createMediaStreamSource(s)
    const an = ctx.createAnalyser()
    an.fftSize = 256
    src.connect(an)
    const buf = new Uint8Array(an.frequencyBinCount)
    const timer = setInterval(() => {
      an.getByteFrequencyData(buf)
      setLevel(Math.min(1, buf.reduce((a, b) => a + b, 0) / buf.length / 80))
    }, 120)
    return () => { clearInterval(timer); void ctx.close() }
  }, [mic, micId, problem])

  const sel = 'h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white outline-none focus:border-blue-500'
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6 p-4 md:grid-cols-[1.3fr_1fr] md:p-8">
      <div className="space-y-3">
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-[#151b2b] ring-1 ring-white/10">
          {cam && !problem ? <video ref={videoRef} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-cover" /> : (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">{cam ? 'Camera unavailable' : 'Camera is off'}</div>)}
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-3">
            <button onClick={() => setMic(!mic)} aria-pressed={mic} aria-label={mic ? 'Mute microphone' : 'Unmute microphone'}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-white ${mic ? 'bg-emerald-600' : 'bg-slate-700'}`}>{mic ? <Mic size={19} /> : <MicOff size={19} />}</button>
            <button onClick={() => setCam(!cam)} aria-pressed={cam} aria-label={cam ? 'Turn camera off' : 'Turn camera on'}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-white ${cam ? 'bg-emerald-600' : 'bg-slate-700'}`}>{cam ? <Video size={19} /> : <VideoOff size={19} />}</button>
          </div>
        </div>
        {mic && <div className="flex items-center gap-2 text-xs text-slate-400" aria-label="Microphone level"><Mic size={13} /><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${Math.round(level * 100)}%` }} /></div></div>}
        {problem && <p role="alert" className="rounded-xl bg-amber-400/10 p-3 text-xs text-amber-200">{problem} You can still join and listen.</p>}
      </div>
      <div className="space-y-4 text-slate-100">
        <div><h1 className="text-xl font-bold">{meeting.title}</h1>
          <p className="text-xs text-slate-400">{MEETING_KIND[meeting.kind] ?? meeting.kind} · {fmtDateTime(meeting.scheduled_at)} · {meeting.duration_min} min{meeting.host ? ` · Host: ${meeting.host.name}` : ''}</p></div>
        {mics.length > 0 && mic && <label className="block text-xs text-slate-400">Microphone<select className={`${sel} mt-1`} value={micId} onChange={(e) => setMicId(e.target.value)}><option value="">Default</option>{mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}</select></label>}
        {cams.length > 0 && cam && <label className="block text-xs text-slate-400">Camera<select className={`${sel} mt-1`} value={camId} onChange={(e) => setCamId(e.target.value)}><option value="">Default</option>{cams.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}</select></label>}
        {notice && <p role="status" className="rounded-xl bg-blue-500/10 p-3 text-xs text-blue-200">{notice}</p>}
        <button disabled={busy}
          onClick={() => { stop(); onJoin({ mic: mic && !problem, cam: cam && !problem, audioDeviceId: micId || undefined, videoDeviceId: camId || undefined }) }}
          className={`h-12 w-full rounded-xl text-sm font-semibold text-white disabled:opacity-50 ${meeting.is_host ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-blue-600 hover:bg-blue-500'}`}>
          {busy ? 'Please wait…' : meeting.is_host ? (meeting.status === 'live' ? 'Join meeting' : 'Start meeting') : meeting.waiting_room ? 'Ask to join' : 'Join meeting'}
        </button>
        <p className="text-[11px] text-slate-500">Nothing is recorded. Camera and microphone are released when you leave.</p>
      </div>
    </div>
  )
}
