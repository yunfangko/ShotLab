import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frame } from '../src/analysis.ts'
import { candidates, components, crossing, mergeTrack, separation } from '../src/tracking.ts'

const w = 360,
  h = 300
function synthetic(n: number, show = true) {
  const rgb = new Uint8ClampedArray(w * h * 4)
  const center = { x: 36 + n * 10, y: Math.round(175 - 24 * n + 1.5 * n * n) }
  function paint(x: number, y: number) {
    rgb.set([218, 74, 23, 255], 4 * (y * w + x))
  }
  if (show)
    for (let i = -5; i <= 5; i++)
      for (let j = -5; j <= 5; j++) if (i * i + j * j <= 25) paint(center.x + i, center.y + j)
  for (let x = 156; x <= 185; x++) for (let y = 125; y < 127; y++) paint(x, y)
  return components(rgb, w, h, 1)
}
function scenario(missing: number[] = []) {
  const frames = Array.from({ length: 18 }, (_, i) => {
    const f = frame(i * 0.05, [], [], w, h)
    f.points[16] = { x: 36 / w, y: 175 / h, z: 0, visibility: 1 }
    f.points[12] = { x: 30 / w, y: 210 / h, z: 0, visibility: 1 }
    return f
  })
  const obs = frames.map((_, i) => synthetic(i, !missing.includes(i)))
  const review = candidates(obs, frames, '右手', w, h, 0)
  return { review, frames, obs }
}
test('moving orange pixels and a stable rim produce a reviewable track and a downward crossing', () => {
  const { review } = scenario()
  assert.equal(review.track.length, 18)
  assert.equal(review.release, 1)
  assert.equal(review.outcome, '命中')
  assert.equal(review.crossing, 14)
  assert.equal(review.rim?.width, 30)
  for (const p of review.track) assert.ok(Math.abs(p.x - (36 + p.index * 10)) <= 1)
})
test('unobserved pixels are never emitted and large gaps suppress a decision', () => {
  const { review } = scenario([5, 13, 14, 15])
  assert.ok(review.track.every((p) => ![5, 13, 14, 15].includes(p.index)))
  assert.equal(review.outcome, '未知')
})
test('lateral miss, borderline offset and absent hand or rim', () => {
  const { review, frames } = scenario()
  const { track, rim, release } = review
  assert.equal(crossing(track, { ...rim!, x: 136 }, release, frames).outcome, '未中')
  assert.equal(crossing(track, { ...rim!, x: 158 }, release, frames).outcome, '未知')
  assert.equal(crossing(track, null, release, frames).outcome, '未知')
  assert.equal(crossing(track, rim, null, frames).outcome, '未知')
  assert.equal(separation(track, frames, '左手', w, h), null)
})
test('approved samples keep provenance and do not overwrite manual coordinates or pass contact', () => {
  const { review } = scenario()
  const f = mergeTrack({ points: { 3: { x: 11, y: 12 } }, contact: 12 }, review.track, 1)
  assert.deepEqual(f.points[3], { x: 11, y: 12 })
  assert.equal(f.points[5].source, 'color')
  assert.equal(f.points[0], undefined)
  assert.equal(f.points[12], undefined)
})
test('stationary orange blob and isolated rim do not become a shot', () => {
  const { frames } = scenario()
  const obs = frames.map(() => synthetic(0))
  for (const row of obs.slice(2)) row.rims = []
  const result = candidates(obs, frames, '右手', w, h, 0)
  assert.equal(result.track.length, 0)
  assert.equal(result.rim, null)
  assert.equal(result.outcome, '未知')
})
