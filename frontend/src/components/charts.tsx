import { Card } from '@/components/ui/primitives'

export function Stat({ title, value, hint }: { title: string; value: string | number; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{value}</p>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </Card>
  )
}

export interface Bar {
  label: string
  value: number
}

/** Vertical bar chart / histogram drawn from real data (SVG, no external library). */
export function BarChart({ title, data, hint }: { title: string; data: Bar[]; hint?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  const total = data.reduce((s, d) => s + d.value, 0)
  const W = 40
  const H = 120
  return (
    <Card className="p-4">
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {total === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No data yet</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <svg role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}`).join(', ')}`} width={Math.max(data.length * W, 200)} height={H + 36}>
            {data.map((d, i) => {
              const h = Math.round((d.value / max) * H)
              return (
                <g key={d.label} transform={`translate(${i * W},0)`}>
                  <rect x={6} y={H - h + 14} width={W - 12} height={h} rx={3} className="fill-primary" />
                  <text x={W / 2} y={H - h + 10} textAnchor="middle" className="fill-slate-600 text-[10px] dark:fill-slate-300">{d.value}</text>
                  <text x={W / 2} y={H + 28} textAnchor="middle" className="fill-slate-500 text-[9px] dark:fill-slate-400">{d.label}</text>
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </Card>
  )
}

/** Horizontal bars for category breakdowns (status, domain, workload). */
export function HBars({ title, data, hint }: { title: string; data: Bar[]; hint?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <Card className="p-4">
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {data.length === 0 || data.every((d) => d.value === 0) ? (
        <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">No data yet</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {data.map((d) => (
            <li key={d.label} className="text-xs">
              <div className="mb-0.5 flex justify-between text-slate-600 dark:text-slate-300"><span>{d.label}</span><span>{d.value}</span></div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800"><div className="h-2 rounded-full bg-primary" style={{ width: `${(d.value / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
