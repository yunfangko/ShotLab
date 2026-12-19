import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frame, type Frame, type Point, type Shot } from '../src/analysis.ts'
import { drawablePoint, parallelAtRelease, releaseAngles, oblique } from '../src/technique.ts'
import { reviewFrames, editJoint, rebuildPose } from '../src/poseReview.ts'

function sample(change: (p: Point[], i: number) => void = () => {}) {
  const frames: Frame[] = []
  for (let i = 0; i < 3; i++) {
    const raw = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
    for (const side of [0, 1]) {
      const x = 0.4 + 0.2 * side
      for (const [id, y] of [
        [11, 0.3],
        [13, 0.4],
        [15, 0.18],
        [23, 0.6],
        [25, 0.75],
        [27, 0.92],
      ]) {
        Object.assign(raw[id + side], { x: x + (id === 13 ? 0.1 : 0), y })
      }
    }
    change(raw, i)
    frames.push(frame(i / 30, raw, structuredClone(raw), 1000, 1000, frames.at(-1)))
  }
  return { frames, w: 1000, h: 1000, release: 1, hand: '右手', view: oblique, armMode: '動態' } as Shot
}

test('a one-frame wrist swap is flagged on both sides without filling in the rejected joint', () => {
  for (const mirror of [true, false]) {
    const s = sample((raw, i) => {
      if (mirror) for (const p of raw) p.x = 1 - p.x
      if (i === 1) [raw[15], raw[16]] = [raw[16], raw[15]]
    })
    const original = structuredClone(s)
    const frames = reviewFrames(s.frames, s.w, s.h, '動態')
    for (const id of [15, 16]) {
      assert.equal(frames[1].alerts?.[id], '疑似左右對調')
      assert.equal(drawablePoint(frames, 1, id), null)
    }
    assert.equal(frames[1].左手[0], null)
    assert.equal(frames[1].右手[0], null)
    assert.notEqual(frames[1].右手[1], null)
    assert.deepEqual(s, original)
    assert.deepEqual(rebuildPose(s, '原始').frames[1].points[15], s.frames[1].raw[15])
  }
})

test('centered review follows fast continuous movement and ignores invalid neighbors', () => {
  const s = sample((raw, i) => {
    raw[16].y = 0.75 - i * 0.25
  })
  assert.ok(s.frames[1].points[16].y > 0.5)
  assert.equal(rebuildPose(s, '動態').frames[1].points[16].y, 0.5)
  assert.deepEqual(rebuildPose(s, '原版').frames[1].points, s.frames[1].points)
  const invalid = sample((raw, i) => {
    if (i === 1) raw[16].x = 0.9
    if (i === 0) raw[11].y = 0.9
  })
  assert.equal(rebuildPose(invalid, '動態').frames[1].alerts, undefined)
})

test('overlap, short projected segments and visibility are reviewed separately', () => {
  const s = sample((raw) => {
    raw[13].visibility = 0.65
    raw[15] = { ...raw[13], visibility: 1 }
  })
  const track = [{ index: 1, x: 700, y: 400, width: 90, score: 0.93, source: 'model' as const }]
  const dynamic = reviewFrames(s.frames, s.w, s.h, '動態', track)[1]
  assert.equal(dynamic.alerts?.[14], '手肘與球重疊')
  assert.equal(dynamic.alerts?.[15], '肘與腕在畫面上過近')
  assert.equal(dynamic.blocked, undefined)
  const strict = reviewFrames(s.frames, s.w, s.h, '嚴格', track)[1]
  assert.equal(strict.alerts?.[13], '可見度不足')
  assert.deepEqual(strict.blocked, [13, 14, 15])
  assert.equal(strict.右手[0], null)
  assert.equal(strict.左手[0], null)
})

test('edits are local, reversible and override filtering without inventing depth', () => {
  const s = sample()
  const original = structuredClone(s)
  const point = { x: 0.73, y: 0.46 }
  const edited = { ...s, ...editJoint(s, 1, 14, point) }
  assert.deepEqual(s, original)
  assert.notEqual(edited.frames[1].右手[0], s.frames[1].右手[0])
  assert.deepEqual(edited.frames[1].左手, s.frames[1].左手)
  assert.equal(releaseAngles(edited)[0], null)
  assert.notEqual(releaseAngles(edited)[1], null)
  assert.notEqual(parallelAtRelease(edited).angle, null)
  const changed = { ...edited, ...rebuildPose(edited, '嚴格') }
  assert.deepEqual(changed.frames[1].edits?.[14], point)
  assert.equal(changed.frames[0].edits, undefined)
  const shoulder = { ...changed, ...editJoint(changed, 1, 11, { x: 0.45, y: 0.31 }) }
  assert.equal(parallelAtRelease(shoulder).angle, null)
  assert.notEqual(parallelAtRelease({ ...shoulder, view: '側面' }).angle, null)
  const hidden = { ...changed, ...editJoint(changed, 1, 14, null) }
  assert.equal(drawablePoint(hidden.frames, 1, 14), null)
  const gap = structuredClone(hidden.frames[1])
  gap.t = 0.05
  delete gap.edits
  assert.equal(drawablePoint([hidden.frames[0], hidden.frames[1], gap, hidden.frames[2]], 2, 14), null)
  assert.equal(hidden.frames[1].右手[0], null)
  const restored = { ...hidden, ...editJoint(hidden, 1, 14, undefined) }
  assert.deepEqual(restored.frames[1].points, s.frames[1].points)
  assert.deepEqual(releaseAngles(restored), releaseAngles(s))
  assert.equal(editJoint(s, 1, 14, { x: NaN, y: 0 }), null)
  assert.equal(editJoint(s, 1, 14, { x: 1.01, y: 0 }), null)
  assert.equal(editJoint(s, 1, 1, point), null)
})
