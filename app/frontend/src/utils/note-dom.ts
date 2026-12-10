import {
  computeHeadingToggle,
  extractNoteOutline,
  findLineIndexAtOffset,
  findNoteSearchMatches,
  type NoteLineInfo,
  type NoteOutlineItem,
  type NoteSearchMatch,
} from './note-outline'

export interface NoteTextSegment {
  node: Text
  nodeStart: number
  nodeEnd: number
  start: number
  end: number
}

export interface NoteSurfaceScan {
  fullText: string
  segments: NoteTextSegment[]
  lines: NoteLineInfo[]
  outline: NoteOutlineItem[]
}

const BLOCK_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI'])

export function scanNoteSurface(surface: HTMLElement): NoteSurfaceScan {
  let fullText = ''
  const segments: NoteTextSegment[] = []
  const lines: NoteLineInfo[] = []
  let lineStart = 0
  let hasContentOnLine = false

  const pushLineBreak = () => {
    lines.push({
      lineIndex: lines.length,
      text: fullText.slice(lineStart),
      startOffset: lineStart,
      endOffset: fullText.length,
    })
    fullText += '\n'
    lineStart = fullText.length
    hasContentOnLine = false
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text
      const raw = textNode.data
      let pos = 0
      while (pos < raw.length) {
        const nl = raw.indexOf('\n', pos)
        const sliceEnd = nl < 0 ? raw.length : nl
        if (sliceEnd > pos) {
          const piece = raw.slice(pos, sliceEnd)
          const start = fullText.length
          fullText += piece
          segments.push({
            node: textNode,
            nodeStart: pos,
            nodeEnd: sliceEnd,
            start,
            end: fullText.length,
          })
          hasContentOnLine = true
        }
        if (nl >= 0) {
          pushLineBreak()
          pos = nl + 1
        } else {
          break
        }
      }
      return
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (el.contentEditable === 'false' || el.classList.contains('note-flow-image')) {
      hasContentOnLine = true
      return
    }
    if (el.tagName === 'BR') {
      pushLineBreak()
      return
    }

    if (BLOCK_TAGS.has(el.tagName)) {
      if (hasContentOnLine) pushLineBreak()
      const children = Array.from(el.childNodes)
      const isEmptySentinelBlock =
        children.length === 1 &&
        children[0].nodeType === Node.ELEMENT_NODE &&
        (children[0] as HTMLElement).tagName === 'BR'
      if (isEmptySentinelBlock) {
        pushLineBreak()
        return
      }
      children.forEach(walk)
      if (hasContentOnLine && el.nextSibling) pushLineBreak()
      return
    }

    Array.from(el.childNodes).forEach(walk)
  }

  Array.from(surface.childNodes).forEach(walk)

  lines.push({
    lineIndex: lines.length,
    text: fullText.slice(lineStart),
    startOffset: lineStart,
    endOffset: fullText.length,
  })

  return {
    fullText,
    segments,
    lines,
    outline: extractNoteOutline(lines),
  }
}

function locateOffsetInSegments(
  segments: NoteTextSegment[],
  offset: number,
  preferEnd: boolean
): { node: Text; offset: number } | null {
  if (segments.length === 0) return null
  let lo = 0
  let hi = segments.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const seg = segments[mid]
    if (offset < seg.start) {
      hi = mid - 1
    } else if (offset > seg.end) {
      lo = mid + 1
    } else {
      if (offset === seg.end && !preferEnd && mid + 1 < segments.length && segments[mid + 1].start === offset) {
        const next = segments[mid + 1]
        return { node: next.node, offset: next.nodeStart }
      }
      return { node: seg.node, offset: seg.nodeStart + (offset - seg.start) }
    }
  }
  return null
}

export function createRangeFromOffsets(
  doc: Document,
  segments: NoteTextSegment[],
  startOffset: number,
  endOffset: number
): Range | null {
  const safeEnd = Math.max(startOffset, endOffset)
  const start = locateOffsetInSegments(segments, startOffset, false)
  const end = locateOffsetInSegments(segments, safeEnd, true)
  if (!start || !end) return null
  try {
    const range = doc.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    return range
  } catch {
    return null
  }
}

export function getCaretFlatOffset(surface: HTMLElement, scan: NoteSurfaceScan): number | null {
  const selection = surface.ownerDocument.defaultView?.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!surface.contains(range.startContainer)) return null

  const { startContainer, startOffset } = range
  if (startContainer.nodeType === Node.TEXT_NODE) {
    const textNode = startContainer as Text
    for (const seg of scan.segments) {
      if (seg.node === textNode && startOffset >= seg.nodeStart && startOffset <= seg.nodeEnd) {
        return seg.start + (startOffset - seg.nodeStart)
      }
    }
  }

  // Fallback for element-level caret (e.g. on an empty line / right after <br>).
  let best = 0
  for (const seg of scan.segments) {
    try {
      const cmp = range.comparePoint(seg.node, seg.nodeStart)
      if (cmp <= 0) {
        best = seg.end
      } else {
        break
      }
    } catch {
      break
    }
  }
  return best
}

export function getActiveLineAtCaret(surface: HTMLElement, scan: NoteSurfaceScan): NoteLineInfo | null {
  const offset = getCaretFlatOffset(surface, scan)
  if (offset == null || scan.lines.length === 0) return null
  const idx = findLineIndexAtOffset(scan.lines, offset)
  return scan.lines[idx] ?? null
}

export function getRangeClientTop(range: Range): number | null {
  const rect = range.getBoundingClientRect()
  if (rect.height > 0 || rect.width > 0) return rect.top
  const rects = range.getClientRects()
  if (rects.length > 0) return rects[0].top
  return null
}

export function scrollRangeIntoBody(
  body: HTMLElement,
  range: Range,
  mode: 'center' | 'top' = 'center'
): boolean {
  const top = getRangeClientTop(range)
  if (top == null) return false
  const bodyRect = body.getBoundingClientRect()
  const relativeTop = top - bodyRect.top + body.scrollTop
  const target =
    mode === 'top'
      ? Math.max(0, relativeTop - 24)
      : Math.max(0, relativeTop - body.clientHeight * 0.4)
  body.scrollTo({ top: target, behavior: 'smooth' })
  return true
}

const HIGHLIGHT_SEARCH = 'note-search-match'
const HIGHLIGHT_ACTIVE = 'note-search-active'
const HIGHLIGHT_JUMP = 'note-outline-jump'

function getHighlightRegistry(): Map<string, unknown> | null {
  const cssObj = (globalThis as any).CSS
  if (!cssObj || !cssObj.highlights || typeof (globalThis as any).Highlight !== 'function') {
    return null
  }
  return cssObj.highlights
}

export function clearNoteHighlights(keys: string[] = [HIGHLIGHT_SEARCH, HIGHLIGHT_ACTIVE, HIGHLIGHT_JUMP]): void {
  const registry = getHighlightRegistry()
  if (!registry) return
  for (const key of keys) registry.delete(key)
}

export function applyNoteSearchHighlights(
  doc: Document,
  segments: NoteTextSegment[],
  matches: NoteSearchMatch[],
  activeIndex: number
): Range | null {
  const registry = getHighlightRegistry()
  const HighlightCtor = (globalThis as any).Highlight
  const ranges: Range[] = []
  let activeRange: Range | null = null

  for (let i = 0; i < matches.length; i++) {
    const r = createRangeFromOffsets(doc, segments, matches[i].start, matches[i].end)
    if (!r) continue
    if (i === activeIndex) activeRange = r
    else ranges.push(r)
  }

  if (registry && typeof HighlightCtor === 'function') {
    if (ranges.length > 0) registry.set(HIGHLIGHT_SEARCH, new HighlightCtor(...ranges))
    else registry.delete(HIGHLIGHT_SEARCH)

    if (activeRange) registry.set(HIGHLIGHT_ACTIVE, new HighlightCtor(activeRange))
    else registry.delete(HIGHLIGHT_ACTIVE)
  }

  return activeRange
}

export function flashNoteJumpHighlight(range: Range | null): void {
  const registry = getHighlightRegistry()
  const HighlightCtor = (globalThis as any).Highlight
  if (!registry || typeof HighlightCtor !== 'function') return
  if (range) registry.set(HIGHLIGHT_JUMP, new HighlightCtor(range))
  else registry.delete(HIGHLIGHT_JUMP)
}

export function searchNoteSurface(
  surface: HTMLElement,
  query: string,
  scan?: NoteSurfaceScan
): { scan: NoteSurfaceScan; matches: NoteSearchMatch[] } {
  const resolved = scan ?? scanNoteSurface(surface)
  const matches = findNoteSearchMatches(resolved.fullText, query, resolved.lines)
  return { scan: resolved, matches }
}

export function applyHeadingLevelToCurrentLine(
  surface: HTMLElement,
  targetLevel: 1 | 2 | 3
): boolean {
  const doc = surface.ownerDocument
  const selection = doc.defaultView?.getSelection()
  const scan = scanNoteSurface(surface)
  const caretOffset = getCaretFlatOffset(surface, scan)

  // If the note is completely empty or cursor isn't inside surface, insert a heading at the end.
  if (caretOffset == null) {
    surface.focus()
    const prefix = `${'#'.repeat(targetLevel)} `
    const prefixNode = doc.createTextNode(prefix)
    if (scan.fullText.length > 0 && !scan.fullText.endsWith('\n')) {
      surface.appendChild(doc.createElement('br'))
    }
    surface.appendChild(prefixNode)
    const range = doc.createRange()
    range.setStart(prefixNode, prefix.length)
    range.collapse(true)
    selection?.removeAllRanges()
    selection?.addRange(range)
    return true
  }

  const lineIndex = findLineIndexAtOffset(scan.lines, caretOffset)
  const line = scan.lines[lineIndex]
  if (!line) return false

  const { nextLine, prefixDelta } = computeHeadingToggle(line.text, targetLevel)
  if (nextLine === line.text) return false

  if (line.startOffset === line.endOffset) {
    // Empty line: insert prefix directly at current caret.
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
    if (!range || !surface.contains(range.startContainer)) return false
    const textNode = doc.createTextNode(nextLine)
    range.collapse(true)
    range.insertNode(textNode)
    const nextRange = doc.createRange()
    nextRange.setStart(textNode, nextLine.length)
    nextRange.collapse(true)
    selection?.removeAllRanges()
    selection?.addRange(nextRange)
    return true
  }

  // Locate the start of the line in DOM text segments and mutate only the prefix.
  const lineStartPoint = locateOffsetInSegments(scan.segments, line.startOffset, false)
  if (!lineStartPoint) return false

  const desiredCaret = Math.max(line.startOffset, caretOffset + prefixDelta)

  // Find the first differing prefix length and apply minimal mutation across segments if needed.
  const leadingSpaces = line.text.match(/^[\t ]*/)?.[0].length ?? 0
  const oldPrefixLen = (/^(#{1,6})[\t ]+/.exec(line.text.slice(leadingSpaces))?.[0].length ?? 0)
  const newPrefixStr = nextLine.slice(leadingSpaces, nextLine.length - (line.text.length - leadingSpaces - oldPrefixLen))

  const prefixRange = createRangeFromOffsets(
    doc,
    scan.segments,
    line.startOffset + leadingSpaces,
    line.startOffset + leadingSpaces + oldPrefixLen
  )
  if (!prefixRange) return false

  prefixRange.deleteContents()
  if (newPrefixStr) {
    prefixRange.insertNode(doc.createTextNode(newPrefixStr))
  }

  // Re-scan to place caret reliably at the adjusted offset.
  const afterScan = scanNoteSurface(surface)
  const nextPos = locateOffsetInSegments(afterScan.segments, desiredCaret, true)
  if (nextPos && selection) {
    const caretRange = doc.createRange()
    caretRange.setStart(nextPos.node, nextPos.offset)
    caretRange.collapse(true)
    selection.removeAllRanges()
    selection.addRange(caretRange)
  }
  surface.focus()
  return true
}

export function insertNewSectionHeading(
  surface: HTMLElement,
  placeholderTitle: string,
  level: 1 | 2 | 3 = 2
): Range | null {
  const doc = surface.ownerDocument
  const selection = doc.defaultView?.getSelection()
  const scan = scanNoteSurface(surface)
  const prefix = `${'#'.repeat(level)} `
  const headingText = `${prefix}${placeholderTitle}`

  // Ensure visual separation from existing non-empty content.
  const trimmedEnd = scan.fullText.replace(/\n+$/, '')
  if (trimmedEnd.length > 0) {
    const trailingNewlines = scan.fullText.length - trimmedEnd.length
    const neededBreaks = Math.max(0, 2 - trailingNewlines)
    for (let i = 0; i < neededBreaks; i++) {
      surface.appendChild(doc.createElement('br'))
    }
  } else if (surface.innerHTML === '<br>') {
    surface.innerHTML = ''
  }

  const textNode = doc.createTextNode(headingText)
  surface.appendChild(textNode)
  surface.appendChild(doc.createElement('br'))

  const selectRange = doc.createRange()
  selectRange.setStart(textNode, prefix.length)
  selectRange.setEnd(textNode, headingText.length)
  selection?.removeAllRanges()
  selection?.addRange(selectRange)
  surface.focus()
  return selectRange
}
