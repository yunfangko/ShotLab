import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
await mkdir('tmp', { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 5191, hmr: false }, logLevel: 'error' })
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  const errors = [],
    requests = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') console.log(msg.text().slice(0, 200))
  })
  const origin = server.resolvedUrls.local[0]
  page.on('request', (r) => {
    if (!r.url().startsWith(origin) && !r.url().startsWith('blob:') && !r.url().startsWith('data:'))
      requests.push(r.url())
  })
  page.on('dialog', (d) => d.accept())
  await page.goto(origin)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = async (name) => btn(name).click({ timeout: 4500 })
  async function shot(name, w, h) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(180)
    await page.screenshot({ path: 'tmp/' + name + '.png', fullPage: true })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      w,
      'horizontal overflow: ' + name,
    )
  }
  await page.locator('.hero img').evaluate((e) => e.decode())
  await shot('desktop', 1440, 960)
  await shot('mobile', 390, 844)
  await shot('tablet', 820, 1080)
  await click('拍攝指南')
  await click('關閉')
  await click('設定')
  await click('儲存設定')
  // Synthetic numbered frames. No real player or measured shot is implied.
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 640
    const ctx = c.getContext('2d'),
      image = new Image()
    image.src = '/tests/synthetic-player.png'
    await image.decode()
    const { Output, WebMOutputFormat, BufferTarget, CanvasSource } = await import('/tests/fixture.js')
    const out = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
    const source = new CanvasSource(c, { codec: 'vp8', bitrate: 1500000 })
    out.addVideoTrack(source)
    await out.start()
    for (let i = 0; i < 16; i++) {
      ctx.drawImage(image, 0, 0, c.width, c.height)
      ctx.fillStyle = 'black'
      ctx.font = '24px sans-serif'
      ctx.fillText('TEST ' + i, 30, 50)
      await source.add(i / 12, 1 / 12)
    }
    await out.finalize()
    return Array.from(new Uint8Array(out.target.buffer))
  })
  const file = { name: 'test.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) }
  await writeFile('tmp/ShotLab-synthetic-test.webm', file.buffer)
  console.log('file', bytes.length, bytes.slice(0, 8))
  const upload = () => page.locator('main > input[type=file]').setInputFiles(file)
  await page
    .locator('main > input[type=file]')
    .setInputFiles({ name: 'invalid.webm', mimeType: 'video/webm', buffer: Buffer.from('not video') })
  await page.getByText(/無法播放此格式/).waitFor({ timeout: 5000 })
  await page.getByTitle('返回').click()
  await upload()
  await page.waitForTimeout(550)
  console.log(
    'metadata',
    await page
      .locator('video')
      .evaluate((v) => [v.src, v.duration, v.videoWidth, v.videoHeight, v.error?.message]),
  )
  await shot('setup', 1280, 900)
  await shot('setup-mobile', 390, 844)
  await page.route('**/models/lite.task', (route) => route.abort())
  await click('開始分析')
  await page.getByText(/模型載入失敗/).waitFor({ timeout: 15000 })
  await page.unroute('**/models/lite.task')
  await click('開始分析')
  await click('取消分析')
  await btn('開始分析').waitFor({ timeout: 6000 })
  for (const model of ['lite', 'full']) {
    await page.locator('aside').getByLabel('姿勢模型').selectOption(model)
    await click('開始分析')
    await btn('標記出手').or(page.getByRole('alert')).waitFor({ timeout: 40000 })
    if (await page.getByRole('alert').count()) throw Error(await page.getByRole('alert').innerText())
    console.log(
      model,
      await page.locator('aside').innerText(),
      await page.locator('.playbar .spread').first().innerText(),
    )
    await shot(model + '-mobile', 390, 844)
    await shot(model, 1280, 900)
    await click('自動偵測')
    const review = await page.locator('.review').innerText()
    console.log(
      'Object detector',
      review.split('\n').find((line) => line.includes('EfficientDet')),
    )
    assert.ok(review.includes('EfficientDet-Lite0'))
    await shot('review-mobile', 390, 844)
    await shot('review', 1280, 900)
    await click('關節角度')
    assert.ok(
      (await page.locator('.values strong').allTextContents()).every((x) => x.includes('°')),
      'model did not detect all angles',
    )
    await page.getByLabel('回放速度').selectOption('0.5')
    await page.getByTitle('播放', { exact: true }).click()
    await page.waitForTimeout(300)
    await page.getByTitle('暫停').click()
    assert.ok(await page.locator('video').evaluate((v) => v.currentTime > 0 && v.playbackRate === 0.5))
    await page.getByTitle('下一格').click()
    await page.getByTitle('下一格').click()
    await click('標記出手')
    await click('清除')
    await click('標記出手')
    const stamp = await page.locator('.orange').innerText()
    await page.getByTitle('上一格').click()
    await page.locator('.orange').click()
    assert.ok(stamp.endsWith((await page.locator('.playbar b').first().innerText()).split(' ')[0]))
    if (model === 'full') {
      await click('動作分期')
      await page.getByTitle('上一格', { exact: true }).click()
      await click('此格開始伸展')
      await page.getByTitle('下一格', { exact: true }).click()
      await page.getByTitle('下一格', { exact: true }).click()
      await click('此格落地')
      await page.getByLabel('肘膝角速度曲線').waitFor()
      await shot('motion', 1280, 900)
      await page.locator('.orange').click()
      await click('球路分析')
      const canvas = page.locator('.overlay')
      const mark = async (x, y) =>
        canvas.evaluate(
          (svg, [x, y]) => {
            const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM())
            svg.dispatchEvent(new MouseEvent('click', { clientX: p.x, clientY: p.y, bubbles: true }))
          },
          [x, y],
        )
      for (let n = 0; n < 6; n++) {
        if (n) await page.getByTitle('下一格', { exact: true }).click()
        await mark(360 + n * 45, 140 - 61 * n + 12 * n * n)
      }
      await page.getByTitle('復原標記').click()
      assert.equal(await page.locator('.dots button').count(), 5)
      await mark(585, 135)
      await click('籃框中心')
      await mark(580, 130)
      assert.equal(await page.locator('.dots button').count(), 6)
      await shot('flight', 1280, 900)
      await shot('flight-mobile', 390, 844)
      await page.setViewportSize({ width: 1280, height: 900 })
      await click('儲存與匯出')
      const jsonPromise = page.waitForEvent('download')
      await click('JSON')
      const data = JSON.parse(await readFile(await (await jsonPromise).path(), 'utf8'))
      assert.equal(data.shots[0].trajectory.samples, 6)
      assert.ok(data.shots[0].trajectory.releaseDeg > 0)
      assert.equal(data.shots[0].trajectory.speedMps, null)
      assert.equal(data.shots[0].events.extensionSource, '手動')
      await click('球路分析')
      const mode = page.getByLabel('標記工具')
      await mode.selectOption('origin')
      await mark(60, 540)
      await mode.selectOption('right')
      await mark(236, 540)
      await mode.selectOption('up')
      await mark(60, 364)
      await page.getByLabel('水平長度（m）').fill('0.5')
      await page.getByLabel('垂直長度（m）').fill('0.5')
      await page.locator('.calibration input[type=checkbox]').check()
      await page.getByText('平面出手速度').waitFor({ timeout: 3000 })
      await click('此格起碰框或碰板')
      await page.getByText('手動標記 · 5 格').waitFor({ timeout: 3000 })
      await click('清除截點')
      await page.getByText('手動標記 · 6 格').waitFor({ timeout: 3000 })
      await click('關節角度')
    }
    await click('命中')
    await click('儲存與匯出')
    await page.getByPlaceholder('記下這次出手的感受').fill('測試')
    if (model === 'full') await page.getByLabel('在本機保留原片').check()
    await click('儲存紀錄')
    await btn('已儲存').waitFor({ timeout: 5000 })
    const waitDownload = page.waitForEvent('download')
    await click('逐格 CSV')
    const download = await waitDownload
    await download.saveAs('tmp/' + model + '.csv')
    const csv = await readFile('tmp/' + model + '.csv', 'utf8')
    assert.equal(csv.split('\r\n').length, 17)
    assert.ok(csv.includes('測試') && csv.includes('命中') && csv.includes('手動'))
    await page.reload()
    await click('投籃紀錄')
    await page.locator('.summary').first().click()
    assert.equal(await page.locator('.orange').innerText(), stamp)
    assert.equal(await page.locator('video').count(), model === 'full' ? 1 : 0)
    if (model === 'full') {
      await click('球路分析')
      assert.equal(await page.locator('.dots button').count(), 6)
    }
    if (model === 'lite') {
      await page.locator('.missing input').setInputFiles(file)
      await click('重新選段')
    }
  }
  await click('投籃紀錄')
  for (const box of await page.locator('.record input[type=checkbox]').all()) await box.check()
  await click('雙片比較（2）')
  await page.locator('.consent input').check()
  await page.locator('.comparison .stability').waitFor()
  await page.locator('.comparison .stability').getByRole('button',{name:'發力節奏'}).click()
  assert.equal(await page.locator('.comparison .stability .metricGrid button').count(),6)
  await page.locator('.relink input').setInputFiles(file)
  await page.waitForFunction(() => document.querySelectorAll('.preview video').length === 2)
  await page.getByTitle('同步播放').click()
  await page.waitForTimeout(200)
  await page.getByTitle('同步暫停').click()
  await click('回到出手')
  assert.equal(await page.getByLabel('同步時間軸').inputValue(), '0')
  await shot('compare', 1280, 900)
  await shot('compare-mobile', 390, 844)
  await page.getByTitle('返回紀錄').click()
  await page.getByTitle('只刪除原片').click()
  await page.getByTitle('只刪除原片').waitFor({ state: 'hidden' })
  await page.getByTitle('刪除紀錄').first().click()
  await page.waitForFunction(() => document.querySelectorAll('.summary').length === 1)
  await click('動作分析')
  await page.route('**/models/efficientdet_lite0_int8.tflite', (route) => route.abort())
  await upload()
  await click('開始分析')
  await btn('自動偵測').waitFor({ timeout: 40000 })
  await click('自動偵測')
  assert.match(await page.locator('.review').innerText(), /球體模型未載入/)
  await click('重新選段')
  await page.getByLabel('自動偵測籃球與籃框', { exact: false }).uncheck()
  await click('開始分析')
  await btn('標記出手').waitFor({ timeout: 40000 })
  assert.equal(await btn('自動偵測').count(), 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log('PASS', browser.version())
} finally {
  await browser?.close()
  await server.close()
}
