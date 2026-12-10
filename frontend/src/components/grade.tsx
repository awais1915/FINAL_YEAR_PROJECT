import { cn } from '@/lib/utils'

/** Letter grade as returned by the API (CUST absolute grading scale); the backend is the only place grades are computed. */
export interface Grade { letter: string; points: number; standing: string; marks: string }
export interface GradeBand { marks: string; min: number; letter: string; points: number; standing: string; group_standing: string }

/** Colour per letter: green for A, teal/blue for the B group, amber/orange for C, orange-red for D, red for F. */
export const GRADE_STYLE: Record<string, { solid: string; soft: string; text: string; stroke: string }> = {
  A: { solid: 'bg-emerald-600 text-white', soft: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900', text: 'text-emerald-600 dark:text-emerald-400', stroke: '#059669' },
  'A-': { solid: 'bg-green-500 text-white', soft: 'bg-green-50 text-green-800 ring-green-200 dark:bg-green-950/40 dark:text-green-300 dark:ring-green-900', text: 'text-green-600 dark:text-green-400', stroke: '#22c55e' },
  'B+': { solid: 'bg-teal-600 text-white', soft: 'bg-teal-50 text-teal-800 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-900', text: 'text-teal-600 dark:text-teal-400', stroke: '#0d9488' },
  B: { solid: 'bg-sky-600 text-white', soft: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900', text: 'text-sky-600 dark:text-sky-400', stroke: '#0284c7' },
  'B-': { solid: 'bg-blue-500 text-white', soft: 'bg-blue-50 text-blue-800 ring-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:ring-blue-900', text: 'text-blue-600 dark:text-blue-400', stroke: '#3b82f6' },
  'C+': { solid: 'bg-yellow-500 text-yellow-950', soft: 'bg-yellow-50 text-yellow-800 ring-yellow-200 dark:bg-yellow-950/40 dark:text-yellow-300 dark:ring-yellow-900', text: 'text-yellow-600 dark:text-yellow-400', stroke: '#eab308' },
  C: { solid: 'bg-amber-500 text-amber-950', soft: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900', text: 'text-amber-600 dark:text-amber-400', stroke: '#f59e0b' },
  'C-': { solid: 'bg-orange-400 text-orange-950', soft: 'bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900', text: 'text-orange-500 dark:text-orange-400', stroke: '#fb923c' },
  'D+': { solid: 'bg-orange-600 text-white', soft: 'bg-orange-100 text-orange-900 ring-orange-300 dark:bg-orange-950/50 dark:text-orange-300 dark:ring-orange-900', text: 'text-orange-600 dark:text-orange-400', stroke: '#ea580c' },
  D: { solid: 'bg-red-400 text-white', soft: 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900', text: 'text-red-500 dark:text-red-400', stroke: '#f87171' },
  F: { solid: 'bg-red-700 text-white', soft: 'bg-red-100 text-red-900 ring-red-300 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-900', text: 'text-red-700 dark:text-red-400', stroke: '#b91c1c' },
}
const style = (letter: string) => GRADE_STYLE[letter] ?? GRADE_STYLE.F

/** Small letter pill, e.g. in tables and panels. */
export function GradePill({ grade, provisional = false, className }: { grade: Grade; provisional?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1', style(grade.letter).soft, className)}
      title={`${grade.marks} · ${grade.points.toFixed(2)} grade points${grade.standing ? ` · ${grade.standing}` : ''}`}>
      <span className="text-sm">{grade.letter}</span>
      <span className="font-medium opacity-80">{provisional ? 'Provisional' : grade.points.toFixed(2)}</span>
    </span>
  )
}

/** Large circular grade badge with the percentage drawn as a ring. */
export function GradeBadge({ grade, percent, size = 132 }: { grade: Grade; percent: number; size?: number }) {
  const r = 52
  const c = 2 * Math.PI * r
  const s = style(grade.letter)
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} className="-rotate-90" role="img" aria-label={`Grade ${grade.letter}, ${percent}%`}>
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="9" stroke="currentColor" className="text-slate-100 dark:text-slate-800" />
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="9" strokeLinecap="round" stroke={s.stroke}
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(100, percent)) / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('text-4xl font-extrabold leading-none tracking-tight', s.text)}>{grade.letter}</span>
        <span className="mt-1 text-xs font-medium tabular-nums text-slate-500">{percent}%</span>
      </div>
    </div>
  )
}

/** The CUST grading table with the current letter highlighted. */
export function GradeScale({ scale, current }: { scale: GradeBand[]; current?: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/60">
          <tr><th className="px-3 py-2 font-medium">Marks</th><th className="px-3 py-2 font-medium">Grade</th><th className="px-3 py-2 text-right font-medium">Points</th><th className="hidden px-3 py-2 font-medium sm:table-cell">Standing</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {scale.map((b) => {
            const on = b.letter === current
            return (
              <tr key={b.letter} className={cn(on && 'bg-slate-50 font-semibold dark:bg-slate-800/50')} aria-current={on ? 'true' : undefined}>
                <td className="px-3 py-1.5 tabular-nums text-slate-600 dark:text-slate-300">{b.marks}</td>
                <td className="px-3 py-1.5"><span className={cn('inline-flex h-6 min-w-[2rem] items-center justify-center rounded-md px-1.5 text-xs font-bold', style(b.letter).solid, !on && current && 'opacity-60')}>{b.letter}</span></td>
                <td className="px-3 py-1.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{b.points.toFixed(2)}</td>
                <td className="hidden px-3 py-1.5 text-slate-500 sm:table-cell">{b.standing || '—'}{on && <span className="ml-2 text-primary dark:text-blue-400">← your grade</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
