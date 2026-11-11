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

export const MODE_LABEL: Record<WorkMode, string> = { onsite: 'On-site', remote: 'Virtual', hybrid: 'Hybrid', unknown: 'Mode not stated' }
