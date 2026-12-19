export type Point = { x: number; y: number; z: number; visibility: number }
export type Hand = '右手' | '左手'
export const joints = ['肘', '膝', '肩', '髖'] as const
export const colors = ['#fa6224', '#2383cf', '#188877', '#8853ba']
export const threshold = 0.55
export const jointIds = [
  [11, 13, 15],
  [23, 25, 27],
  [23, 11, 13],
  [11, 23, 25],
]
// Drawing-only anchors. Never add these to the measured pose or joint angles.
export const neck = 33,
  pelvis = 34,
  neckCenter = 35
export const connections = [
  [11, neck],
  [12, neck],
  [neck, pelvis],
  [neck, neckCenter],
  [23, pelvis],
  [24, pelvis],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [27, 31],
  [28, 32],
  [15, 19],
  [16, 20],
]
export function skeletonLinks(hand: Hand, simple: boolean) {
  if (!simple) return connections
  const side = hand === '右手' ? 1 : 0
  return connections.filter(([a]) => a === neck || [11, 13, 23, 25].includes(a - side))
}
export function visible(p?: Point) {
  return !!p && p.visibility >= threshold && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
}
export function angle([a, b, c]: Point[], w: number, h: number) {
  if (!visible(a) || !visible(b) || !visible(c)) return null
  const x = (a.x - b.x) * w,
    y = (a.y - b.y) * h,
    u = (c.x - b.x) * w,
    v = (c.y - b.y) * h
  const d = Math.hypot(x, y) * Math.hypot(u, v)
  if (!d) return null
  return (Math.acos(Math.max(-1, Math.min(1, (x * u + y * v) / d))) * 180) / Math.PI
}
export function smooth(raw: Point[], prev: Point[], dt: number) {
  const k = 1 - Math.exp(-dt / 0.035)
  return raw.map((p, i) => {
    const q = prev[i]
    if (dt > 0.15 || dt <= 0 || !visible(q) || !visible(p)) return p
    return { ...p, x: q.x + (p.x - q.x) * k, y: q.y + (p.y - q.y) * k, z: q.z + (p.z - q.z) * k }
  })
}
// This check assumes an upright player and a level camera during a set shot.
export function suspectPose(raw: Point[], w: number, h: number) {
  return [0, 1].some((offset) => {
    const shoulder = raw[11 + offset],
      hip = raw[23 + offset],
      ankle = raw[27 + offset]
    if (!visible(shoulder) || !visible(hip)) return false
    const dy = hip.y - shoulder.y
    if (dy * h < Math.abs(hip.x - shoulder.x) * w * 0.8 || dy <= 0) return true
    return visible(ankle) && ankle.y <= hip.y
  })
}
export function frame(t: number, raw: Point[], world: Point[], w: number, h: number, prev?: Frame): Frame {
  if (suspectPose(raw, w, h))
    return { t, raw, world, points: [], 右手: [null, null, null, null], 左手: [null, null, null, null] }
  const points = prev ? smooth(raw, prev.points, t - prev.t) : raw
  return { t, raw, world, points, ...jointAngles(points, w, h) }
}
export function jointAngles(points: Point[], w: number, h: number) {
  const side = (offset: number) =>
    jointIds.map((ids) =>
      angle(
        ids.map((i) => points[i + offset]),
        w,
        h,
      ),
    )
  return { 右手: side(1), 左手: side(0) }
}
export type Correction = { x: number; y: number } | null
export type ArmMode = '動態' | '嚴格' | '原始' | '原版'
export type Frame = {
  t: number
  raw: Point[]
  world: Point[]
  points: Point[]
  edits?: Record<number, Correction>
  alerts?: Record<number, string>
  blocked?: number[]
} & Record<Hand, (number | null)[]>
export function indexAt(frames: { t: number }[], time: number) {
  let lo = 0,
    hi = frames.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid].t <= time) lo = mid
    else hi = mid
  }
  return lo
}
export type Config = {
  armMode?: ArmMode
  goal?: { note: string; tolerance: number }
  autoTrack?: boolean
  hand: Hand
  model: 'lite' | 'full'
  type: string
  view: string
  distance: string
  speed: string
  mirror: boolean
}
export const defaults: Config = {
  hand: '右手',
  model: 'lite',
  type: '罰球',
  view: '側面',
  distance: '',
  speed: '正常速度',
  mirror: false,
}
export type Shot = Config & {
  sessionId?: string
  suggestions?: import('./tracking.ts').Candidates
  releaseSource?: 'manual' | 'reviewed' | 'auto'
  outcomeSource?: 'manual' | 'reviewed'
  motion?: { dip?: number; extension?: number | null; landing?: number }
  push?: { grams?: number; rest?: number; preset?: string }
  flight?: import('./flight.ts').Flight
  id: string
  date: number
  name: string
  size: number
  w: number
  h: number
  duration: number
  start: number
  end: number
  frames: Frame[]
  release: number | null
  outcome: string
  note: string
  elapsed: number
  method: string
  version: string
  keep: boolean
}
export const deg = (a?: number | null) => (a == null ? '—' : a.toFixed(1) + '°')
export function quality(f: Frame, hand: Hand) {
  if (!f.raw.length) return '未偵測到人體'
  if (!f.points.length) return '骨架方向異常，請檢查畫面'
  return f[hand].some((v) => v == null) ? '部分關節不可見或無法計算' : '四個角度可用'
}
function escapeField(v: string | number | null) {
  if (v == null) return ''
  const value = typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" + v : String(v)
  return '"' + value.replaceAll('"', '""') + '"'
}
export function csv(shots: Shot[], detail: boolean) {
  const rows: (number | string | null)[][] = [
    [
      '投籃ID',
      '建立時間',
      '檔名',
      '投籃類型',
      '投籃手',
      '視角',
      '鏡像原片',
      '距離_m',
      '影片速度',
      '片段起點_s',
      '片段終點_s',
      '出手_s',
      '出手來源',
      '結果',
      '備註',
      '模型',
      '分析版本',
      '影格來源',
      '樣本數',
      '量測方式',
      '原片時間_s',
      ...joints.map((j) => j + '角度_deg'),
      '品質',
    ],
  ]
  for (const s of shots) {
    const release = s.release == null ? null : s.frames[s.release]
    for (const f of detail ? s.frames : [release]) {
      rows.push([
        s.id,
        new Date(s.date).toISOString(),
        s.name,
        s.type,
        s.hand,
        s.view,
        s.mirror ? '是' : '否',
        s.distance,
        s.speed,
        s.start,
        s.end,
        release?.t ?? null,
        release
          ? s.releaseSource === 'auto'
            ? '自動估計'
            : s.releaseSource === 'reviewed'
              ? '候選已覆核'
              : '手動'
          : '未知',
        s.outcome,
        s.note,
        s.model,
        s.version,
        s.method,
        s.frames.length,
        'MediaPipe 2D 投影，未校準 · 手臂' + (s.armMode ?? '原版') + (f?.edits ? ' · 手動修正' : ''),
        f?.t ?? null,
        ...(f ? f[s.hand].map((a) => a?.toFixed(1) ?? null) : [null, null, null, null]),
        f ? quality(f, s.hand) : '未標記出手',
      ])
    }
  }
  return '\uFEFF' + rows.map((row) => row.map(escapeField).join(',')).join('\r\n')
}
