import { visible, type Shot, type Point } from './analysis.ts'
import { timeScale } from './motion.ts'

// A screen-space change of direction, not a signed anatomical wrist angle.
export function handPose(s: Shot, i: number | null) {
  if (i == null || !s.frames[i]) return null
  const side = s.hand === '右手' ? 1 : 0
  const [elbow, wrist, pinky, index, thumb] = [13, 15, 17, 19, 21].map((id) => s.frames[i].points[id + side])
  if (![elbow, wrist, pinky, index].every(visible)) return null
  const tip = { x: (index.x + pinky.x) / 2, y: (index.y + pinky.y) / 2 }
  const delta = (a: Point, b: Pick<Point, 'x' | 'y'>) => [(b.x - a.x) * s.w, (b.y - a.y) * s.h]
  const [x, y] = delta(elbow, wrist),
    [u, v] = delta(wrist, tip)
  const arm = Math.hypot(x, y),
    hand = Math.hypot(u, v)
  if (arm < Math.max(6, Math.min(s.w, s.h) * 0.035) || hand < Math.max(3, arm * 0.08) || hand > arm)
    return null
  const bend = (Math.atan2(Math.abs(x * v - y * u), x * u + y * v) * 180) / Math.PI
  return { elbow, wrist, index, pinky, thumb: visible(thumb) ? thumb : null, bend }
}

export function handSamples(s: Shot) {
  const r = s.release,
    scale = timeScale(s.speed)
  if (r == null) return []
  const origin = s.frames[r].t
  return [-0.1, 0, 0.1].map((offset) => {
    const missing = { offset, frame: null, elapsed: null, bend: null }
    if (!scale && offset !== 0) return missing
    const elapsed = (i: number) => (s.frames[i].t - origin) * (scale ?? 1)
    const frame =
      offset === 0
        ? r
        : s.frames.reduce(
            (best, _, i) => (Math.abs(elapsed(i) - offset) < Math.abs(elapsed(best) - offset) ? i : best),
            r,
          )
    if (Math.abs(elapsed(frame) - offset) > 0.05) return missing
    return { offset, frame, elapsed: elapsed(frame), bend: handPose(s, frame)?.bend ?? null }
  })
}
