import {
  frame,
  jointAngles,
  visible,
  type ArmMode,
  type Correction,
  type Frame,
  type Point,
  type Shot,
} from './analysis.ts'
import { crossing, separation, type Sample } from './tracking.ts'

export const jointsToEdit = [
  [13, '手肘'],
  [15, '手腕'],
  [11, '肩膀'],
  [23, '髖部'],
  [25, '膝蓋'],
  [27, '腳踝'],
  [19, '食指'],
  [17, '小指'],
  [21, '拇指'],
] as const
export const modes: Record<ArmMode, string> = {
  動態: '前後格一起檢查，排除孤立跳點，保留連續的快速動作。',
  嚴格: '提高肘腕可見度門檻，略過疑似遮擋的肘腕。可用影格會減少。',
  原始: '手臂使用模型當格位置，不做平滑，方便檢查快速出手。',
  原版: '使用原有的單向平滑，方便對照舊紀錄。',
}
export const jointName = (id: number) =>
  (id % 2 ? '左' : '右') + (jointsToEdit.find(([a]) => a === id || a + 1 === id)?.[1] ?? '關節')

function processFrame(frames: Frame[], i: number, w: number, h: number, mode: ArmMode, ball?: Sample) {
  const f = frames[i],
    before = frames[i - 1],
    after = frames[i + 1]
  if (!f.points.length) return f
  const points = f.points.slice()
  const alerts: Record<number, string> = {}
  const blocked: number[] = []
  const d = (a: Point, b: Point) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
  const guarded = mode === '動態' || mode === '嚴格'
  const strict = mode === '嚴格'
  const neighbors =
    before?.points.length &&
    after?.points.length &&
    before.t < f.t &&
    after.t > f.t &&
    after.t - before.t <= 0.2
  for (const id of [13, 14, 15, 16, 17, 18, 19, 20, 21, 22]) {
    const p = f.raw[id]
    if (!p) continue
    const side = id % 2 === 0 ? 1 : 0
    const shoulder = f.raw[11 + side],
      hip = f.raw[23 + side]
    const trunk = visible(shoulder) && visible(hip) ? d(shoulder, hip) : 0
    const arm = id <= 16
    const a = before?.raw[id],
      b = after?.raw[id]
    let reject = false
    let result = mode === '原版' ? points[id] : p
    if (!visible(p) || (strict && p.visibility < 0.75)) {
      if (arm) alerts[id] = '可見度不足'
      reject = strict
    } else {
      if (neighbors && visible(a) && visible(b) && trunk > 0.06 * h) {
        const k = (f.t - before.t) / (after.t - before.t)
        const predicted = { ...p, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
        const error = d(predicted, p) / trunk
        const returning = d(a, b) / trunk < 0.35
        const other = f.raw[id % 2 === 0 ? id - 1 : id + 1]
        if (returning && error > (strict ? 0.3 : 0.45)) {
          if (arm)
            alerts[id] =
              visible(other) && d(predicted, other) < 0.18 * trunk ? '疑似左右對調' : '單格位置跳動'
          reject = true
        } else if (guarded && error < 0.12 && d(a, b) < 0.55 * trunk) {
          // Centered smoothing avoids the delay of a one-sided filter on a fast raise.
          result = { ...p, x: (p.x + predicted.x) / 2, y: (p.y + predicted.y) / 2 }
        }
      }
      if (
        arm &&
        ball &&
        ball.width > 0 &&
        Math.hypot(p.x * w - ball.x, p.y * h - ball.y) < ball.width * (id <= 14 ? 0.48 : 0.27)
      ) {
        alerts[id] ??= id <= 14 ? '手肘與球重疊' : '手腕接近球心'
        if (strict || (id <= 14 && p.visibility < 0.7)) reject = true
      }
      const proximal = f.raw[id - 2]
      if (arm && visible(proximal) && trunk > 0.06 * h && d(proximal, p) < 0.12 * trunk) {
        alerts[id] ??= id <= 14 ? '肩與肘在畫面上過近' : '肘與腕在畫面上過近'
        if (strict) reject = true
      }
    }
    if (guarded && reject) {
      blocked.push(id)
      result = { ...p, visibility: 0 }
    }
    points[id] = result
  }
  return {
    ...f,
    points,
    ...jointAngles(points, w, h),
    alerts: Object.keys(alerts).length ? alerts : undefined,
    blocked: blocked.length ? blocked : undefined,
  }
}

export function reviewFrames(frames: Frame[], w: number, h: number, mode: ArmMode, track: Sample[] = []) {
  const balls = new Map(track.map((b) => [b.index, b]))
  return frames.map((_, i) => processFrame(frames, i, w, h, mode, balls.get(i)))
}

function applyEdits(f: Frame, edits: Record<number, Correction>, w: number, h: number) {
  if (!Object.keys(edits).length) return f
  const points = f.points.slice()
  for (const [key, edit] of Object.entries(edits)) {
    const id = Number(key)
    const original = points[id]
    points[id] = edit ? { ...edit, visibility: 1, z: original?.z ?? 0 } : { ...original, visibility: 0 }
  }
  return {
    ...f,
    points,
    edits,
    blocked: f.blocked?.filter((id) => !(id in edits)),
    ...jointAngles(points, w, h),
  }
}

// Replay the original observations, never filter previously edited coordinates.
export function rebuildPose(s: Shot, mode: ArmMode, index?: number, changes?: Record<number, Correction>) {
  const base: Frame[] = []
  for (const f of s.frames) base.push(frame(f.t, f.raw, f.world, s.w, s.h, base.at(-1)))
  const frames = reviewFrames(base, s.w, s.h, mode, s.suggestions?.track).map((f, i) =>
    applyEdits(f, (i === index ? changes : s.frames[i].edits) ?? {}, s.w, s.h),
  )
  return { frames, armMode: mode, suggestions: refreshEvents(s.suggestions, frames, s.hand, s.w, s.h) }
}

export function refreshEvents(
  suggestions: Shot['suggestions'],
  frames: Frame[],
  hand: Shot['hand'],
  w: number,
  h: number,
) {
  if (!suggestions) return undefined
  const { track, rim } = suggestions
  const release = separation(track, frames, hand, w, h)
  return { ...suggestions, release, ...crossing(track, rim, release, frames) }
}

export function editJoint(s: Shot, i: number, id: number, edit: Correction | undefined) {
  const f = s.frames[i]
  if (!f?.points[id] || !jointsToEdit.some(([base]) => base === id || base + 1 === id)) return null
  if (
    edit &&
    (![edit.x, edit.y].every(Number.isFinite) || edit.x < 0 || edit.x > 1 || edit.y < 0 || edit.y > 1)
  )
    return null
  const changes = { ...f.edits }
  if (edit === undefined) {
    delete changes[id]
    return rebuildPose(s, s.armMode ?? '原版', i, changes)
  }
  // The filter only reads raw observations. A manual point is local to this frame.
  changes[id] = edit
  const frames = s.frames.slice()
  frames[i] = applyEdits(f, changes, s.w, s.h)
  return { frames, suggestions: refreshEvents(s.suggestions, frames, s.hand, s.w, s.h) }
}
