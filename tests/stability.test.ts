import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, frame, type Shot } from '../src/analysis.ts'
import {
  oblique,
  parallelAtRelease,
  parallelAtCrouch,
  releaseAngles,
  parallelTrace,
} from '../src/technique.ts'
import { stability, describeValues } from '../src/stability.ts'

function pose(theta: number, left = false) {
  const hand = left ? '左手' : '右手'
  const frames = [0, 0.1, 0.2, 0.3, 0.4].map((t, i) => {
    const f = frame(t, [], [], 1280, 720)
    const off = left ? 0 : 1
    const p = (x: number, y: number, z = 0) => ({ x, y, z, visibility: 0.95 })
    for (const [id, x, y, z] of [
      [11, 0, -0.5, 0],
      [13, 0.3, -0.5, 0],
      [15, 0.3, -0.8, 0],
      [23, 0, 0, 0],
      [25, 0, 0.34, 0],
      [27, 0, 0.34 + 0.38 * Math.cos(theta), 0.38 * Math.sin(theta)],
    ]) {
      f.points[id + off] = p(0.5 + x, 0.45 + y * 0.5)
      f.world[id + off] = p(x, y, z)
      if (id === 11 || id === 23) {
        f.points[id + 1 - off] = p(0.4, 0.45 + y * 0.5)
        f.world[id + 1 - off] = p(-0.2, y, z)
      }
    }
    f[hand] = [[90, 100, 110, 120, 160][i], [155, 120, 100, 140, 150][i], 80, 90]
    return f
  })
  return {
    ...defaults,
    hand,
    frames,
    release: 4,
    view: oblique,
    w: 1280,
    h: 720,
    goal: { note: '出手時小腿跟背部平行', tolerance: 10 },
  } as Shot
}

test('投籃側髖肩垂直但中線不同時，側拍、斜拍與多球都以雙側中點為準', () => {
  for (const left of [false, true]) {
    const s = pose(0, left)
    const f = s.frames[4]
    const far = left ? 12 : 11
    f.points[far].x += (0.5 * s.h) / s.w
    f.world[far].z += 1
    const flat = parallelAtRelease({ ...s, view: '側面' })
    assert.ok(Math.abs(flat.angle! - 45) < 1e-6)
    assert.deepEqual(flat.lines?.[0][0], { x: 0.45, y: 0.45 })
    assert.equal(flat.lines?.[0][1].x, (f.points[11].x + f.points[12].x) / 2)
    const angle = parallelAtRelease(s).angle
    assert.ok(Math.abs(angle! - 45) < 1e-6)
    assert.equal(stability([s]).metrics.find((m) => m.key === 'parallel')!.mean, angle)
    f.world[far].visibility = 0
    assert.equal(parallelAtRelease(s).angle, null)
    assert.equal(parallelAtRelease(s).projection, flat.angle)
    f.points[far].visibility = 0
    assert.equal(parallelAtRelease(s).lines, null)
    assert.equal(parallelAtRelease({ ...s, view: '側面' }).angle, null)
  }
})
test('下蹲到離手的追蹤保留缺格，避開補點與片段外資料', () => {
  const s = pose(0)
  s.frames.forEach((f) => (f.t /= 3))
  s.frames[1].points[11].visibility = 0
  s.frames[2].world = pose(Math.PI / 6).frames[2].world
  const trace = parallelTrace(s)!
  assert.equal(trace.valid, 4)
  assert.equal(trace.samples[1].angle, null)
  assert.equal(trace.peak, 2)
  assert.equal(trace.samples[2].angle, parallelAtCrouch(s).angle)
  assert.equal(trace.samples.at(-1)?.angle, parallelAtRelease(s).angle)
  assert.equal(parallelTrace({ ...s, release: null }), null)
  assert.equal(parallelTrace({ ...s, view: '正面' }), null)
  s.motion = { dip: 1, extension: 2 }
  assert.equal(parallelTrace(s)?.start, 1)
})
test('斜拍下蹲取最低點的三維座標，深度不足不計入達標率', () => {
  for (const left of [true, false]) {
    const s = pose(0, left)
    s.frames[2].world = pose(Math.PI / 6, left).frames[2].world
    assert.ok(Math.abs(parallelAtCrouch(s).angle! - 30) < 1e-6)
    assert.equal(parallelAtRelease(s).met, true)
    s.frames[2].world = []
    assert.equal(parallelAtCrouch(s).met, null)
    assert.equal(parallelAtCrouch(s).lines?.length, 2)
  }
})
test('斜拍時投影平行但深度不同，左右手都用 3D 最小夾角', () => {
  for (const left of [true, false]) {
    const s = pose(Math.PI / 6, left)
    const result = parallelAtRelease(s)
    assert.ok(Math.abs(result.angle! - 30) < 1e-6)
    assert.equal(result.met, false)
    assert.equal(parallelAtRelease({ ...s, view: '側面' }).met, true)
    assert.equal(releaseAngles(s)[0], 90)
    assert.equal(parallelAtRelease(pose(0, left)).met, true)
  }
})
test('繞垂直軸旋轉相機不會改變空間角度，深度不足不改用投影達標', () => {
  const s = pose(Math.PI / 9)
  const f = s.frames[4]
  for (const p of f.world) if (p) [p.x, p.z] = [(p.x - p.z) / Math.SQRT2, (p.x + p.z) / Math.SQRT2]
  assert.ok(Math.abs(parallelAtRelease(s).angle! - 20) < 1e-6)
  f.world[28].visibility = 0.1
  assert.equal(parallelAtRelease(s).met, null)
  assert.equal(releaseAngles(s)[1], null)
  assert.equal(releaseAngles(s)[0], 90)
  f.world = []
  assert.equal(parallelAtRelease(s).angle, null)
})
test('統計排除缺失值、單筆不顯示標準差、同值標準差為零', () => {
  const row = (value: number | null) => ({ value, frame: 0 })
  const a = describeValues([row(1), row(2), row(null), row(3)])
  assert.deepEqual([a.n, a.mean, a.sd, a.range], [3, 2, 1, 2])
  assert.equal(describeValues([row(0), row(0)]).sd, 0)
  assert.equal(describeValues([row(1)]).sd, null)
  assert.equal(describeValues([]).mean, null)
})
test('發力時差以膝先達峰為正，依倍率換算，視角不符不合併', () => {
  const s = pose(0)
  const slow = { ...pose(0), speed: '慢動作 1/2' }
  const missing = { ...pose(0), speed: '倍率未知' }
  const metrics = stability([s, slow, missing]).metrics
  const seq = metrics.find((m) => m.key === 'sequence')!
  assert.equal(seq.n, 2)
  assert.ok(Math.abs(seq.mean! - 75) < 1e-6)
  assert.equal(metrics.find((m) => m.key === 'force')!.n, 0)
  assert.equal(metrics.find((m) => m.key === 'elbow')!.n, 3)
  assert.equal(stability([s, { ...s, view: '側面' }]).compatible, false)
})
