// Research fixture only: simulated aligned pinhole cameras, same focal
// length, principal point at (0,0), no distortion, positions in metres.
import test from 'node:test'
import assert from 'node:assert/strict'

type World = [number, number, number]
type Pixel = [number, number]
const baseline = 1.2
const project = ([x, y, z]: World, cameraX: number): Pixel => [(1000 * (x - cameraX)) / z, (1000 * y) / z]
const reference: World = [0, 0, 4]
const focal = ((project(reference, 0)[0] - project(reference, baseline)[0]) * reference[2]) / baseline
function reconstruct(a: Pixel, b: Pixel) {
  const disparity = a[0] - b[0]
  if (disparity <= 1 || Math.abs(a[1] - b[1]) > 2) return null
  const z = (focal * baseline) / disparity
  return [(a[0] * z) / focal, ((a[1] + b[1]) * z) / (2 * focal), z]
}
test('研究用雙機位：以已知距離標定，獨立測點核對三維誤差與像素偏移', () => {
  const targets: World[] = [
    [0.3, 0.5, 3],
    [-0.8, 1.8, 6],
    [1.1, 2.4, 8],
  ]
  for (const target of targets) {
    const a = project(target, 0),
      b = project(target, baseline)
    const result = reconstruct(a, b)!
    assert.ok(Math.hypot(...result.map((v, i) => v - target[i])) < 1e-9)
    const noisy = reconstruct(a, [b[0] + 1, b[1]])!
    assert.ok(noisy[2] - target[2] > 0.007 && noisy[2] - target[2] < 0.054)
    assert.equal(reconstruct(a, [b[0], b[1] + 5]), null)
    assert.equal(reconstruct(a, a), null)
  }
})
