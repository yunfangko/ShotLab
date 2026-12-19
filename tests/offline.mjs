import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const base = process.argv.includes('--subpath') ? '/ShotLab/' : '/'
const server = await preview({ base, preview: { host: '127.0.0.1', port: 5196 }, logLevel: 'error' })
let browser
try {
  const origin = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
    args: ['--use-fake-device-for-media-stream'],
  })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.setDefaultTimeout(12000)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto(origin)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 60000 })
  await click('設定')
  await page.getByText(/離線資源已備妥/).waitFor()
  await click('關閉')
  await ctx.setOffline(true)
  await page.reload()
  await page.locator('.hero img').evaluate((img) => img.decode())
  const before = await page.evaluate(async () => {
    const keys = await caches.keys()
    return (await (await caches.open(keys.find((k) => k.startsWith('shotlab-')))).keys()).map(
      (r) => r.url,
    )
  })
  assert.ok(before.some((p) => p.endsWith('/models/efficientdet_lite0_int8.tflite')))
  assert.equal(before.filter((p) => p.includes('/models/')).length, 3)
  console.log('Offline reload and cached assets', before.length)
  const file = {
    name: 'test.webm',
    mimeType: 'video/webm',
    buffer: await readFile('tmp/ShotLab-synthetic-test.webm'),
  }
  await page.locator('main > input[type=file]').setInputFiles(file)
  await click('開始分析')
  await page.getByRole('button', { name: '自動偵測' }).waitFor({ timeout: 40000 })
  await click('自動偵測')
  const text = await page.locator('.review').innerText()
  assert.match(text, /EfficientDet-Lite0/)
  assert.match(text, /16 次有球體候選/)
  assert.equal(await page.locator('aside .orange').count(), 0)
  await click('標記出手')
  const adopt = page.getByRole('button', { name: /採用 \d+ 個球心/ })
  await adopt.click()
  await click('前往球路分析修正或復原')
  assert.ok((await page.locator('.dots button').count()) > 0)
  await page.getByTitle('復原標記').click()
  assert.equal(await page.locator('.dots button').count(), 0)
  const after = await page.evaluate(async () => {
    const keys = await caches.keys()
    return (await (await caches.open(keys.find((k) => k.startsWith('shotlab-')))).keys()).map(
      (r) => r.url,
    )
  })
  assert.deepEqual(before.sort(), after.sort())
  console.log('Offline inference + manual review + undo PASS')
  page.on('dialog', (d) => d.accept())
  await page.getByTitle('返回').click()
  await page.evaluate(() => {
    window.allowFake = false
    navigator.mediaDevices.getUserMedia = async (options) => {
      if (options.audio !== false || !window.allowFake) throw Error('deny')
      const track = new MediaStreamTrackGenerator({ kind: 'video' })
      const writer = track.writable.getWriter()
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 240
      const pen = canvas.getContext('2d')
      let i = 0
      const clock = setInterval(() => {
        if (track.readyState === 'ended') {
          clearInterval(clock)
          return
        }
        pen.fillStyle = i % 2 ? '#197689' : '#945612'
        pen.fillRect(0, 0, 320, 240)
        const frame = new VideoFrame(canvas, { timestamp: i++ * 66667, duration: 66667 })
        writer
          .write(frame)
          .catch(() => clearInterval(clock))
          .finally(() => frame.close())
      }, 66)
      window.fakeTrack = track
      return new MediaStream([track])
    }
  })
  await click('拍攝影片')
  await click('啟用相機')
  await page.getByText(/無法開啟相機/).waitFor()
  await click('關閉相機')
  await page.evaluate(() => {
    window.allowFake = true
  })
  await click('拍攝影片')
  await click('啟用相機')
  await click('開始錄影')
  await page.waitForTimeout(500)
  await click('關閉相機')
  await page.waitForFunction(() => window.fakeTrack.readyState === 'ended')
  assert.equal(await page.locator('.editor').count(), 0)
  await click('拍攝影片')
  await click('啟用相機')
  await click('開始錄影')
  await page.waitForTimeout(1600)
  await page.getByRole('button', { name: /停止並分析/ }).click()
  await page.waitForFunction(() => window.fakeTrack.readyState === 'ended')
  await page.waitForFunction(
    () => document.querySelector('.editor video')?.duration > 0 || document.querySelector('[role=alert]'),
  )
  if (await page.locator('[role=alert]').count())
    throw Error(await page.locator('[role=alert]').first().innerText())
  const clip = await page.locator('.editor video').evaluate((v) => [v.duration, v.videoWidth, v.videoHeight])
  assert.ok(Number.isFinite(clip[0]) && clip[0] > 0 && clip[1] > 0)
  assert.deepEqual(errors, [])
  console.log('Offline virtual camera denial, cancel, track shutdown and clip import PASS', clip)
} finally {
  await browser?.close()
  server.httpServer.close()
}
