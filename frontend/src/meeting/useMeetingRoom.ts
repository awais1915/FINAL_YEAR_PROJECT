import { useCallback, useEffect, useRef, useState } from 'react'
import { ConnectionQuality, DisconnectReason, Room, RoomEvent, Track, VideoQuality, type Participant, type RemoteParticipant, type RemoteTrackPublication } from 'livekit-client'
import { ApiError } from '@/lib/api'
import { mediaErrorMessage, type JoinAllowed } from '@/lib/meetings'

export type RoomPhase = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'lost' | 'ended' | 'removed' | 'failed'
export interface Reaction { id: number; emoji: string; name: string; x: number }
export interface Caption { identity: string; name: string; text: string; at: number }

export interface ConnectOptions {
  join: JoinAllowed
  mic: boolean
  cam: boolean
  audioDeviceId?: string
  videoDeviceId?: string
  /** Asks the server for a fresh token (used for automatic re-joins). Must honour the same permission rules as the first join. */
  refresh: () => Promise<JoinAllowed>
}

const MAX_AUTO_REJOIN = 3
const LOW_RES = { width: 320, height: 180, frameRate: 15 }
const NORMAL_RES = { width: 640, height: 360, frameRate: 24 }
const enc = new TextEncoder()
const dec = new TextDecoder()

/**
 * Owns the LiveKit room: connection, reconnection (bounded, exponential back-off), adaptive video, low-bandwidth and audio-only
 * modes, and the data-channel features (reactions, captions). Media goes browser <-> LiveKit SFU, never through our API.
 * Components read live state from `room` on every render; `tick` changes whenever something in the room changes.
 */
export function useMeetingRoom() {
  const roomRef = useRef<Room | null>(null)
  const optsRef = useRef<ConnectOptions | null>(null)
  const intentional = useRef(false)
  const lowBw = useRef(false)
  const incomingOff = useRef(false)
  const frame = useRef<number | null>(null)
  const reactionId = useRef(0)
  const [phase, setPhase] = useState<RoomPhase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [lowBandwidth, setLowBandwidthState] = useState(false)
  const [incomingVideoOff, setIncomingVideoOffState] = useState(false)
  const [poorSince, setPoorSince] = useState<number | null>(null)
  const [reactions, setReactions] = useState<Reaction[]>([])
  const [captions, setCaptions] = useState<Caption[]>([])

  const pushReaction = useCallback((emoji: string, name: string) => {
    const id = ++reactionId.current
    setReactions((r) => [...r.slice(-12), { id, emoji: emoji.slice(0, 4), name, x: 10 + Math.round(Math.random() * 70) }])
    setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 2600)
  }, [])

  const bump = useCallback(() => {
    if (frame.current !== null) return             // at most one re-render per animation frame
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      setTick((t) => t + 1)
    })
  }, [])

  const applyRemoteVideoPrefs = useCallback((pub: RemoteTrackPublication) => {
    if (pub.source !== Track.Source.Camera) return
    pub.setVideoQuality(lowBw.current ? VideoQuality.LOW : VideoQuality.HIGH)
    pub.setEnabled(!incomingOff.current)
  }, [])

  const refreshRemoteVideo = useCallback((room: Room) => {
    room.remoteParticipants.forEach((p: RemoteParticipant) => {
      const pub = p.getTrackPublication(Track.Source.Camera)
      if (pub) applyRemoteVideoPrefs(pub)
    })
  }, [applyRemoteVideoPrefs])

  const connect = useCallback(async (o: ConnectOptions, attempt = 0): Promise<void> => {
    optsRef.current = o
    intentional.current = false
    setPhase(attempt === 0 ? 'connecting' : 'reconnecting')
    setError(null)
    const room = new Room({
      adaptiveStream: true,                         // only receive the resolution each tile actually displays
      dynacast: true,                               // stop sending layers nobody watches
      stopLocalTrackOnUnpublish: true,              // releases camera/microphone when tracks are turned off
      audioCaptureDefaults: { deviceId: o.audioDeviceId, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      videoCaptureDefaults: { deviceId: o.videoDeviceId, resolution: lowBw.current ? LOW_RES : NORMAL_RES },
      publishDefaults: { simulcast: true, dtx: true, red: true },
    })
    roomRef.current = room
    const current = () => roomRef.current === room   // ignore events from rooms we already replaced

    const rejoin = async (n: number) => {
      const opts = optsRef.current
      if (!opts || intentional.current || !current()) return
      setPhase('reconnecting')
      await new Promise((r) => setTimeout(r, 1000 * 2 ** n))      // 1 s, 2 s, 4 s
      if (intentional.current || !current()) return
      try {
        const fresh = await opts.refresh()
        const lp = room.localParticipant
        await connect({ ...opts, join: fresh, mic: lp.isMicrophoneEnabled, cam: lp.isCameraEnabled }, n + 1)
      } catch (e) {
        if (e instanceof ApiError && [403, 404, 409].includes(e.status)) {   // ended / removed / locked: retrying cannot help
          setPhase(e.code === 'removed' ? 'removed' : e.code === 'ended' ? 'ended' : 'failed')
          setError(e.message)
        } else if (n + 1 >= MAX_AUTO_REJOIN) {
          setPhase('lost')
        } else {
          void rejoin(n + 1)
        }
      }
    }

    room
      .on(RoomEvent.ParticipantConnected, bump)
      .on(RoomEvent.ParticipantDisconnected, bump)
      .on(RoomEvent.TrackMuted, bump)
      .on(RoomEvent.TrackUnmuted, bump)
      .on(RoomEvent.LocalTrackPublished, bump)
      .on(RoomEvent.LocalTrackUnpublished, bump)
      .on(RoomEvent.ActiveSpeakersChanged, bump)
      .on(RoomEvent.ParticipantMetadataChanged, bump)
      .on(RoomEvent.TrackSubscribed, (_t: unknown, pub: RemoteTrackPublication) => { applyRemoteVideoPrefs(pub); bump() })
      .on(RoomEvent.TrackUnsubscribed, bump)
      .on(RoomEvent.ConnectionQualityChanged, (q: ConnectionQuality, p: Participant) => {
        if (p.isLocal) setPoorSince((prev) => (q === ConnectionQuality.Poor || q === ConnectionQuality.Lost ? (prev ?? Date.now()) : null))
        bump()
      })
      .on(RoomEvent.Reconnecting, () => current() && setPhase('reconnecting'))
      .on(RoomEvent.Reconnected, () => { if (current()) { setPhase('connected'); bump() } })
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (!current() || intentional.current) return
        if (reason === DisconnectReason.PARTICIPANT_REMOVED) { setPhase('removed'); return }
        if (reason === DisconnectReason.ROOM_DELETED) { setPhase('ended'); return }
        if (reason === DisconnectReason.DUPLICATE_IDENTITY) { setPhase('failed'); setError('You joined this meeting from another tab or device, so this session was closed.'); return }
        void rejoin(0)
      })
      .on(RoomEvent.MediaDevicesError, (e: unknown) => setError(mediaErrorMessage(e)))
      .on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: Participant, _kind?: unknown, topic?: string) => {
        try {
          const msg = JSON.parse(dec.decode(payload)) as { emoji?: string; text?: string }
          const name = participant?.name || participant?.identity || 'Someone'
          if (topic === 'reaction' && msg.emoji) {
            pushReaction(String(msg.emoji), name)
          } else if (topic === 'caption' && msg.text && participant) {
            setCaptions((c) => [...c.filter((x) => x.identity !== participant.identity), { identity: participant.identity, name, text: String(msg.text).slice(0, 300), at: Date.now() }])
          }
        } catch { /* ignore malformed data packets */ }
      })

    try {
      await room.connect(o.join.url, o.join.token, { autoSubscribe: true })
      if (!current()) return
      await room.startAudio().catch(() => undefined)
      setPhase('connected')
      bump()
      const issues: string[] = []
      if (o.mic) await room.localParticipant.setMicrophoneEnabled(true).catch((e: unknown) => { issues.push(mediaErrorMessage(e)) })
      if (o.cam) await room.localParticipant.setCameraEnabled(true, { resolution: lowBw.current ? LOW_RES : NORMAL_RES }).catch((e: unknown) => { issues.push(mediaErrorMessage(e)) })
      if (issues.length) setError(`${issues[0]} You are connected and can still listen.`)
      refreshRemoteVideo(room)
    } catch {
      if (!current()) return
      if (attempt > 0) throw new Error('reconnect failed')
      setPhase('failed')
      setError('Could not connect to the meeting server. Check your connection and try again.')
      void room.disconnect()
    }
  }, [applyRemoteVideoPrefs, bump, pushReaction, refreshRemoteVideo])

  const leave = useCallback(async () => {
    intentional.current = true
    const room = roomRef.current
    roomRef.current = null
    optsRef.current = null
    if (room) await room.disconnect(true)              // stops camera, microphone and screen tracks and releases devices
    setPhase('idle')
    setReactions([])
    setCaptions([])
  }, [])

  useEffect(() => () => {
    intentional.current = true
    const room = roomRef.current
    roomRef.current = null
    if (room) void room.disconnect(true)               // component unmount (e.g. navigation) must free the camera/mic
    if (frame.current !== null) cancelAnimationFrame(frame.current)
  }, [])

  const room = roomRef.current
  const local = room?.localParticipant

  return {
    room, local, phase, error, tick, lowBandwidth, incomingVideoOff, poorSince, reactions, captions,
    clearError: () => setError(null),
    connect, leave,
    toggleMic: async () => { if (local) await local.setMicrophoneEnabled(!local.isMicrophoneEnabled); bump() },
    toggleCam: async () => { if (local) await local.setCameraEnabled(!local.isCameraEnabled, { resolution: lowBw.current ? LOW_RES : NORMAL_RES }); bump() },
    toggleShare: async () => { if (local) await local.setScreenShareEnabled(!local.isScreenShareEnabled, { audio: true }); bump() },
    setLowBandwidth: async (on: boolean) => {
      lowBw.current = on
      setLowBandwidthState(on)
      if (room) {
        refreshRemoteVideo(room)
        if (room.localParticipant.isCameraEnabled) {   // restart the camera at the new resolution/frame rate
          await room.localParticipant.setCameraEnabled(false)
          await room.localParticipant.setCameraEnabled(true, { resolution: on ? LOW_RES : NORMAL_RES })
        }
      }
    },
    setIncomingVideoOff: (off: boolean) => {
      incomingOff.current = off
      setIncomingVideoOffState(off)
      if (room) refreshRemoteVideo(room)
      bump()
    },
    /** Audio-only fallback: stop sending and receiving video, keep audio. */
    audioOnly: async () => {
      lowBw.current = true
      incomingOff.current = true
      setLowBandwidthState(true)
      setIncomingVideoOffState(true)
      if (room) {
        refreshRemoteVideo(room)
        if (room.localParticipant.isCameraEnabled) await room.localParticipant.setCameraEnabled(false)
      }
      setPoorSince(null)
      bump()
    },
    switchDevice: async (kind: MediaDeviceKind, id: string) => { if (room) await room.switchActiveDevice(kind, id) },
    sendData: async (topic: 'reaction' | 'caption', payload: { emoji?: string; text?: string }) => {
      if (topic === 'reaction' && payload.emoji) pushReaction(payload.emoji, 'You')
      if (local) await local.publishData(enc.encode(JSON.stringify(payload)), { reliable: topic === 'reaction', topic })
    },
  }
}
