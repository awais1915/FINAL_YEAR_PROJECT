export interface MeetingItem {
  id: number
  title: string
  kind: string
  agenda: string | null
  scheduled_at: string
  duration_min: number
  status: 'scheduled' | 'live' | 'ended' | 'cancelled' | 'completed'
  waiting_room: boolean
  locked: boolean
  allow_screen_share: boolean
  allow_chat: boolean
  started_at: string | null
  ended_at: string | null
  duration_seconds?: number
  is_host: boolean
  my_status: string | null
  minutes: string | null
  provider: string
  legacy_link: string | null
  host?: { id: number; name: string } | null
  participant_count?: number
  action_items?: { id: number; text: string; due_date: string | null; done: boolean }[]
  // Coordinator oversight fields (only returned to the Coordinator)
  supervisor?: { id: number; name: string } | null
  sections?: string[]
  section_ids?: number[]
  invited_count?: number
  in_room_count?: number
}

export interface JoinAllowed {
  status: 'allowed'
  token: string
  url: string
  room: string
  identity: string
  is_host: boolean
  role?: 'coordinator'
  permissions: { screen_share: boolean; chat: boolean }
  token_expires_in: number
}
export interface JoinWaiting { status: 'waiting'; message: string }
export type JoinResult = JoinAllowed | JoinWaiting

export interface ParticipantRow {
  user_id: number
  identity: string
  name: string
  role: 'host' | 'participant' | 'observer'
  status: string
  hand_raised: boolean
  in_room: boolean
}

export interface ChatItem {
  id: number
  kind: 'chat' | 'system'
  body: string
  created_at: string
  sender: { id: number; name: string; identity: string } | null
}

export const MEETING_KIND: Record<string, string> = { introductory: 'Introductory', followup: 'Follow-up', visit: 'Site visit' }

export function isOver(m: Pick<MeetingItem, 'status'>): boolean {
  return m.status === 'ended' || m.status === 'cancelled' || m.status === 'completed'
}

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

/** Human explanation for a failed camera/microphone request (permission denied, no device, device busy...). */
export function mediaErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Permission was denied. Allow camera and microphone for this site in your browser settings, then try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera or microphone was found on this device.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera or microphone is being used by another application.'
  return 'The camera or microphone could not be started.'
}

export interface DeviceOption { value: string; label: string }

/** Clean device list for a <select>. Chrome/Edge (especially on Windows) add two pseudo-devices, `default`
 *  ("Default - Microphone (Realtek…)") and `communications` ("Communications - …"), that duplicate a real device.
 *  We show ONE "System default (…)" entry (value '') followed by each real device once, with readable names. */
export function deviceOptions(devs: MediaDeviceInfo[], kind: MediaDeviceKind, noun: string): DeviceOption[] {
  const ofKind = devs.filter((d) => d.kind === kind)
  const sysDefault = ofKind.find((d) => d.deviceId === 'default')
  const real = ofKind.filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
  const seen = new Set<string>()
  const out: DeviceOption[] = []
  const defName = sysDefault?.label.replace(/^Default\s*-\s*/i, '').trim()
  out.push({ value: '', label: defName ? `System default (${shortDeviceName(defName)})` : 'System default' })
  real.forEach((d, i) => {
    if (seen.has(d.deviceId)) return
    seen.add(d.deviceId)
    out.push({ value: d.deviceId, label: d.label ? shortDeviceName(d.label) : `${noun} ${i + 1}` })
  })
  return out
}

/** "Microphone Array (Realtek(R) Audio) (0bda:4c0c)" -> "Microphone Array (Realtek(R) Audio)": drop USB vendor:product ids. */
export function shortDeviceName(label: string): string {
  return label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim() || label
}

/** Speaker choice works only where the browser supports HTMLMediaElement.setSinkId (Chrome, Edge; not Safari/older Firefox). */
export const canPickSpeaker = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype

/** Dark select styling that also makes the native dropdown list dark and readable (Windows Chrome draws options
 *  with the page colours; white text on the default white list was invisible). */
export const DARK_SELECT = 'h-10 w-full cursor-pointer rounded-xl border border-white/15 bg-[#151b2b] px-3 text-sm text-white outline-none [color-scheme:dark] hover:border-white/30 focus:border-blue-500 disabled:cursor-not-allowed disabled:opacity-60'
export const DARK_OPTION = 'bg-[#151b2b] text-white'
