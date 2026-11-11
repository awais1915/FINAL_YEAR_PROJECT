import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/primitives'
import { label, STATUS_TONE } from '@/lib/format'
import type { FlashState } from '@/lib/useFlash'

export function PageHeader({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
          {icon}
          {title}
        </h1>
        {hint && <p className="text-sm text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

export function Flash({ flash }: { flash: FlashState }) {
  if (!flash.msg) return null
  return (
    <p
      role={flash.msg.ok ? 'status' : 'alert'}
      className={`rounded-md px-3 py-2 text-sm ${flash.msg.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'}`}
    >
      {flash.msg.text}
    </p>
  )
}

export function Pill({ value }: { value: string | null | undefined }) {
  const v = value ?? ''
  return <Badge className={STATUS_TONE[v] ?? ''}>{label(v)}</Badge>
}

export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400">
      <span>{total} records</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span>Page {page} of {pages}</span>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  )
}

export const selectCls = 'h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800'
export const areaCls = 'mt-1 w-full rounded-md border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800'
