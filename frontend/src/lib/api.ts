export type Role = 'student' | 'supervisor' | 'coordinator'

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
}

const TOKEN_KEY = 'ips_token'

export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t: string) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
}

/** Fired when the server rejects the session (expired/invalid token) so the UI can return to login. */
export const SESSION_EXPIRED_EVENT = 'ips:session-expired'

// Relative in dev (Vite proxy); absolute backend URL in hosted builds via VITE_API_URL.
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** FastAPI returns a string, or a list of {loc, msg} for validation errors. */
function describeDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const parts = detail.map((d) => {
      const item = d as { loc?: unknown[]; msg?: string }
      const field = Array.isArray(item.loc) ? String(item.loc[item.loc.length - 1]) : ''
      return field && item.msg ? `${field}: ${item.msg}` : (item.msg ?? '')
    })
    return parts.filter(Boolean).join('; ') || 'Please check the form and try again.'
  }
  return 'Request failed'
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const token = tokenStore.get()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(API_BASE + path, { ...init, headers })
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/demo-login')) {
      tokenStore.clear()
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    }
    let detail: unknown = res.statusText
    try {
      detail = (await res.json()).detail ?? detail
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, describeDetail(detail))
  }
  return res.json() as Promise<T>
}

/** Authenticated file download (the token is sent in a header, never in the URL). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const token = tokenStore.get()
  const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) throw new ApiError(res.status, res.status === 404 ? 'File not available' : 'Download failed')
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
