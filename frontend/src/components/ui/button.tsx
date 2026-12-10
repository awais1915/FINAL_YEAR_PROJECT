import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { isValidElement, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Semantic colour system (same in every portal):
 *   blue        = main / navigation action      green  = submit / upload / save / create / approve / accept
 *   red         = delete / reject / remove / end meeting
 *   amber       = return / withdraw / archive (needs attention)
 *   light yellow= edit / update / rename / reschedule   light blue = download / export / print
 *   purple      = AI features                    grey   = cancel / back / secondary (outline)
 * Pages normally just write <Button>Approve</Button>: the tone is inferred from the label so the whole app stays consistent.
 * Pass an explicit `variant` to override.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
  {
    variants: {
      variant: {
        default: 'bg-primary text-white hover:bg-primary-dark',
        success: 'bg-success text-white hover:bg-green-700',
        danger: 'bg-error text-white hover:bg-rose-700',
        warning: 'bg-warning text-slate-900 hover:bg-amber-500',
        ai: 'bg-ai text-white hover:bg-violet-700',
        outline: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700',
        'outline-success': 'border border-green-300 bg-white text-green-700 hover:bg-green-50 dark:border-green-800 dark:bg-slate-900 dark:text-green-400 dark:hover:bg-green-950/40',
        'outline-danger': 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40',
        'outline-warning': 'border border-amber-300 bg-white text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-400 dark:hover:bg-amber-950/40',
        'outline-ai': 'border border-violet-300 bg-white text-violet-700 hover:bg-violet-50 dark:border-violet-800 dark:bg-slate-900 dark:text-violet-400 dark:hover:bg-violet-950/40',
        edit: 'border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70',
        info: 'border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/70',
        ghost: 'hover:bg-slate-100 dark:hover:bg-slate-800',
      },
      size: { default: 'h-10 px-4', sm: 'h-8 px-3', lg: 'h-11 px-6' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

type Variant = NonNullable<VariantProps<typeof buttonVariants>['variant']>
type Tone = 'danger' | 'success' | 'warning' | 'ai' | 'edit' | 'info'

const TONES: [Tone, RegExp][] = [
  ['danger', /^(delete|reject|remove|decline|deactivate|discard|clear all|end (the )?meeting|end for everyone|cancel (meeting|placement|offer|application)|block|revoke|unassign)/i],
  ['ai', /\bAI\b|^regenerate|^analy[sz]e|why this match|^find (my )?matches|^re-?run match/i],
  ['warning', /^(return|reopen|withdraw|archive|suspend|resubmit|request changes)/i],
  ['success', /^(approve|accept|complete|submit|verify|publish|admit|finali[sz]e|confirm|officially approve|mark (as )?(complete|reviewed|done)|import|upload|save|create|add|send|post|apply|register|enable|start meeting|schedule)/i],
  ['edit', /^(edit|update|change|rename|reschedule|modify|manage)/i],
  ['info', /^(download|export|print|csv|excel|pdf)/i],
]

export function labelOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(labelOf).join('').trim()
  if (isValidElement(node)) return labelOf((node.props as { children?: ReactNode }).children)  // <span>Delete</span>
  return ''
}

export function inferTone(label: string): Tone | null {
  const t = label.trim()
  for (const [tone, rx] of TONES) if (rx.test(t)) return tone
  return null
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ className, variant, size, asChild, children, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  let v: Variant | null | undefined = variant
  if (!asChild && (v === undefined || v === null || v === 'default' || v === 'outline')) {
    // icon-only buttons are classified by their accessible name
    const tone = inferTone(labelOf(children) || String(props['aria-label'] ?? props.title ?? ''))
    // outline buttons keep their lighter look; edit/info tones are already light
    if (tone) v = (v === 'outline' && tone !== 'edit' && tone !== 'info' ? `outline-${tone}` : tone) as Variant
  }
  return (
    <Comp className={cn(buttonVariants({ variant: v, size }), className)} {...props}>
      {children}
    </Comp>
  )
}
