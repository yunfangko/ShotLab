import test from 'node:test'
import assert from 'node:assert/strict'
import { angle, frame, defaults, smooth, indexAt, csv, type Shot } from '../src/analysis.ts'
const p = (x: number, y: number, visibility = 1) => ({ x, y, z: 0, visibility })
const close = (actual: number | null, want: number) =>
  assert.ok(actual != null && Math.abs(actual - want) < 1e-6)
const triple = [p(0.75, 0.5), p(0.5, 0.5), p(0.75, 1)]
test('45, 90, 180 and true zero in pixel coordinates', () => {
  close(angle(triple, 800, 400), 45)
  close(angle([p(0, 1), p(0, 0), p(1, 0)], 800, 400), 90)
  close(angle([p(0, 0), p(0.5, 0.5), p(1, 1)], 800, 400), 180)
  close(angle([p(0, 0), p(1, 1), p(0.5, 0.5)], 800, 400), 0)
})
test('mirror, 90-degree rotation, crop and letterbox preserve angle', () => {
  close(
    angle(
      triple.map(({ x, y }) => p(1 - x, y)),
      800,
      400,
    ),
    45,
  )
  close(
    angle(
      triple.map(({ x, y }) => p(1 - y, x)),
      400,
      800,
    ),
    45,
  )
  close(
    angle(
      triple.map(({ x, y }) => p(2 * x - 0.5, y)),
      400,
      400,
    ),
    45,
  )
  close(
    angle(
      triple.map(({ x, y }) => p(x, y * 0.5 + 0.25)),
      800,
      800,
    ),
    45,
  )
})
test('missing, hidden and zero-length joints', () => {
  assert.equal(angle([], 10, 10), null)
  assert.equal(angle([p(1, 1, 0.3), ...triple], 10, 10), null)
  assert.equal(angle([p(0, 0), p(0, 0), p(1, 1)], 10, 10), null)
})
test('smoothing resets across gaps and hidden joints', () => {
  assert.deepEqual(smooth([p(1, 1)], [p(0, 0)], 0.2), [p(1, 1)])
  assert.deepEqual(smooth([p(1, 1)], [p(0, 0, 0.2)], 0.03), [p(1, 1)])
  assert.ok(smooth([p(1, 1)], [p(0, 0)], 0.03)[0].x < 1)
})
test('irregular timestamps stay aligned with current frame', () => {
  const frames = [0.52, 0.561, 0.62, 0.635, 1.42].map((t) => ({ t }))
  assert.deepEqual(
    [0, 0.52, 0.56, 0.561, 0.62, 0.622, 1, 2].map((t) => indexAt(frames, t)),
    [0, 0, 0, 1, 2, 2, 3, 4],
  )
})
test('both hands, CSV missing vs zero, user data quoting', () => {
  const raw = Array.from({ length: 33 }, () => p(0, 0))
  raw[12] = p(1, 1)
  raw[14] = p(0, 0)
  raw[16] = p(0.5, 0.5)
  raw[23] = raw[24] = p(0, 0, 0)
  const first = frame(0, raw, [], 800, 400)
  assert.equal(first.右手[0], 0)
  assert.equal(first.左手[0], null)
  const s = {
    ...defaults,
    id: 'test',
    date: 0,
    frames: [first, frame(0.5, [], [], 800, 400)],
    release: null,
    note: '=cmd,"notes"',
    outcome: '未知',
  } as unknown as Shot
  assert.ok(csv([s], false).includes('未標記出手'))
  s.release = 0
  assert.ok(csv([s], true).includes('"0.0"'))
  assert.ok(csv([s], true).includes('未偵測到人體'))
  assert.ok(csv([s], false).includes("'=cmd,"))
})
test('offscreen and inverted torso measurements are excluded', () => {
  assert.equal(angle([p(1.1, 0.1), ...triple], 800, 400), null)
  const raw = Array.from({ length: 33 }, () => p(0.4, 0.5))
  raw[11] = p(0.4, 0.7)
  const result = frame(0, raw, [], 800, 400)
  assert.equal(result.raw.length, 33)
  assert.equal(result.points.length, 0)
  assert.ok(result.右手.every((x) => x === null))
})
