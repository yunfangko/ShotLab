import { visible, threshold, jointIds, type Point, type Frame, type Shot, type Hand } from './analysis.ts'
import { crouch, describeMotion, timeScale } from './motion.ts'

export const defaultGoal = { note: '', tolerance: 10 }
export const ballOptions = [
  { name: '斯伯丁 5 號', grams: 482, range: '16–18 oz' },
  { name: '斯伯丁 6 號', grams: 539, range: '18–20 oz' },
  { name: '斯伯丁 7 號', grams: 595, range: '20–22 oz' },
]

// Visual repair only. Require bracketing observations and limit both gap and displacement.
export function drawablePoint(frames: Frame[], i: number, id: number) {
  if (frames[i].edits?.[id] === null || frames[i].blocked?.includes(id)) return null
  const p = frames[i].points[id]
  if (visible(p)) return { p, estimated: false }
  let a = i - 1,
    b = i + 1
  while (a >= 0 && frames[i].t - frames[a].t <= 0.15 && !visible(frames[a].points[id])) {
    if (frames[a].edits?.[id] === null || frames[a].blocked?.includes(id)) return null
    a--
  }
  while (b < frames.length && frames[b].t - frames[i].t <= 0.15 && !visible(frames[b].points[id])) {
    if (frames[b].edits?.[id] === null || frames[b].blocked?.includes(id)) return null
    b++
  }
  if (a < 0 || b >= frames.length) return null
  const x = frames[a].points[id],
    y = frames[b].points[id],
    dt = frames[b].t - frames[a].t
  if (dt <= 0 || dt > 0.15 || !visible(x) || !visible(y) || Math.hypot(x.x - y.x, x.y - y.y) > 0.2)
    return null
  const k = (frames[i].t - frames[a].t) / dt
  return { p: { x: x.x + (y.x - x.x) * k, y: x.y + (y.y - x.y) * k }, estimated: true }
}

export const oblique = '斜側面 45°'

type XY = Pick<Point, 'x' | 'y'>
function midpoint(a: XY, b: XY) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}
export function centerAnchor(frames: Frame[], i: number, left: 7 | 11 | 23) {
  const a = drawablePoint(frames, i, left)
  const b = drawablePoint(frames, i, left + 1)
  if (!a || !b) return null
  return {
    p: midpoint(a.p, b.p),
    estimated: a.estimated || b.estimated,
  }
}

// Drawing only. The pose model has no neck joint. Move partway from
// the shoulder midpoint toward the ear midpoint when both are visible.
export function neckAnchor(s: Shot, i: number) {
  const base = centerAnchor(s.frames, i, 11),
    ears = centerAnchor(s.frames, i, 7)
  if (!base || !ears || ears.p.y >= base.p.y) return null
  const dx = ears.p.x - base.p.x,
    dy = ears.p.y - base.p.y
  const hip = centerAnchor(s.frames, i, 23)
  if (
    !hip ||
    Math.hypot(dx * s.w, dy * s.h) > 0.75 * Math.hypot((hip.p.x - base.p.x) * s.w, (hip.p.y - base.p.y) * s.h)
  )
    return null
  return {
    p: { x: base.p.x + 0.4 * dx, y: base.p.y + 0.4 * dy },
    estimated: base.estimated || ears.estimated,
  }
}

// World landmarks have signed metric coordinates. Only the image landmarks
// use [0, 1] bounds. Reject occlusion, invalid depth and collapsed segments.
function segment(f: Frame, a: number, b: number) {
  if (f.edits?.[a] !== undefined || f.edits?.[b] !== undefined) return null
  if (!visible(f.points[a]) || !visible(f.points[b])) return null
  return unitDirection(f.world?.[a], f.world?.[b])
}
function worldCenter(f: Frame, left: 11 | 23) {
  if (f.edits?.[left] !== undefined || f.edits?.[left + 1] !== undefined) return undefined
  const a = f.world?.[left],
    b = f.world?.[left + 1]
  if (!a || !b) return undefined
  return { ...midpoint(a, b), z: (a.z + b.z) / 2, visibility: Math.min(a.visibility, b.visibility) }
}
function validWorld(v?: Point) {
  return !!v && v.visibility >= threshold && [v.x, v.y, v.z].every(Number.isFinite)
}
function unitDirection(p?: Point, q?: Point) {
  if (!p || !q || !validWorld(p) || !validWorld(q)) return null
  const d = [q.x - p.x, q.y - p.y, q.z - p.z]
  const norm = Math.hypot(...d)
  if (norm < 0.06 || norm > 1.2) return null
  return d.map((x) => x / norm)
}
function between(a: number[] | null, b: number[] | null, axis = false) {
  if (!a || !b) return null
  const dot = a.reduce((v, x, i) => v + x * b[i], 0)
  const cos = Math.max(-1, Math.min(1, dot))
  return (Math.acos(axis ? Math.abs(cos) : cos) * 180) / Math.PI
}
export function releaseAngles(s: Shot) {
  if (s.release == null) return [null, null, null, null]
  const f = s.frames[s.release]
  if (s.view !== oblique) return f[s.hand]
  const d = s.hand === '右手' ? 1 : 0
  return jointIds.map(([a, b, c]) => between(segment(f, b + d, a + d), segment(f, b + d, c + d)))
}
export function parallelAtRelease(s: Shot) {
  return parallelAtFrame(s, s.release, '離手當格')
}

export function parallelAtCrouch(s: Shot) {
  return parallelAtFrame(s, crouch(s).extension, '下蹲最低點')
}

export function parallelAtFrame(s: Shot, index: number | null, phase = '這一格') {
  const invalid = (reason: string) => ({ reason, angle: null, projection: null, met: null, lines: null })
  if (s.release == null) return invalid('找不到離手時間，請先標記出手。')
  if (index == null)
    return invalid('找不到下蹲最低點，請在「動作分期」把蹲到最低、準備起身的那格標為「此格開始伸展」。')
  if (s.view !== '側面' && s.view !== oblique) return invalid('請使用固定側面或斜側面 45° 影片。')
  const f = s.frames[index]
  const offset = s.hand === '右手' ? 1 : 0
  // Match the orange pelvis-to-neck link. Display-only gap repair is never measured.
  const [knee, ankle] = [f.points[25 + offset], f.points[27 + offset]]
  if (![11, 12, 23, 24].every((id) => visible(f.points[id])) || !visible(knee) || !visible(ankle))
    return invalid(phase + '需看清雙肩、雙髖及投籃側的膝和踝。虛線補點不計入角度。')
  const hip = midpoint(f.points[23], f.points[24])
  const shoulder = midpoint(f.points[11], f.points[12])
  const lines = [
    [hip, shoulder],
    [ankle, knee],
  ]
  const vec = (a: XY, b: XY) => [(b.x - a.x) * s.w, (b.y - a.y) * s.h]
  const [x, y] = vec(hip, shoulder),
    [u, v] = vec(ankle, knee)
  const projection =
    Math.min(Math.hypot(x, y), Math.hypot(u, v)) < 0.04 * Math.min(s.w, s.h)
      ? null
      : (Math.atan2(Math.abs(x * v - y * u), Math.abs(x * u + y * v)) * 180) / Math.PI
  const angle =
    s.view === oblique
      ? between(
          unitDirection(worldCenter(f, 23), worldCenter(f, 11)),
          segment(f, 27 + offset, 25 + offset),
          true,
        )
      : projection
  if (angle == null)
    return {
      ...invalid(
        s.view === oblique ? phase + '的深度資料不足，不列入達標率。' : '肢段在畫面上太短，無法穩定量測。',
      ),
      lines,
      projection,
    }
  return {
    angle,
    projection,
    met: angle <= (s.goal ?? defaultGoal).tolerance,
    reason: '',
    lines,
  }
}

export function parallelTrace(s: Shot) {
  const { dip, extension } = describeMotion(s)
  const start = dip ?? extension
  const end = s.release
  if (start == null || end == null || start >= end || (s.view !== '側面' && s.view !== oblique)) return null
  const samples = s.frames.slice(start, end + 1).map((f, i) => {
    const index = start + i
    const { angle, projection } = parallelAtFrame(s, index)
    return { index, t: f.t, angle, projection }
  })
  const valid = samples.filter((p) => p.angle != null)
  const peak = valid.reduce<(typeof samples)[number] | null>(
    (best, p) => (!best || p.angle! > best.angle! ? p : best),
    null,
  )
  return { dip, extension, start, end, samples, valid: valid.length, peak: peak?.index ?? null }
}

export function goalKind(note: string) {
  const t = note.normalize('NFKC').replace(/\s+/g, '')
  if (/不要|避免|不平行|不想|不是/.test(t)) return 'note'
  if (
    /小腿|脛骨/.test(t) &&
    /背|軀幹|身體|上半身/.test(t) &&
    t.includes('平行') &&
    !/落地|起跳|出手後|離手後/.test(t)
  ) {
    if (/下蹲|蹲下|深蹲|蹲到最低|蹲低|最低點/.test(t)) return 'crouchParallel'
    if (/出手前|離手前/.test(t)) return 'note'
    return 'parallel'
  }
  if (/下蹲|蹲下/.test(t) && /出手|離手/.test(t) && /穩定|一致|節奏/.test(t)) return 'rhythm'
  if (/伸膝|蹬地|腿/.test(t) && /伸肘|手臂/.test(t) && /順序|先|後|銜接/.test(t)) return 'order'
  return 'note'
}

export function goalFrame(s: Shot, note = s.goal?.note ?? '') {
  return goalKind(note) === 'crouchParallel' ? crouch(s).extension : s.release
}

// A raise must start below the shoulder, include elbow extension and be
// supported by a leg drive or a visible ball separating from the wrist.
export function findShots(
  frames: Frame[],
  hand: Hand,
  speed: string,
  w: number,
  h: number,
  ballReleases: number[] = [],
) {
  const scale = timeScale(speed) ?? 1,
    side = hand === '右手' ? 1 : 0
  const marks: number[] = []
  let ready = false,
    best = -1,
    bestScore = -Infinity,
    lowest = 180,
    bent = 180,
    raisedAt = -1
  const finish = () => {
    if (best >= 0) {
      const t = frames[best].t
      if (!marks.length || (t - marks[marks.length - 1]) * scale > 0.65) marks.push(t)
    }
    ready = false
    best = -1
    bestScore = -Infinity
    lowest = 180
    bent = 180
    raisedAt = -1
  }
  frames.forEach((f, i) => {
    if (i && (f.t - frames[i - 1].t) * scale > 0.35) finish()
    const [shoulder, wrist, hip] = [11, 15, 23].map((id) => f.points[id + side])
    if (![shoulder, wrist, hip].every(visible)) return
    const length = Math.hypot((shoulder.x - hip.x) * w, (shoulder.y - hip.y) * h)
    if (length < 0.06 * h) return
    const height = ((shoulder.y - wrist.y) * h) / length
    const [arm, knee] = f[hand]
    if (height < 0.2) {
      if (raisedAt >= 0) finish()
      ready = true
    }
    if (!ready) return
    if (knee != null) lowest = Math.min(lowest, knee)
    if (arm != null) bent = Math.min(bent, arm)
    if (height < 0.55 || arm == null) return
    if (raisedAt < 0) raisedAt = f.t
    if ((f.t - raisedAt) * scale > 0.85) return
    const separation = ballReleases.some((t) => Math.abs(t - f.t) * scale <= 0.16)
    if (!separation && (knee == null || knee - lowest < 7)) return
    if (arm < 130 || arm - bent < 18) return
    const score =
      Math.min(arm, 166) + Math.min(height, 1.3) * 20 - (f.t - raisedAt) * scale * 18 + (separation ? 30 : 0)
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  })
  finish()
  return marks
}
