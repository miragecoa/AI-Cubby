import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { captureVisualWindow, normalizeVisualWindow } from './visual-harness.mjs'

const appDir = resolve(fileURLToPath(new URL('..', import.meta.url)))
const mainEntry = join(appDir, 'out', 'main', 'main.js')
const profileRoot = mkdtempSync(join(os.tmpdir(), 'ai-cubby-note-nav-'))
const artifactsDir = resolve(appDir, '..', 'artifacts', 'note-search-outline', basename(profileRoot))
mkdirSync(artifactsDir, { recursive: true })
console.log('Note navigation test:', artifactsDir)

const electronApp = await electron.launch({
  args: [mainEntry, `--user-data-dir=${join(profileRoot, 'chromium')}`],
  env: {
    ...process.env,
    AI_CUBBY_SMOKE: '1',
    AI_CUBBY_VISUAL_NON_INTRUSIVE: process.env.AI_CUBBY_VISUAL_FOREGROUND === '1' ? '0' : '1',
    AI_CUBBY_PROFILE_ROOT: profileRoot,
    ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
  },
  timeout: 30_000,
})

try {
  const page = await electronApp.firstWindow({ timeout: 30_000 })
  await page.waitForLoadState('domcontentloaded', { timeout: 20_000 })
  await normalizeVisualWindow(electronApp, page)
  await page.waitForTimeout(800)

  const consent = page.locator('.btn-start')
  if (await consent.count()) {
    const manualMode = page.locator('.mode').nth(1)
    if (await manualMode.count()) await manualMode.click()
    await consent.click()
  }
  await page.waitForSelector('.app', { timeout: 20_000 })

  const filler = (label, n = 12) =>
    Array.from({ length: n }, (_, i) => `${label} 第 ${i + 1} 行说明文字，用于测试长文档滚动、章节定位与关键词检索体验。`).join('\n')

  const longBody = [
    '# 第一章 项目概览',
    filler('概览段落，包含关键词 AI小抽屉 与本地优先理念', 10),
    '## 1.1 核心痛点',
    filler('痛点分析段落，记录桌面整理与快速搜索需求', 10),
    '### 检索速度与准确性',
    filler('毫秒级检索细节，这里也提到 AI小抽屉 的本地索引', 10),
    '# 第二章 架构设计',
    filler('架构说明段落，讨论 SQLite 与 Electron 隔离', 12),
    '## 2.1 存储结构',
    filler('数据持久化细节，再次出现关键词 AI小抽屉', 10),
    '第三章 后续规划',
    filler('路线图与迭代安排，结尾再提一次 AI小抽屉', 10),
  ].join('\n\n')

  const noteId = await page.evaluate(async (body) => {
    const created = await window.api.documents.create({ kind: 'note', title: '产品方案长文档' })
    await window.api.documents.writeNote(created.resource.id, {
      version: 1,
      type: 'ai-cubby-note',
      title: '产品方案长文档',
      blocks: [{ id: 'text-1', type: 'text', text: body }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
    return created.resource.id
  }, longBody)

  await page.reload()
  await page.waitForSelector('.app', { timeout: 20_000 })
  await page.waitForTimeout(700)

  await page.locator('.nav-item').filter({ has: page.locator('.nav-label', { hasText: '文档' }) }).click()
  await page.waitForTimeout(400)
  const noteCard = page.locator('.card, .list-row').filter({ hasText: '产品方案长文档' }).first()
  await noteCard.dblclick()
  await page.waitForSelector('.note-editor-surface', { timeout: 10_000 })
  await page.waitForTimeout(300)

  // 1. Search bar visible immediately on open + Outline auto-expanded because note has headings
  const searchInput = page.getByTestId('note-search-input')
  assert.equal(await searchInput.isVisible(), true, 'in-note search input should be immediately visible')

  const outlineSidebar = page.getByTestId('note-outline-sidebar')
  assert.equal(await outlineSidebar.isVisible(), true, 'outline sidebar should auto-open when headings exist')

  const outlineItems = page.getByTestId('note-outline-item')
  const outlineCount = await outlineItems.count()
  assert.equal(outlineCount, 6, `expected 6 chapters in outline, got ${outlineCount}`)

  // 2. Test Ctrl+F focuses in-note search and highlights matches via CSS.highlights
  await page.keyboard.press('Control+f')
  await page.waitForTimeout(120)
  const searchFocused = await searchInput.evaluate(el => document.activeElement === el)
  assert.equal(searchFocused, true, 'Ctrl+F should focus the in-note search box')

  await searchInput.fill('AI小抽屉')
  await page.waitForTimeout(250)
  const countText = (await page.getByTestId('note-search-count').textContent())?.trim()
  assert.equal(countText, '1 / 40', `expected 40 matches for AI小抽屉, got ${countText}`)

  const highlightState = await page.evaluate(() => ({
    supported: 'highlights' in CSS,
    matchCount: CSS.highlights?.get('note-search-match')?.size ?? 0,
    activeCount: CSS.highlights?.get('note-search-active')?.size ?? 0,
  }))
  assert.equal(highlightState.supported, true, 'CSS Custom Highlight API should be supported')
  assert.equal(highlightState.matchCount, 39, `expected 39 non-active search highlights, got ${highlightState.matchCount}`)
  assert.equal(highlightState.activeCount, 1, `expected 1 active search highlight, got ${highlightState.activeCount}`)

  // Step next / prev with Enter / Shift+Enter
  await page.keyboard.press('Enter')
  await page.waitForTimeout(150)
  assert.equal((await page.getByTestId('note-search-count').textContent())?.trim(), '2 / 40')
  await page.keyboard.press('Shift+Enter')
  await page.waitForTimeout(150)
  assert.equal((await page.getByTestId('note-search-count').textContent())?.trim(), '1 / 40')

  // Capture screenshot with outline open + search active + section hit badges
  await captureVisualWindow(page, join(artifactsDir, 'note-outline-and-search.png'))

  // Branch clicks do not navigate, edit the document, or discard nested folds.
  const surface = page.locator('.note-editor-surface')
  const body = page.locator('.note-editor-body')
  async function jumpToHeading(index) {
    // The editor scrolls smoothly. Measure only after the jump settles.
    await body.evaluate(el => {
      el.dataset.jumping = 'true'
      el.addEventListener('scrollend', () => { delete el.dataset.jumping }, { once: true })
    })
    await outlineItems.nth(index).locator('.note-outline-jump').click()
    await page.locator('.note-editor-body[data-jumping]').waitFor({ state: 'detached', timeout: 5000 })
  }
  const originalText = await surface.innerText()
  const firstBranch = outlineItems.first().getByTestId('note-outline-branch')
  const childBranch = outlineItems.nth(1).getByTestId('note-outline-branch')
  assert.equal(await page.getByTestId('note-outline-branch').count(), 3)
  await jumpToHeading(2)
  const beforeFold = await body.evaluate(el => el.scrollTop)
  await childBranch.click()
  assert.equal(await outlineItems.count(), 5)
  assert.equal(await childBranch.getAttribute('aria-expanded'), 'false')
  await firstBranch.click()
  assert.equal(await outlineItems.count(), 4)
  assert.equal(await firstBranch.getAttribute('aria-expanded'), 'false')
  assert.equal(await outlineItems.first().locator('.note-outline-hit-badge').textContent(), '20')
  assert.equal(await outlineItems.first().locator('.note-outline-jump').getAttribute('aria-current'), 'location')
  assert.equal(await body.evaluate(el => el.scrollTop), beforeFold)
  assert.equal(await surface.innerText(), originalText)
  assert.equal((await page.getByTestId('note-search-count').textContent())?.trim(), '1 / 40')
  await captureVisualWindow(page, join(artifactsDir, 'note-outline-folded.png'))

  await page.getByTestId('note-outline-toggle').click()
  await page.getByTestId('note-outline-toggle').click()
  assert.equal(await firstBranch.getAttribute('aria-expanded'), 'false')
  await firstBranch.press('Enter')
  assert.equal(await outlineItems.count(), 5)
  assert.equal(await childBranch.getAttribute('aria-expanded'), 'false')
  await childBranch.press('Space')
  assert.equal(await outlineItems.count(), 6)
  assert.equal(await outlineItems.nth(2).locator('.note-outline-jump').getAttribute('aria-current'), 'location')
  await jumpToHeading(0)

  // 3. Click last chapter in outline -> verify scroll jumps down & active state updates
  const scrollBefore = await page.locator('.note-editor-body').evaluate(el => el.scrollTop)
  await jumpToHeading(5)
  const scrollAfter = await page.locator('.note-editor-body').evaluate(el => el.scrollTop)
  assert.ok(scrollAfter > scrollBefore + 300, `expected outline jump to scroll down (${scrollBefore} -> ${scrollAfter})`)
  assert.equal(await outlineItems.nth(5).evaluate(el => el.classList.contains('active')), true, 'clicked outline item should be active')

  // 4. Add a new chapter via outline "+ 添加章节" button
  await page.getByTestId('note-search-clear').click()
  await page.waitForTimeout(150)
  await page.getByTestId('note-outline-add').click()
  await page.waitForTimeout(200)
  assert.equal(await outlineItems.count(), 7, 'adding a chapter should append a 7th outline item')
  await page.keyboard.type('第四章 验收清单')
  await page.waitForTimeout(200)
  const lastTitle = (await outlineItems.nth(6).locator('.note-outline-item-text').textContent())?.trim()
  assert.equal(lastTitle, '第四章 验收清单', `expected renamed chapter title, got ${lastTitle}`)

  // 5. Toggle H1 on current line -> outline item changes from level-2 to level-1
  await page.getByTestId('note-heading-h1').click()
  await page.waitForTimeout(200)
  assert.equal(await outlineItems.nth(6).evaluate(el => el.classList.contains('level-1')), true, 'H1 button should switch chapter to level-1')

  // Capture screenshot after chapter jump + new chapter added
  await captureVisualWindow(page, join(artifactsDir, 'note-outline-jumped.png'))

  // 6. Collapse and re-expand outline sidebar
  await page.getByTestId('note-outline-toggle').click()
  await page.waitForTimeout(180)
  assert.equal(await outlineSidebar.count(), 0, 'outline sidebar should collapse on toggle')
  await captureVisualWindow(page, join(artifactsDir, 'note-outline-collapsed.png'))

  await page.getByTestId('note-outline-toggle').click()
  await page.waitForTimeout(180)
  assert.equal(await outlineSidebar.isVisible(), true, 'outline sidebar should re-expand on toggle')

  // 7. Save and verify persistence in .aicnote
  await page.locator('.note-editor-actions .bm-confirm').click()
  await page.waitForTimeout(300)
  const saved = await page.evaluate(id => window.api.documents.readNote(id), noteId)
  const savedText = saved.note.blocks.map(b => b.text || '').join('\n')
  assert.ok(savedText.includes('# 第四章 验收清单'), 'saved note should persist the new H1 chapter')

  console.log('ALL NOTE SEARCH & OUTLINE E2E CHECKS PASSED', {
    outlineCountAfterAdd: 7,
    scrollBefore,
    scrollAfter,
    highlightState,
    artifactsDir,
  })
} finally {
  await electronApp.close()
}
