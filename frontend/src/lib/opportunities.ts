export type WorkMode = 'onsite' | 'remote' | 'hybrid' | 'unknown'

export interface Opportunity {
  id: number
  title: string
  description: string | null
  required_skills: string[]
  preferred_skills: string[]
  domain: string | null
  work_mode: WorkMode
  duration_weeks: number | null
  location: string | null
  stipend: string | null
  application_deadline: string | null
  application_method: 'internal' | 'external'
  application_url: string | null
  status: string
  source_name: string
  duration_status?: 'verified' | 'unverified'
  duration_basis?: string | null
  duration_source?: string | null
  eligibility_status?: 'confirmed' | 'unconfirmed' | 'unknown' | 'not_eligible'
  eligibility_note?: string | null
  needs_duration_verification?: boolean
  needs_eligibility_check?: boolean
  review_flags?: string[]
  attribution?: string | null
  source_url?: string | null
  last_verified_at?: string | null
  organisation: {
    id: number
    name: string
    city: string | null
    industry: string | null
    website_url: string | null
    logo_url?: string | null
    verified: boolean
  }
}

export interface Page<T> {
  total: number
  page: number
  size: number
  items: T[]
}

export const MODE_LABEL: Record<WorkMode, string> = { onsite: 'On-site', remote: 'Remote', hybrid: 'Hybrid', unknown: 'Mode not stated' }

export function resolveOrgLogoUrl(org: Opportunity['organisation']): string | null {
  if (org.logo_url && org.logo_url.trim()) return org.logo_url.trim()
  if (org.website_url && org.website_url.trim()) {
    try {
      const u = new URL(org.website_url.trim())
      if (u.hostname && !u.hostname.endsWith('.example') && !u.hostname.endsWith('.local') && !u.hostname.endsWith('.test') && !u.hostname.endsWith('.org')) {
        return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=128`
      }
    } catch {
      return null
    }
  }
  return null
}

export function orgInitials(name: string): string {
  const words = (name || '')
    .replace(/\b(pvt|private|ltd|limited|llc|inc|corp|corporation|co|company|smc|plc)\b\.?/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase()
  if (words.length === 1 && words[0].length >= 2) return words[0].slice(0, 2).toUpperCase()
  return (name || 'OR').slice(0, 2).toUpperCase()
}
