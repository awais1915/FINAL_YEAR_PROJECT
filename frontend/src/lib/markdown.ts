/**
 * Safe Markdown parser for AI answers. It produces plain data (never HTML), so nothing the model writes can inject markup or scripts.
 * Supports: headings, paragraphs, **bold**, *italic*, `code`, fenced code, bullet/numbered lists, GFM tables, > quotes, --- rules,
 * http(s) links and information cards:   :::info|status|deadline|warning|success Title  ...  :::
 */
export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold'; c: Inline[] }
  | { t: 'italic'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; v: string }

export type CardKind = 'info' | 'status' | 'deadline' | 'warning' | 'success'
export const CARD_KINDS: CardKind[] = ['info', 'status', 'deadline', 'warning', 'success']

export type Block =
  | { t: 'heading'; level: number; c: Inline[] }
  | { t: 'p'; c: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'ol'; items: Inline[][] }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'quote'; lines: Inline[][] }
  | { t: 'callout'; kind: CardKind; title: string; blocks: Block[] }
  | { t: 'hr' }

const INLINE_RX = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(INLINE_RX)) {
    const idx = m.index ?? 0
    if (idx > last) out.push({ t: 'text', v: text.slice(last, idx) })
    const tok = m[0]
    if (m[1]) out.push({ t: 'code', v: tok.slice(1, -1) })
    else if (m[2]) out.push({ t: 'bold', c: parseInline(tok.slice(2, -2)) })
    else if (m[3]) out.push({ t: 'bold', c: parseInline(tok.slice(2, -2)) })
    else if (m[4]) out.push({ t: 'italic', c: parseInline(tok.slice(1, -1)) })
    else {
      const lm = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(tok)
      if (lm) out.push({ t: 'link', v: lm[1], href: lm[2] })
      else out.push({ t: 'text', v: tok })
    }
    last = idx + tok.length
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) })
  return out
}

const BULLET = /^\s*([-*•])\s+/
const ORDERED = /^\s*\d+[.)]\s+/
const HEADING = /^(#{1,4})\s+(.*)$/
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const FENCE = /^```(\w*)\s*$/
const CARD_OPEN = /^:::(\w+)\s*(.*)$/

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

function isBlockStart(line: string): boolean {
  return FENCE.test(line) || BULLET.test(line) || ORDERED.test(line) || HEADING.test(line) || /^>\s?/.test(line) || /^(---+|\*\*\*+)\s*$/.test(line) || CARD_OPEN.test(line)
}

function parseLines(lines: string[], allowCards: boolean): Block[] {
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    let m: RegExpExecArray | null
    if (line.trim() === '') { i++; continue }

    if ((m = FENCE.exec(line))) {
      const buf: string[] = []
      i++
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++])
      i++
      blocks.push({ t: 'code', lang: m[1], v: buf.join('\n') })
      continue
    }
    if (allowCards && (m = CARD_OPEN.exec(line)) && (CARD_KINDS as string[]).includes(m[1])) {
      const kind = m[1] as CardKind
      const title = m[2].trim()
      const inner: string[] = []
      i++
      while (i < lines.length && !/^:::\s*$/.test(lines[i])) inner.push(lines[i++])
      i++
      blocks.push({ t: 'callout', kind, title, blocks: parseLines(inner, false) })
      continue
    }
    if ((m = HEADING.exec(line))) { blocks.push({ t: 'heading', level: m[1].length, c: parseInline(m[2]) }); i++; continue }
    if (/^(---+|\*\*\*+)\s*$/.test(line)) { blocks.push({ t: 'hr' }); i++; continue }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = splitRow(line).map(parseInline)
      i += 2
      const rows: Inline[][][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') rows.push(splitRow(lines[i++]).map(parseInline))
      blocks.push({ t: 'table', head, rows })
      continue
    }
    if (BULLET.test(line)) {
      const items: Inline[][] = []
      while (i < lines.length && BULLET.test(lines[i])) items.push(parseInline(lines[i++].replace(BULLET, '')))
      blocks.push({ t: 'ul', items })
      continue
    }
    if (ORDERED.test(line)) {
      const items: Inline[][] = []
      while (i < lines.length && ORDERED.test(lines[i])) items.push(parseInline(lines[i++].replace(ORDERED, '')))
      blocks.push({ t: 'ol', items })
      continue
    }
    if (/^>\s?/.test(line)) {
      const ql: Inline[][] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        const t = lines[i++].replace(/^>\s?/, '')
        if (t.trim() !== '') ql.push(parseInline(t))
      }
      blocks.push({ t: 'quote', lines: ql })
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() !== '' && !isBlockStart(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]))) para.push(lines[i++])
    if (para.length === 0) { para.push(lines[i++]) }
    blocks.push({ t: 'p', c: parseInline(para.join('\n')) })
  }
  return blocks
}

export function parseMarkdown(src: string): Block[] {
  return parseLines(src.replace(/\r\n/g, '\n').split('\n'), true)
}

/** Plain text of inline content (used for copy-to-clipboard and accessibility labels). */
export function inlineText(c: Inline[]): string {
  return c.map((x) => (x.t === 'bold' || x.t === 'italic' ? inlineText(x.c) : x.t === 'link' ? x.v : x.v)).join('')
}
