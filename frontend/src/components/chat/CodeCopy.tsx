import { Check, Copy } from 'lucide-react'
import { useState } from 'react'

export function CodeCopy({ code, lang }: { code: string; lang: string }) {
  const [done, setDone] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(code); setDone(true); setTimeout(() => setDone(false), 1500) } catch { /* clipboard unavailable */ }
  }
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-slate-300 bg-slate-900 text-slate-100 dark:border-slate-700">
      <div className="flex items-center justify-between bg-slate-800 px-2.5 py-1 text-[10px] uppercase tracking-wide text-slate-400">
        <span>{lang || 'code'}</span>
        <button type="button" onClick={copy} aria-label="Copy code" className="inline-flex items-center gap-1 hover:text-white">{done ? <Check size={11} /> : <Copy size={11} />}{done ? 'Copied' : 'Copy'}</button>
      </div>
      <pre className="overflow-x-auto p-2.5 text-[11px] leading-relaxed"><code>{code}</code></pre>
    </div>
  )
}
