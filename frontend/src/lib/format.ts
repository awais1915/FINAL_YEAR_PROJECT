export function fmtDate(v: string | null | undefined): string {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function fmtDateTime(v: string | null | undefined): string {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export const label = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ') : '—')

/** Value for <input type="datetime-local"> -> ISO string with the browser's UTC offset (backend requires a time zone). */
export function localToIso(v: string): string {
  return new Date(v).toISOString()
}

export const STATUS_TONE: Record<string, string> = {
  submitted: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  under_review: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  forwarded: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  shortlisted: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
  interview_scheduled: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
  offer_received: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  offer_accepted: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  verified: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  officially_approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  reviewed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  completed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  resolved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  cancelled: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  offer_declined: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  returned: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  offer_uploaded: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  pending_verification: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  overdue: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  never_met: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  open: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
}
