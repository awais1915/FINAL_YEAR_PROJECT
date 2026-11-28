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
}

export interface JoinAllowed {
  status: 'allowed'
  token: string
  url: string
  room: string
  identity: string
  is_host: boolean
  permissions: { screen_share: boolean; chat: boolean }
  token_expires_in: number
}
export interface JoinWaiting { status: 'waiting'; message: string }
export type JoinResult = JoinAllowed | JoinWaiting

export interface ParticipantRow {
  user_id: number
  identity: string
  name: string
  role: 'host' | 'participant'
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
