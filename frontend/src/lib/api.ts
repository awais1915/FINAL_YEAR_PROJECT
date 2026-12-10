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
  /** Machine-readable reason when the server sends {code, message} (e.g. meeting join: not_started, locked, ended). */
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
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
  if (detail && typeof detail === 'object' && 'message' in detail) return String((detail as { message: unknown }).message)
  return 'Request failed'
}

function codeOf(detail: unknown): string | undefined {
  return detail && typeof detail === 'object' && 'code' in detail ? String((detail as { code: unknown }).code) : undefined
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
    throw new ApiError(res.status, describeDetail(detail), codeOf(detail))
  }
  return res.json() as Promise<T>
}

/** Authenticated file download (the token is sent in a header, never in the URL). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const token = tokenStore.get()
  const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) throw new ApiError(res.status, res.status === 404 ? 'File not available' : 'Download failed')
  // Prefer the server's name (it knows the batch/section/meeting); fall back to the caller's name.
  const fromServer = /filename="?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') ?? '')?.[1]
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = fromServer && fromServer !== 'export.csv' ? fromServer : filename
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Real HTTP multipart upload with byte-level transfer progress via XMLHttpRequest.
 * Never reports 100% completion until the server confirms a 2xx response.
 */
export function uploadWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress?: (percent: number, loaded: number, total: number) => void,
  method: 'POST' | 'PUT' = 'POST',
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, `${API_BASE}${path}`, true)
    const token = tokenStore.get()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)

    xhr.upload.onprogress = (ev: ProgressEvent) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        // Cap at 95% while awaiting server validation/confirmation
        const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 95))
        onProgress(pct, ev.loaded, ev.total)
      }
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100, 1, 1)
        try {
          resolve(JSON.parse(xhr.responseText || '{}') as T)
        } catch {
          resolve({} as T)
        }
        return
      }
      if (xhr.status === 401 && token && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/demo-login')) {
        tokenStore.clear()
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      }
      let detail: unknown = xhr.statusText || 'Upload failed'
      try {
        const parsed = JSON.parse(xhr.responseText)
        detail = parsed?.detail?.message ?? parsed?.detail ?? detail
      } catch {
        /* non-JSON error */
      }
      reject(new ApiError(xhr.status, describeDetail(detail)))
    }

    xhr.onerror = () => {
      reject(new ApiError(0, 'Network error or interrupted upload. Please check your connection and retry.'))
    }

    xhr.onabort = () => {
      reject(new ApiError(0, 'Upload was cancelled.'))
    }

    xhr.send(formData)
  })
}


/** Fire-and-forget POST that survives tab close (used so leaving a meeting is recorded even if the tab is closed). */
export function postKeepalive(path: string): void {
  const token = tokenStore.get()
  void fetch(`${API_BASE}${path}`, { method: 'POST', keepalive: true, headers: token ? { Authorization: `Bearer ${token}` } : {} }).catch(() => undefined)
}
