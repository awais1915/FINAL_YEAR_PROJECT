import type { ReactNode } from 'react'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/primitives'
import { label, STATUS_TONE } from '@/lib/format'
import type { FlashState } from '@/lib/useFlash'

export function PageHeader({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
      <div>
        <h1 className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
          {icon}
          <span>{title}</span>
        </h1>
        {hint && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

export function Flash({ flash }: { flash: FlashState }) {
  if (!flash.msg) return null
  const isOk = flash.msg.ok
  return (
    <div
      role={isOk ? 'status' : 'alert'}
      className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm shadow-2xs ${
        isOk
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
          : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300'
      }`}
    >
      <div className="flex items-center gap-2">
        {isOk ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertCircle size={16} className="shrink-0" />}
        <span>{flash.msg.text}</span>
      </div>
      <button
        type="button"
        onClick={flash.clear}
        aria-label="Dismiss notification"
        className="rounded p-0.5 opacity-70 hover:opacity-100"
      >
        <X size={15} />
      </button>
    </div>
  )
}

export function Pill({ value }: { value: string | null | undefined }) {
  const v = value ?? ''
  return <Badge className={`capitalize ${STATUS_TONE[v] ?? ''}`}>{label(v)}</Badge>
}

export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400">
      <span>{total} records</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span>
          Page {page} of {pages}
        </span>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}

export const selectCls =
  'h-10 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
export const areaCls =
  'mt-1 w-full rounded-md border border-slate-300 bg-white p-3 text-sm text-slate-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
