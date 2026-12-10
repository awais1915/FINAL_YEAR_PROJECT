import { useEffect, useState } from 'react'
import { tokenStore } from '@/lib/api'
import { cn } from '@/lib/utils'

/** Fired after a student uploads/removes their photo so every avatar on screen refreshes. */
export const PHOTO_CHANGED_EVENT = 'ips:photo-changed'

export function initials(name: string): string {
  return (
    name
      .replace(/\(.*?\)/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '?'
  )
}

/**
 * Loads a student's profile photo through the authorised endpoint (Bearer token, not a public URL)
 * and returns an object URL, or null when there is no photo / no access.
 */
export function useStudentPhoto(studentId: number | null | undefined, enabled = true): string | null {
  const [url, setUrl] = useState<string | null>(null)
  const [ver, setVer] = useState(0)

  useEffect(() => {
    const bump = () => setVer((v) => v + 1)
    window.addEventListener(PHOTO_CHANGED_EVENT, bump)
    return () => window.removeEventListener(PHOTO_CHANGED_EVENT, bump)
  }, [])

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    if (!studentId || !enabled) {
      queueMicrotask(() => active && setUrl(null))
      return () => {
        active = false
      }
    }
    const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
    const token = tokenStore.get()
    fetch(`${base}/api/students/${studentId}/photo?v=${ver}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('no photo'))))
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (active) setUrl(null)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [studentId, enabled, ver])

  return url
}

/** Round avatar: real photo when available, otherwise professional initials. */
export function Avatar({
  name,
  src,
  size = 32,
  className,
}: {
  name: string
  src?: string | null
  size?: number
  className?: string
}) {
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) }
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        style={style}
        className={cn('shrink-0 rounded-full object-cover ring-2 ring-white dark:ring-slate-800', className)}
      />
    )
  }
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-primary font-bold text-white ring-2 ring-white dark:ring-slate-800',
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}

/** Student avatar that fetches the photo itself. */
export function StudentAvatar({
  studentId,
  name,
  hasPhoto = true,
  size = 32,
  className,
}: {
  studentId: number
  name: string
  hasPhoto?: boolean
  size?: number
  className?: string
}) {
  const src = useStudentPhoto(studentId, hasPhoto)
  return <Avatar name={name} src={src} size={size} className={className} />
}
