import { Hand, MicOff, Signal, WifiOff } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { ConnectionQuality, Track, type Participant, type RemoteParticipant } from 'livekit-client'

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'
}

const QUALITY: Record<string, { label: string; cls: string }> = {
  [ConnectionQuality.Excellent]: { label: 'Excellent connection', cls: 'text-emerald-400' },
  [ConnectionQuality.Good]: { label: 'Good connection', cls: 'text-emerald-300' },
  [ConnectionQuality.Poor]: { label: 'Weak connection', cls: 'text-amber-400' },
  [ConnectionQuality.Lost]: { label: 'Connection lost', cls: 'text-rose-400' },
}

export function QualityIcon({ q }: { q: ConnectionQuality }) {
  const info = QUALITY[q]
  if (!info) return null
  const Icon = q === ConnectionQuality.Lost ? WifiOff : Signal
  return <span title={info.label} className={info.cls}><Icon size={14} aria-label={info.label} /></span>
}

/** One participant's camera or screen-share. Shows an avatar when there is no video. Remote video is attached/detached
 *  here so tracks are always released when a tile unmounts. */
export function VideoTile({ p, source = 'camera', handRaised = false, focus = false, label }: {
  p: Participant
  source?: 'camera' | 'screen'
  handRaised?: boolean
  focus?: boolean
  label?: string
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const pub = p.getTrackPublication(source === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera)
  const track = pub && !pub.isMuted ? pub.track : undefined
  useEffect(() => {
    const el = ref.current
    if (!el || !track) return
    track.attach(el)
    return () => { track.detach(el) }
  }, [track])

  const name = p.name || p.identity
  const speaking = p.isSpeaking && source === 'camera'
  return (
    <div className={`relative flex h-full min-h-0 w-full items-center justify-center overflow-hidden rounded-2xl bg-[#151b2b] ${speaking ? 'ring-2 ring-emerald-400 ips-speaking' : 'ring-1 ring-white/5'}`}>
      {track ? (
        <video ref={ref} autoPlay playsInline muted={p.isLocal} className={`h-full w-full ${source === 'screen' ? 'object-contain bg-black' : 'object-cover'} ${p.isLocal && source === 'camera' ? '-scale-x-100' : ''}`} />
      ) : (
        <div className={`flex items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-700 font-semibold text-white ${focus ? 'h-28 w-28 text-4xl' : 'h-16 w-16 text-xl'}`} aria-hidden>{initials(name)}</div>
      )}
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
        <span className="flex max-w-[75%] items-center gap-1.5 truncate rounded-lg bg-black/55 px-2 py-1 text-xs font-medium text-white backdrop-blur">
          {source === 'camera' && !p.isMicrophoneEnabled && <MicOff size={13} className="shrink-0 text-rose-400" aria-label="Microphone off" />}
          <span className="truncate">{label ?? name}{p.isLocal ? ' (You)' : ''}{source === 'screen' ? ' · screen' : ''}</span>
        </span>
        {source === 'camera' && <span className="rounded-lg bg-black/55 px-1.5 py-1 backdrop-blur"><QualityIcon q={p.connectionQuality} /></span>}
      </div>
      {handRaised && <span className="ips-pop absolute right-2 top-2 rounded-full bg-amber-400 p-1.5 text-slate-900" title="Hand raised"><Hand size={16} aria-label="Hand raised" /></span>}
    </div>
  )
}

function AudioEl({ p, source }: { p: RemoteParticipant; source: Track.Source }) {
  const ref = useRef<HTMLAudioElement>(null)
  const pub = p.getTrackPublication(source)
  const track = pub && !pub.isMuted ? pub.track : undefined
  useEffect(() => {
    const el = ref.current
    if (!el || !track) return
    track.attach(el)
    return () => { track.detach(el) }
  }, [track])
  return <audio ref={ref} autoPlay />
}

/** Plays every remote participant's microphone (and shared-screen audio). Never plays our own audio. */
export function RemoteAudio({ participants }: { participants: RemoteParticipant[] }) {
  return (
    <div hidden>
      {participants.map((p) => (
        <span key={p.identity}>
          <AudioEl p={p} source={Track.Source.Microphone} />
          <AudioEl p={p} source={Track.Source.ScreenShareAudio} />
        </span>
      ))}
    </div>
  )
}
