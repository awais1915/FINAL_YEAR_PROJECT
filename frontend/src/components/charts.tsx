import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/primitives'

/** Card frame for a chart; `bare` renders the chart without its own card (when embedded in a dashboard panel). */
function Shell({ title, hint, bare, children }: { title: string; hint?: string; bare?: boolean; children: ReactNode }) {
  if (bare) return <div aria-label={title}>{hint && <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}{children}</div>
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        {hint && <span className="text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </div>
      {children}
    </Card>
  )
}

/** Coordinated chart colours: blue, green, purple, orange, teal, pink. */
export const PALETTE = ['#2563eb', '#10b981', '#8b5cf6', '#f97316', '#14b8a6', '#ec4899']

export function Stat({
  title,
  value,
  hint,
  icon,
  tone = 'blue',
}: {
  title: string
  value: string | number
  hint?: string
  icon?: ReactNode
  tone?: 'blue' | 'green' | 'amber' | 'purple' | 'rose'
}) {
  const iconTone = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
    green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    purple: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
  }[tone]

  return (
    <Card className="flex items-start gap-3.5 p-4">
      {icon && (
        <span className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${iconTone}`}>
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{title}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{value}</p>
        {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
    </Card>
  )
}

export interface Bar {
  label: string
  value: number
}

/** Vertical bar chart / histogram drawn from real data (SVG, responsive). */
export function BarChart({
  title,
  data,
  hint,
  color,
  bare,
  emptyText = 'No activity recorded yet',
}: {
  title: string
  data: Bar[]
  hint?: string
  /** One colour for every bar (histograms). Without it each bar takes the next palette colour. */
  color?: string
  bare?: boolean
  emptyText?: string
}) {
  const max = Math.max(1, ...data.map((d) => d.value))
  const total = data.reduce((s, d) => s + d.value, 0)
  const W = 48
  const H = 130
  return (
    <Shell title={title} hint={hint} bare={bare}>
      {total === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">{emptyText}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <svg
            role="img"
            aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}`).join(', ')}`}
            width={Math.max(data.length * W, 240)}
            height={H + 40}
            className="w-full max-w-full"
            viewBox={`0 0 ${Math.max(data.length * W, 240)} ${H + 40}`}
          >
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <line
                key={f}
                x1={0}
                x2={Math.max(data.length * W, 240)}
                y1={H - Math.round(f * H) + 14}
                y2={H - Math.round(f * H) + 14}
                stroke="currentColor"
                strokeDasharray="3 3"
                className="text-slate-200 dark:text-slate-800"
              />
            ))}
            {data.map((d, i) => {
              const h = Math.max(d.value > 0 ? 4 : 0, Math.round((d.value / max) * H))
              return (
                <g key={d.label} transform={`translate(${i * W},0)`}>
                  {color && d.value === 0 && (
                    <rect x={10} y={H + 10} width={W - 20} height={4} rx={2} className="fill-slate-200 dark:fill-slate-700" />
                  )}
                  <rect
                    x={10}
                    y={H - h + 14}
                    width={W - 20}
                    height={h}
                    rx={4}
                    className="ips-grow-y cursor-default transition-opacity hover:opacity-80"
                    style={{ fill: color ?? PALETTE[i % PALETTE.length], animationDelay: `${i * 45}ms` }}
                  >
                    <title>{`${d.label}: ${d.value}`}</title>
                  </rect>
                  <text
                    x={W / 2}
                    y={H - h + 9}
                    textAnchor="middle"
                    className="fill-slate-700 text-[10px] font-medium dark:fill-slate-300"
                  >
                    {d.value}
                  </text>
                  <text
                    x={W / 2}
                    y={H + 30}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] dark:fill-slate-400"
                  >
                    {d.label}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </Shell>
  )
}

/** Responsive SVG Line Chart for progress trends over time (real backend series). */
export function LineChart({
  title,
  data,
  hint,
  unit = '',
}: {
  title: string
  data: Bar[]
  hint?: string
  unit?: string
}) {
  const max = Math.max(10, ...data.map((d) => d.value))
  const total = data.reduce((s, d) => s + d.value, 0)
  const width = 460
  const height = 160
  const padX = 32
  const padY = 22
  const plotW = width - padX * 2
  const plotH = height - padY * 2

  const pts = data.map((d, i) => {
    const x = padX + (data.length <= 1 ? plotW / 2 : (i / (data.length - 1)) * plotW)
    const y = padY + plotH - (d.value / max) * plotH
    return { x, y, label: d.label, value: d.value }
  })

  const polyline = pts.map((p) => `${p.x},${p.y}`).join(' ')
  const area =
    pts.length > 0
      ? `${pts[0].x},${padY + plotH} ${polyline} ${pts[pts.length - 1].x},${padY + plotH}`
      : ''

  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        {hint && <span className="text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </div>
      {data.length === 0 || total === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No logged weekly progress yet. Submit weekly logs to track your trend.
        </p>
      ) : (
        <div className="mt-3">
          <svg
            role="img"
            aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}${unit}`).join(', ')}`}
            viewBox={`0 0 ${width} ${height}`}
            className="h-44 w-full"
          >
            {[0, 0.5, 1].map((f) => {
              const y = padY + plotH - f * plotH
              return (
                <g key={f}>
                  <line
                    x1={padX}
                    x2={width - padX}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    className="text-slate-200 dark:text-slate-800"
                  />
                  <text
                    x={padX - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[9px]"
                  >
                    {Math.round(f * max)}
                  </text>
                </g>
              )
            })}
            {pts.length > 1 && <polygon points={area} className="fill-blue-500/10 dark:fill-blue-400/10" />}
            {pts.length > 1 && (
              <polyline
                fill="none"
                stroke="#1d4ed8"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polyline}
              />
            )}
            {pts.map((p) => (
              <g key={p.label}>
                <circle cx={p.x} cy={p.y} r={4} className="fill-primary stroke-white stroke-2 dark:stroke-slate-900" />
                <text x={p.x} y={p.y - 8} textAnchor="middle" className="fill-slate-700 text-[9px] font-semibold dark:fill-slate-200">
                  {p.value}
                  {unit}
                </text>
                <text x={p.x} y={height - 4} textAnchor="middle" className="fill-slate-500 text-[9px] dark:fill-slate-400">
                  {p.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
    </Card>
  )
}

/** Responsive SVG Donut Chart for application / placement status breakdown. */
export function DonutChart({
  title,
  data,
  hint,
  bare,
  centerLabel = 'Total',
  showPercent,
}: {
  title: string
  /** `to` makes a legend row a link to the matching filtered list. */
  data: { label: string; value: number; color?: string; to?: string }[]
  hint?: string
  bare?: boolean
  centerLabel?: string
  showPercent?: boolean
}) {
  const total = data.reduce((s, d) => s + d.value, 0)
  const palette = PALETTE
  const R = 42
  const C = 2 * Math.PI * R

  const filtered = data.filter((d) => d.value > 0)
  const segments = filtered.map((d, i) => {
    const prevSum = filtered.slice(0, i).reduce((s, x) => s + x.value, 0)
    const offset = total > 0 ? (prevSum / total) * C : 0
    const len = total > 0 ? (d.value / total) * C : 0
    return {
      label: d.label,
      value: d.value,
      color: d.color ?? palette[i % palette.length],
      dashArray: `${len} ${C - len}`,
      dashOffset: -offset,
    }
  })

  return (
    <Shell title={title} hint={hint} bare={bare}>
      {total === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">No records yet</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-around gap-x-6 gap-y-4">
          <div className={bare ? 'relative h-36 w-36' : 'relative h-28 w-28'}>
            <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
              <circle cx="50" cy="50" r={R} fill="none" stroke="currentColor" strokeWidth="12" className="text-slate-100 dark:text-slate-800" />
              {segments.map((s) => (
                <circle
                  key={s.label}
                  cx="50"
                  cy="50"
                  r={R}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="12"
                  strokeDasharray={s.dashArray}
                  strokeDashoffset={s.dashOffset}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-lg font-bold text-slate-900 dark:text-slate-100">{total}</span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">{centerLabel}</span>
            </div>
          </div>
          <ul className={bare ? 'min-w-[12rem] flex-1 space-y-1 text-sm' : 'space-y-1.5 text-xs'}>
            {data.map((d, i) => {
              const row = (
                <>
                  <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: d.color ?? palette[i % palette.length] }}
                    />
                    {d.label}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{d.value}</span>
                    {showPercent && (
                      <span className="w-12 rounded-full bg-slate-100 py-0.5 text-center text-[11px] font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {total > 0 ? Math.round((d.value / total) * 100) : 0}%
                      </span>
                    )}
                  </span>
                </>
              )
              return (
                <li key={d.label}>
                  {d.to ? (
                    <Link
                      to={d.to}
                      className="-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-1 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      aria-label={`${d.label}: ${d.value}. Open list`}
                    >
                      {row}
                    </Link>
                  ) : (
                    <div className={bare ? 'flex items-center justify-between gap-4 py-1' : 'flex items-center justify-between gap-4'}>{row}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Shell>
  )
}

/** Horizontal bars for category breakdowns (status, domain, workload). */
export function HBars({
  title,
  data,
  hint,
  bare,
  colors,
  suffix = '',
  emptyText = 'No data yet',
}: {
  title: string
  data: Bar[]
  hint?: string
  bare?: boolean
  /** Per-row colours (e.g. semantic funnel stages); falls back to the palette. */
  colors?: string[]
  suffix?: string
  emptyText?: string
}) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <Shell title={title} hint={hint} bare={bare}>
      {data.length === 0 || data.every((d) => d.value === 0) ? (
        <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">{emptyText}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {data.map((d, i) => (
            <li key={d.label} className="text-xs">
              <div className="mb-1 flex justify-between text-slate-600 capitalize dark:text-slate-300">
                <span>{d.label}</span>
                <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{d.value}{suffix}</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="ips-grow-x h-2 rounded-full"
                  style={{ width: `${(d.value / max) * 100}%`, background: colors?.[i] ?? PALETTE[i % PALETTE.length], animationDelay: `${i * 60}ms` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  )
}
