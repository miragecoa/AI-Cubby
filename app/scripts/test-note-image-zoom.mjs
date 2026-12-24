import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { basename, join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { captureVisualWindow, normalizeVisualWindow } from './visual-harness.mjs'

const appDir = resolve(import.meta.dirname, '..')
const root = mkdtempSync(join(tmpdir(), 'ai-cubby-zoom-'))
const output = resolve(appDir, '../artifacts/note-wheel', basename(root))
const executablePath = process.argv[2] && resolve(process.argv[2])
mkdirSync(output, { recursive: true })
console.log('Evidence', output)
const dir = join(root, 'profiles/default')
mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(join(dir, 'resources.db'))
db.exec("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT); INSERT INTO settings VALUES ('monitorEnabled','false')")
db.close()
const app = await electron.launch({
  executablePath,
  args: [...(executablePath ? [] : [join(appDir, 'out/main/main.js')]), '--user-data-dir=' + join(root, 'chromium')],
  env: {
    ...process.env, AI_CUBBY_SMOKE: '1', AI_CUBBY_PROFILE_ROOT: root, AI_CUBBY_VISUAL_NON_INTRUSIVE: '1',
    AI_CUBBY_API_BASE: 'http://127.0.0.1:1', ELECTRON_DISABLE_SECURITY_WARNINGS: 'true'
  }
})
let page
const errors = []
const pass = message => console.log('PASS', message)
const nearly = (a, b, tolerance = 1) => assert.ok(Math.abs(a - b) <= tolerance, a + ' != ' + b)
const shot = name => captureVisualWindow(page, join(output, name + '.png'))

try {
  await app.firstWindow()
  const deadline = Date.now() + 15000
  while (!(page = app.windows().find(win => win.url().includes('/renderer/index.html')))) {
    if (Date.now() > deadline) throw new Error('Main window unavailable')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  page.setDefaultTimeout(8000)
  page.on('pageerror', err => errors.push(err.message))
  await normalizeVisualWindow(app, page)
  await page.locator('.mode').nth(1).click()
  await page.locator('.btn-start').click()
  await page.locator('.tb-settings').waitFor()
  const file = await page.evaluate(async () => {
    const { resource } = await window.api.documents.create({ kind: 'note', title: '图片缩放测试' })
    function image(id, width, height) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#18324c'
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#80d6c8'
      ctx.font = '30px sans-serif'
      for (let y = 0; y < height; y += 100) {
        for (let x = 0; x < width; x += 100) ctx.fillText(x/100 + ',' + y/100, x + 16, y + 50)
      }
      return { id, type:'image', src:canvas.toDataURL(), width:35, align:'inline' }
    }
    await window.api.documents.writeNote(resource.id, {
      version: 1, type: 'ai-cubby-note', title: resource.title,
      blocks: [image('wide',1200,600),image('tall',600,1200),{id:'body',type:'text',text:'\n长笔记滚动检查'.repeat(100)}]
    })
    return resource.file_path
  })
  const before = readFileSync(file)
  await page.reload()
  await page.locator('.nav-item').filter({ has:page.locator('.nav-label', { hasText:'文档' }) }).first().click()
  await page.locator('.card, .list-row').filter({hasText:'图片缩放测试'}).first().dblclick()
  const inline = page.locator('.note-flow-image img')
  const dialog = page.locator('.note-image-preview')
  const img = dialog.locator('img')
  const scale = dialog.locator('.preview-scale')
  const body = page.locator('.note-editor-body')
  const scroll = () => body.evaluate(el => el.scrollTop)
  const show = async index => {
    await inline.nth(index).dblclick()
    await img.waitFor()
    assert.equal(await scale.innerText(), '100%')
    return img.boundingBox()
  }
  const fit = await show(0)
  const originalScroll = await scroll()
  nearly(fit.width/fit.height, 2, 0.01)
  await shot('fit')
  pass('double-click opens a fitted landscape image')
  const x = fit.x + fit.width * 0.61, y = fit.y + fit.height * 0.42
  const wheel = async delta => {
    const previous = await scale.textContent()
    await page.evaluate(() => {
      document.addEventListener('wheel', event => {
        window.observedWheel = { x: event.clientX, y: event.clientY, dy: event.deltaY }
      }, { capture: true, once: true })
    })
    await page.mouse.wheel(0, delta)
    await page.waitForFunction(value => document.querySelector('.preview-scale')?.textContent !== value, previous)
    const current = parseInt(await scale.textContent())
    assert.ok(delta < 0 ? current > parseInt(previous) : current < parseInt(previous))
    return page.evaluate(() => window.observedWheel)
  }
  await page.mouse.move(x, y)
  const point = await wheel(-100)
  const enlarged = await img.boundingBox()
  // Electron reports wheel deltas in CSS pixels, which vary with window zoom.
  assert.ok(enlarged.width > fit.width && point.dy < 0)
  const ratio = enlarged.width / fit.width
  nearly(enlarged.x + (point.x - fit.x) * ratio, point.x)
  nearly(enlarged.y + (point.y - fit.y) * ratio, point.y)
  await shot('zoom')
  pass('wheel zoom anchors the point under the pointer')
  await page.mouse.down()
  await page.mouse.move(x + 32, y + 22, { steps: 4 })
  await page.mouse.up()
  const moved = await img.boundingBox()
  nearly(moved.x, enlarged.x + 32)
  nearly(moved.y, enlarged.y + 22)
  pass('drag pans zoomed image')
  await wheel(100)
  assert.equal(await scale.innerText(), '100%')
  await wheel(100)
  const reduced = await img.boundingBox()
  nearly(reduced.width, fit.width / ratio)
  assert.equal(await scroll(), originalScroll)
  pass('zoom out without scrolling the editor')
  await scale.click()
  nearly((await img.boundingBox()).x, fit.x)
  await dialog.locator('.preview-controls button').last().click()
  assert.equal(await scale.innerText(),'125%')
  await img.dblclick()
  assert.equal(await scale.innerText(),'100%')
  pass('reset by percentage and double-click')
  for (const [deltaY, value] of [[-1000,'1000%'],[1000,'10%']]) {
    const prevented = await dialog.evaluate((el, deltaY) => {
      let stopped = true
      for(let i=0;i<20;i++) {
        const event = new WheelEvent('wheel', {deltaY,clientX:10,clientY:10,bubbles:true,cancelable:true})
        el.dispatchEvent(event)
        stopped &&= event.defaultPrevented
      }
      return stopped
    },deltaY)
    assert.ok(prevented)
    assert.equal(await scale.innerText(), value)
  }
  pass('wheel events are consumed and bounded')
  await img.click()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.preview-controls')).opacity === '0')
  await page.mouse.move(65, 65)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.preview-controls')).opacity === '1')
  pass('controls hide when idle and return on pointer movement')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state:'detached' })
  assert.equal(await inline.count(),2)
  assert.equal(await scroll(),originalScroll)
  const portrait = await show(1)
  nearly(portrait.height/portrait.width,2,0.01)
  await page.mouse.move(portrait.x+portrait.width/2,portrait.y+portrait.height/2)
  await wheel(-100)
  const portraitZoom = await scale.innerText()
  await page.setViewportSize({width:950,height:660})
  await page.waitForFunction(() => document.querySelector('.note-image-preview img').offsetHeight === document.querySelector('.note-image-preview').clientHeight - 64)
  assert.equal(await scale.innerText(),portraitZoom)
  await shot('portrait')
  pass('Escape and switching images reset the view, resizing preserves zoom')
  await dialog.locator('.note-image-preview-close').click()
  await dialog.waitFor({state:'detached'})
  await show(0)
  await dialog.click({ position:{x:5,y:5} })
  await dialog.waitFor({state:'detached'})
  assert.equal(await page.locator('.note-editor-dirty').count(),0)
  assert.equal(await inline.count(),2)
  assert.deepEqual(readFileSync(file),before)
  assert.deepEqual(errors,[])
  pass('close button and backdrop work without changing the note or its image blocks')
} catch (error) {
  if (page && !page.isClosed()) await shot('failure').catch(()=>{})
  console.error(errors)
  throw error
} finally { await app.close() }
