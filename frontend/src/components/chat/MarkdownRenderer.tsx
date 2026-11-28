import { AlertTriangle, CalendarClock, CheckCircle2, Info, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { CodeCopy } from '@/components/chat/CodeCopy'
import { parseMarkdown, type Block, type CardKind, type Inline } from '@/lib/markdown'

function Inl({ c }: { c: Inline[] }) {
  return (
    <>
      {c.map((x, i) => {
        if (x.t === 'text') return <span key={i}>{x.v}</span>
        if (x.t === 'bold') return <strong key={i}><Inl c={x.c} /></strong>
        if (x.t === 'italic') return <em key={i}><Inl c={x.c} /></em>
        if (x.t === 'code') return <code key={i} className="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.9em] dark:bg-white/10">{x.v}</code>
        return <a key={i} href={x.href} target="_blank" rel="noopener noreferrer" className="text-primary underline dark:text-blue-400">{x.v}</a>
      })}
    </>
  )
}

const CARD: Record<CardKind, { icon: ReactNode; cls: string; label: string }> = {
  info: { icon: <Info size={16} />, label: 'Information', cls: 'border-blue-200 bg-blue-50 text-blue-950 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100' },
  status: { icon: <ShieldCheck size={16} />, label: 'Status', cls: 'border-indigo-200 bg-indigo-50 text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100' },
  deadline: { icon: <CalendarClock size={16} />, label: 'Deadline', cls: 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' },
  warning: { icon: <AlertTriangle size={16} />, label: 'Warning', cls: 'border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100' },
  success: { icon: <CheckCircle2 size={16} />, label: 'Done', cls: 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100' },
}

/** InfoCard / StatusCard / DeadlineCard / WarningCard / SuccessCard share this component (kind picks the style). */
export function InfoCard({ kind, title, children }: { kind: CardKind; title: string; children: ReactNode }) {
  const s = CARD[kind]
  return (
    <section role={kind === 'warning' ? 'alert' : 'note'} aria-label={title || s.label} className={`my-2 rounded-xl border p-3 ${s.cls}`}>
      <h4 className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide">{s.icon}{title || s.label}</h4>
      <div className="text-[13px] leading-relaxed">{children}</div>
    </section>
  )
}
export const StatusCard = (p: { title: string; children: ReactNode }) => <InfoCard kind="status" {...p} />
export const DeadlineCard = (p: { title: string; children: ReactNode }) => <InfoCard kind="deadline" {...p} />
export const WarningCard = (p: { title: string; children: ReactNode }) => <InfoCard kind="warning" {...p} />

export function TableRenderer({ head, rows }: { head: Inline[][]; rows: Inline[][][] }) {
  return (
    <div className="my-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-100 dark:bg-slate-800"><tr>{head.map((h, i) => <th key={i} className="px-2.5 py-1.5 font-semibold"><Inl c={h} /></th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-slate-200 dark:border-slate-700">{r.map((c, j) => <td key={j} className="px-2.5 py-1.5"><Inl c={c} /></td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'heading': return <p key={i} className={`mt-2 mb-1 font-bold ${b.level <= 2 ? 'text-[15px]' : 'text-sm'}`}><Inl c={b.c} /></p>
          case 'p': return <p key={i} className="my-1 whitespace-pre-line"><Inl c={b.c} /></p>
          case 'ul': return <ul key={i} className="my-1 list-disc space-y-0.5 pl-5">{b.items.map((it, j) => <li key={j}><Inl c={it} /></li>)}</ul>
          case 'ol': return <ol key={i} className="my-1 list-decimal space-y-0.5 pl-5">{b.items.map((it, j) => <li key={j}><Inl c={it} /></li>)}</ol>
          case 'table': return <TableRenderer key={i} head={b.head} rows={b.rows} />
          case 'code': return <CodeCopy key={i} code={b.v} lang={b.lang} />
          case 'quote': return <blockquote key={i} className="my-2 border-l-4 border-primary/40 bg-slate-50 py-1 pl-3 pr-2 text-[13px] italic text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">{b.lines.map((l, j) => <p key={j}><Inl c={l} /></p>)}</blockquote>
          case 'hr': return <hr key={i} className="my-2 border-slate-200 dark:border-slate-700" />
          case 'callout': return <InfoCard key={i} kind={b.kind} title={b.title}><Blocks blocks={b.blocks} /></InfoCard>
        }
      })}
    </>
  )
}

/** Renders AI answers safely: parsed to data, rendered as React nodes, never as HTML. */
export function MarkdownRenderer({ text }: { text: string }) {
  return <div className="break-words text-[13px] leading-relaxed"><Blocks blocks={parseMarkdown(text)} /></div>
}
