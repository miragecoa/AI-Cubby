export interface NoteLineInfo {
  lineIndex: number
  text: string
  startOffset: number
  endOffset: number
}

export interface NoteOutlineItem {
  id: string
  level: 1 | 2 | 3
  title: string
  rawLine: string
  lineIndex: number
  startOffset: number
  endOffset: number
  explicit: boolean
}

export interface NoteSearchMatch {
  start: number
  end: number
  lineIndex: number
}

const MARKDOWN_HEADING_RE = /^(#{1,6})[\t ]+(.+?)(?:[\t ]+#+)?[\t ]*$/
const CN_CHAPTER_L1_RE = /^第[一二三四五六七八九十百千万零〇两0-9]+[篇部卷章回](?:[\s：:、.．·\-–—]+.*)?$/
const CN_CHAPTER_L2_RE = /^第[一二三四五六七八九十百千万零〇两0-9]+[节条](?:[\s：:、.．·\-–—]+.*)?$/
const CN_NUMERAL_L1_RE = /^[一二三四五六七八九十]+[、.．][\t \u3000]*\S.*$/
const CN_PAREN_L2_RE = /^[（(][一二三四五六七八九十]+[）)][\t \u3000]*\S.*$/
const DECIMAL_SECTION_RE = /^(\d+\.\d+(?:\.\d+)?)[\t \u3000]+(\S.*)$/
const EN_CHAPTER_RE = /^(chapter|part|section)[\t ]+\d+(?:[\s:.\-–—]+.*)?$/i
const TRAILING_SENTENCE_PUNCT_RE = /[。！？；，.,;!?]$/

export function splitNoteLines(text: string): NoteLineInfo[] {
  const lines: NoteLineInfo[] = []
  let start = 0
  let lineIndex = 0
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text.charCodeAt(i) === 10) {
      lines.push({
        lineIndex,
        text: text.slice(start, i),
        startOffset: start,
        endOffset: i,
      })
      start = i + 1
      lineIndex++
    }
  }
  return lines
}

export function parseHeadingLine(rawLine: string): { level: 1 | 2 | 3; title: string; explicit: boolean } | null {
  const trimmed = rawLine.trim()
  if (!trimmed) return null

  const md = MARKDOWN_HEADING_RE.exec(trimmed)
  if (md) {
    const level = Math.min(3, md[1].length) as 1 | 2 | 3
    const title = md[2].trim()
    if (!title) return null
    return { level, title, explicit: true }
  }

  // Natural chapter patterns for plain-text notes without Markdown hashes.
  if (trimmed.length <= 60 && !TRAILING_SENTENCE_PUNCT_RE.test(trimmed)) {
    if (CN_CHAPTER_L1_RE.test(trimmed)) {
      return { level: 1, title: trimmed, explicit: false }
    }
    if (CN_CHAPTER_L2_RE.test(trimmed)) {
      return { level: 2, title: trimmed, explicit: false }
    }
    const en = EN_CHAPTER_RE.exec(trimmed)
    if (en) {
      const kind = en[1].toLowerCase()
      return { level: kind === 'section' ? 2 : 1, title: trimmed, explicit: false }
    }
  }

  if (trimmed.length <= 42 && !TRAILING_SENTENCE_PUNCT_RE.test(trimmed)) {
    if (CN_NUMERAL_L1_RE.test(trimmed)) {
      return { level: 1, title: trimmed, explicit: false }
    }
    if (CN_PAREN_L2_RE.test(trimmed)) {
      return { level: 2, title: trimmed, explicit: false }
    }
  }

  if (trimmed.length <= 52 && !TRAILING_SENTENCE_PUNCT_RE.test(trimmed)) {
    const dec = DECIMAL_SECTION_RE.exec(trimmed)
    if (dec) {
      const dots = dec[1].split('.').length - 1
      return { level: dots >= 2 ? 3 : 2, title: trimmed, explicit: false }
    }
  }

  return null
}

export function extractNoteOutline(lines: NoteLineInfo[]): NoteOutlineItem[] {
  const items: NoteOutlineItem[] = []
  const occurrences = new Map<string, number>()
  for (const line of lines) {
    const parsed = parseHeadingLine(line.text)
    if (!parsed) continue
    // Body edits move offsets, but should not reset a heading's folded state.
    const key = `${parsed.level}:${parsed.title}`
    const occurrence = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, occurrence)
    items.push({
      id: `heading-${occurrence}-${key}`,
      level: parsed.level,
      title: parsed.title,
      rawLine: line.text,
      lineIndex: line.lineIndex,
      startOffset: line.startOffset,
      endOffset: line.endOffset,
      explicit: parsed.explicit,
    })
  }
  return items
}

interface NoteOutlineRow {
  item: NoteOutlineItem
  hasChildren: boolean
  collapsed: boolean
  hits: number
}

export function buildNoteOutlineRows(
  items: NoteOutlineItem[],
  collapsedIds: ReadonlySet<string>,
  counts: Record<string, number>
) {
  const rows: NoteOutlineRow[] = []
  const hiddenParents = new Map<string, string>()
  for (const [index, item] of items.entries()) {
    const previous = rows[rows.length - 1]
    if (previous?.collapsed && item.level > previous.item.level) {
      previous.hits += counts[item.id] ?? 0
      hiddenParents.set(item.id, previous.item.id)
      continue
    }
    const hasChildren = items[index + 1]?.level > item.level
    rows.push({
      item,
      hasChildren,
      collapsed: hasChildren && collapsedIds.has(item.id),
      hits: counts[item.id] ?? 0,
    })
  }
  return { rows, hiddenParents }
}

export function findLineIndexAtOffset(lines: NoteLineInfo[], offset: number): number {
  if (lines.length === 0) return 0
  let lo = 0
  let hi = lines.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const line = lines[mid]
    if (offset < line.startOffset) {
      hi = mid - 1
    } else if (offset > line.endOffset) {
      lo = mid + 1
    } else {
      return line.lineIndex
    }
  }
  return Math.max(0, Math.min(lines.length - 1, lo))
}

export function findNoteSearchMatches(
  fullText: string,
  query: string,
  lines?: NoteLineInfo[]
): NoteSearchMatch[] {
  if (!query || !query.trim() || !fullText) return []
  const needle = query.toLowerCase()
  const haystack = fullText.toLowerCase()
  const resolvedLines = lines ?? splitNoteLines(fullText)
  const matches: NoteSearchMatch[] = []
  let pos = 0
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos)
    if (idx < 0) break
    matches.push({
      start: idx,
      end: idx + needle.length,
      lineIndex: findLineIndexAtOffset(resolvedLines, idx),
    })
    pos = idx + needle.length
  }
  return matches
}

export function countSectionMatches(
  outline: NoteOutlineItem[],
  matches: NoteSearchMatch[]
): Record<string, number> {
  const counts: Record<string, number> = {}
  if (outline.length === 0 || matches.length === 0) return counts
  for (let i = 0; i < outline.length; i++) {
    const startLine = outline[i].lineIndex
    const nextStartLine = i + 1 < outline.length ? outline[i + 1].lineIndex : Number.POSITIVE_INFINITY
    let count = 0
    for (const match of matches) {
      if (match.lineIndex >= startLine && match.lineIndex < nextStartLine) count++
    }
    if (count > 0) counts[outline[i].id] = count
  }
  return counts
}

export function computeHeadingToggle(
  rawLine: string,
  targetLevel: 1 | 2 | 3
): { nextLine: string; prefixDelta: number } {
  const leadingSpaces = rawLine.match(/^[\t ]*/)?.[0] ?? ''
  const rest = rawLine.slice(leadingSpaces.length)
  const existing = /^(#{1,6})[\t ]+/.exec(rest)
  if (existing) {
    const currentLevel = Math.min(3, existing[1].length) as 1 | 2 | 3
    const body = rest.slice(existing[0].length)
    if (currentLevel === targetLevel) {
      const nextLine = leadingSpaces + body
      return { nextLine, prefixDelta: nextLine.length - rawLine.length }
    }
    const nextPrefix = `${'#'.repeat(targetLevel)} `
    const nextLine = leadingSpaces + nextPrefix + body
    return { nextLine, prefixDelta: nextLine.length - rawLine.length }
  }
  const nextPrefix = `${'#'.repeat(targetLevel)} `
  const nextLine = leadingSpaces + nextPrefix + rest
  return { nextLine, prefixDelta: nextPrefix.length }
}
