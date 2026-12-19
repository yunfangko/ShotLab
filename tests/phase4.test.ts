import test from 'node:test'
import assert from 'node:assert/strict'
import { connections, defaults, frame, neck, pelvis, skeletonLinks, type Shot } from '../src/analysis.ts'
import { centerAnchor, neckAnchor } from '../src/technique.ts'
import { handPose, handSamples } from '../src/hand.ts'
import { stability } from '../src/stability.ts'
import { timingCheck, twoViews } from '../src/multiview.ts'

function sample(left = false) {
  const hand = left ? '左手' : '右手'
  const frames = [0, 0.1, 0.2, 0.3, 0.4].map((t) => {
    const f = frame(t, [], [], 1280, 720)
    const point = (x: number, y: number) => ({ x, y, z: 0, visibility: 1 })
    f.points[11] = point(0.3, 0.3)
    f.points[12] = point(0.5, 0.3)
    f.points[23] = point(0.45, 0.6)
    f.points[24] = point(0.55, 0.6)
    const i = left ? 0 : 1
    f.points[13 + i] = point(0.5, 0.4)
    f.points[15 + i] = point(0.5, 0.2)
    f.points[17 + i] = point(0.53, 0.21)
    f.points[19 + i] = point(0.53, 0.19)
    return f
  })
  return { ...defaults, id: 'a', hand, frames, w: 1280, h: 720, release: 2, motion: { extension: 1 } } as Shot
}

test('左右手簡易骨架都完整連接手腳及頸部，雙耳不足時只畫到頸根', () => {
  for (const left of [false, true]) {
    const s = sample(left)
    const links = skeletonLinks(s.hand, true)
    const d = left ? 0 : 1
    for (const [a, b] of [
      [11, 13],
      [13, 15],
      [23, 25],
      [25, 27],
    ]) {
      assert.ok(links.some(([x, y]) => x === a + d && y === b + d))
    }
    assert.equal(neckAnchor(s, 2), null)
    s.frames[2].points[7] = { x: 0.37, y: 0.15, z: 0, visibility: 1 }
    s.frames[2].points[8] = { x: 0.43, y: 0.15, z: 0, visibility: 1 }
    assert.deepEqual(neckAnchor(s, 2)?.p, { x: 0.4, y: 0.24 })
  }
})
test('兩種骨架共用雙肩與雙髖中點，缺一側不擅自偏移', () => {
  const { frames } = sample()
  assert.ok(connections.some(([a, b]) => a === neck && b === pelvis))
  assert.deepEqual(centerAnchor(frames, 2, 11)?.p, { x: 0.4, y: 0.3 })
  assert.deepEqual(centerAnchor(frames, 2, 23)?.p, { x: 0.5, y: 0.6 })
  frames[2].points[11].visibility = 0
  assert.equal(centerAnchor(frames, 2, 11), null)
  frames.forEach((f) => (f.t /= 3))
  assert.equal(centerAnchor(frames, 2, 11)?.estimated, true)
})
test('手腕只用可見的投籃手，按倍率定位，不以鄰格補值', () => {
  for (const left of [true, false]) {
    const s = sample(left)
    assert.equal(handPose(s, 2)?.bend, 90)
    assert.deepEqual(
      handSamples(s).map((v) => v.frame),
      [1, 2, 3],
    )
    assert.deepEqual(
      handSamples({ ...s, speed: '慢動作 1/2' }).map((v) => v.frame),
      [0, 2, 4],
    )
    assert.deepEqual(
      handSamples({ ...s, speed: '未知' }).map((v) => v.frame),
      [null, 2, null],
    )
    s.frames[2].points[left ? 19 : 20].visibility = 0
    assert.equal(handSamples(s)[1].bend, null)
    assert.equal(stability([s, sample(left)]).metrics.find((m) => m.key === 'wrist')!.n, 1)
  }
})
test('雙機位核對第二個時間點，拒絕同片不同球或混合投籃手', () => {
  const a = sample(),
    b = { ...sample(), id: 'b', view: '正面' }
  assert.ok(twoViews([a, b]))
  assert.ok(!twoViews([a, { ...b, hand: '左手' }]))
  assert.ok(
    !twoViews([
      { ...a, sessionId: '1' },
      { ...b, sessionId: '1' },
    ]),
  )
  assert.equal(timingCheck(a, b, 2), 0)
  assert.ok(Math.abs(timingCheck(a, b, 3)! - 100) < 1e-6)
  assert.equal(timingCheck(a, b, 1), null)
  assert.equal(timingCheck(a, { ...b, speed: '未知' }, 2), null)
})
