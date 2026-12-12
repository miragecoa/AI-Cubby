import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildNoteOutlineRows,
  computeHeadingToggle,
  countSectionMatches,
  extractNoteOutline,
  findLineIndexAtOffset,
  findNoteSearchMatches,
  parseHeadingLine,
  splitNoteLines,
} from '../frontend/src/utils/note-outline.ts'

test('extractNoteOutline parses Markdown headings and maps levels 1..3', () => {
  const text = [
    '# 第一章 产品定位',
    '普通正文内容',
    '## 1.1 目标用户',
    '### 核心痛点',
    '#### 四级归为三级',
    '没有空格的#不是标题',
  ].join('\n')

  const outline = extractNoteOutline(splitNoteLines(text))
  assert.equal(outline.length, 4)
  assert.deepEqual(
    outline.map(i => ({ level: i.level, title: i.title, lineIndex: i.lineIndex, explicit: i.explicit })),
    [
      { level: 1, title: '第一章 产品定位', lineIndex: 0, explicit: true },
      { level: 2, title: '1.1 目标用户', lineIndex: 2, explicit: true },
      { level: 3, title: '核心痛点', lineIndex: 3, explicit: true },
      { level: 3, title: '四级归为三级', lineIndex: 4, explicit: true },
    ]
  )
})

test('folding skips all descendants, preserves nested folds and attributes hidden hits to the visible parent', () => {
  const text = '# A\n## B\n### C\n## D\n# E\n### F\n# G'
  const outline = extractNoteOutline(splitNoteLines(text))
  const [a, b, c, d, e, f] = outline
  const counts = { [a.id]: 1, [c.id]: 2, [d.id]: 3, [f.id]: 4 }
  const folded = new Set([a.id, b.id, e.id])
  const { rows, hiddenParents } = buildNoteOutlineRows(outline, folded, counts)
  assert.deepEqual(rows.map(r => [r.item.title, r.hasChildren, r.hits]), [
    ['A', true, 6], ['E', true, 4], ['G', false, 0],
  ])
  assert.equal(hiddenParents.get(c.id), a.id)
  assert.equal(hiddenParents.get(f.id), e.id)

  folded.delete(a.id)
  const reopened = buildNoteOutlineRows(outline, folded, counts)
  assert.deepEqual(reopened.rows.map(r => r.item.title), ['A', 'B', 'D', 'E', 'G'])
  assert.equal(reopened.hiddenParents.get(c.id), b.id)
  assert.equal(reopened.rows[1].hits, 2)
})

test('duplicate headings fold independently after edits above them', () => {
  const text = '## Same\n### A\n## Same\n### B'
  const folded = new Set([extractNoteOutline(splitNoteLines(text))[2].id])
  const edited = extractNoteOutline(splitNoteLines('New paragraph\n' + text))
  const { rows } = buildNoteOutlineRows(edited, folded, {})
  assert.deepEqual(rows.map(r => [r.item.title, r.collapsed]), [
    ['Same', false], ['A', false], ['Same', true],
  ])
})

test('parseHeadingLine auto-recognizes common Chinese/numbered chapter titles without false positives', () => {
  assert.deepEqual(parseHeadingLine('第一章 项目背景'), { level: 1, title: '第一章 项目背景', explicit: false })
  assert.deepEqual(parseHeadingLine('第2节 技术选型'), { level: 2, title: '第2节 技术选型', explicit: false })
  assert.deepEqual(parseHeadingLine('一、总体架构'), { level: 1, title: '一、总体架构', explicit: false })
  assert.deepEqual(parseHeadingLine('（一）本地存储'), { level: 2, title: '（一）本地存储', explicit: false })
  assert.deepEqual(parseHeadingLine('1.2 核心模块'), { level: 2, title: '1.2 核心模块', explicit: false })
  assert.deepEqual(parseHeadingLine('1.2.3 缓存细节'), { level: 3, title: '1.2.3 缓存细节', explicit: false })
  assert.deepEqual(parseHeadingLine('Chapter 1 Overview'), { level: 1, title: 'Chapter 1 Overview', explicit: false })
  assert.deepEqual(parseHeadingLine('Section 2 Details'), { level: 2, title: 'Section 2 Details', explicit: false })

  // Ordinary numbered list items or sentences ending in punctuation should NOT become chapters.
  assert.equal(parseHeadingLine('1. 买牛奶'), null)
  assert.equal(parseHeadingLine('一、这是一句很长的完整句子，不应该被当成章节。'), null)
  assert.equal(parseHeadingLine('普通正文段落'), null)
})

test('findNoteSearchMatches is case-insensitive and tracks exact offsets and line indices', () => {
  const text = '# Intro\nHello World\nworld again\n# End\nhello'
  const lines = splitNoteLines(text)
  const matches = findNoteSearchMatches(text, 'WORLD', lines)
  assert.equal(matches.length, 2)
  assert.equal(text.slice(matches[0].start, matches[0].end), 'World')
  assert.equal(matches[0].lineIndex, 1)
  assert.equal(text.slice(matches[1].start, matches[1].end), 'world')
  assert.equal(matches[1].lineIndex, 2)

  assert.deepEqual(findNoteSearchMatches(text, '   ', lines), [])
  assert.equal(findLineIndexAtOffset(lines, matches[1].start), 2)
})

test('countSectionMatches attributes search hits to their enclosing chapter', () => {
  const text = [
    '# 第一章 背景',
    '关键词 foo 出现一次',
    '## 1.1 细节',
    '关键词 foo 和 FOO 出现两次',
    '# 第二章 总结',
    '这里没有命中',
  ].join('\n')
  const lines = splitNoteLines(text)
  const outline = extractNoteOutline(lines)
  const matches = findNoteSearchMatches(text, 'foo', lines)
  const counts = countSectionMatches(outline, matches)

  assert.equal(counts[outline[0].id], 1)
  assert.equal(counts[outline[1].id], 2)
  assert.equal(counts[outline[2].id], undefined)
})

test('computeHeadingToggle applies, switches, and removes heading levels cleanly', () => {
  assert.deepEqual(computeHeadingToggle('普通标题', 1), { nextLine: '# 普通标题', prefixDelta: 2 })
  assert.deepEqual(computeHeadingToggle('# 普通标题', 2), { nextLine: '## 普通标题', prefixDelta: 1 })
  assert.deepEqual(computeHeadingToggle('## 普通标题', 2), { nextLine: '普通标题', prefixDelta: -3 })
  assert.deepEqual(computeHeadingToggle('  ### 缩进标题', 1), { nextLine: '  # 缩进标题', prefixDelta: -2 })
})
