/**
 * Read an initial filter value from the current URL (e.g. `?status=offer_uploaded`).
 * Dashboard cards link to module pages with these parameters so the page opens already filtered.
 * Only whitelisted values are accepted; anything else falls back to the page's normal default.
 */
export function initialParam<T extends string>(key: string, fallback: NoInfer<T>, allowed?: readonly T[]): T {
  if (typeof window === 'undefined') return fallback
  const v = new URLSearchParams(window.location.search).get(key)
  if (v === null) return fallback
  if (allowed && !allowed.includes(v as T)) return fallback
  return v as T
}

/** True when a boolean flag such as `?schedule=1` is present. */
export function hasFlag(key: string): boolean {
  if (typeof window === 'undefined') return false
  const v = new URLSearchParams(window.location.search).get(key)
  return v === '1' || v === 'true'
}
