import type { Shot } from './analysis.ts'
import { timeScale } from './motion.ts'
export type XY = { x: number; y: number; source?: 'model' | 'color'; score?: number }
export type Flight = {
  points: Record<number, XY>
  rim?: XY
  contact?: number
  origin?: XY
  right?: XY
  up?: XY
  width?: string
  height?: string
  confirmed?: boolean
}
export const blank: Flight = { points: {} }
const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)
export function calibration(f: Flight, view: string) {
  const { origin: o, right: r, up: u } = f
  if (view !== '側面' || !f.confirmed || !o || !r || !u || !(Number(f.width) > 0 && Number(f.height) > 0))
    return null
  const w = dist(o, r),
    h = dist(o, u),
    sx = w / Number(f.width),
    sy = h / Number(f.height)
  if (
    w < 30 ||
    h < 30 ||
    r.x <= o.x ||
    u.y >= o.y ||
    !isFinite(sx + sy) ||
    Math.abs(sx - sy) > 0.05 * Math.min(sx, sy)
  )
    return null
  const c = (r.x - o.x) / w,
    s = (r.y - o.y) / w
  if (Math.abs(c * (u.x - o.x) + s * (u.y - o.y)) > 0.05 * h) return null
  return { c, s, pxPerMetre: (sx + sy) / 2 }
}
// Linear x and quadratic y. Orthogonalize the quadratic term against 1 and t.
export function fit(points: (XY & { t: number })[]) {
  if (points.length < 5) return null
  const avg = (fn: (p: (typeof points)[number]) => number) =>
    points.reduce((sum, p) => sum + fn(p), 0) / points.length
  const m = avg((p) => p.t),
    meanX = avg((p) => p.x),
    meanY = avg((p) => p.y)
  const v = avg((p) => (p.t - m) ** 2)
  if (v < 1e-10) return null
  const k = avg((p) => (p.t - m) ** 3) / v
  const q = (t: number) => (t - m) ** 2 - v - k * (t - m)
  const norm = avg((p) => q(p.t) ** 2)
  if (norm < 1e-16) return null
  const a = avg((p) => q(p.t) * (p.y - meanY)) / norm
  const vx = avg((p) => (p.t - m) * (p.x - meanX)) / v
  const vy = avg((p) => (p.t - m) * (p.y - meanY)) / v - a * (k + 2 * m)
  const x0 = meanX - vx * m,
    y0 = meanY - vy * m - a * (v + m * m)
  const at = (t: number) => ({ x: x0 + vx * t, y: y0 + vy * t + a * t * t })
  return { at, vx, vy, a, x0, y0, rms: Math.sqrt(avg((p) => dist(p, at(p.t)) ** 2)) }
}
export function trajectory(s: Shot) {
  const f = s.flight ?? blank,
    ref = calibration(f, s.view),
    scale = timeScale(s.speed)
  const c = ref?.c ?? 1,
    sin = ref?.s ?? 0
  const project = ({ x, y }: XY) => ({ x: c * x + sin * y, y: sin * x - c * y })
  const unproject = project // reflection matrix is its own inverse
  const r = s.release
  const ids = Object.keys(f.points)
    .map(Number)
    .filter((i) => r != null && i >= r && i < (f.contact ?? s.frames.length))
    .sort((a, b) => a - b)
  const samples = ids.map((i) => ({ ...project(f.points[i]), t: s.frames[i].t - s.frames[r!].t }))
  const result = {
    samples: ids.length,
    from: ids[0] ?? null,
    to: ids.at(-1) ?? null,
    source: ids.some((i) => f.points[i].source) ? '含覆核球心' : '手動球心',
    calibrated: !!ref,
    pxPerMetre: ref?.pxPerMetre ?? null,
    rmsPx: null as number | null,
    path: [] as XY[],
    releaseDeg: null as number | null,
    entryDeg: null as number | null,
    flightSec: null as number | null,
    apexRisePx: null as number | null,
    apexRiseM: null as number | null,
    speedMps: null as number | null,
    apexTime: null as number | null,
    metricReady: false,
    quality: '資料不足',
  }
  if (r == null) return { ...result, quality: '請先標記出手' }
  const fitData = fit(samples)
  if (!fitData) return { ...result, quality: '需要至少 5 個不同影格的球心' }
  const { at, vx, vy, a, y0, rms } = fitData
  const first = samples[0].t,
    last = samples.at(-1)!.t
  result.rmsPx = rms
  if (a >= 0 || Math.abs(vx) * (last - first) < 10 || rms > Math.max(3, Math.min(s.w, s.h) * 0.012)) {
    return { ...result, quality: '曲線方向或誤差異常，請檢查標點及碰撞時間' }
  }
  result.path = Array.from({ length: 65 }, (_, i) => unproject(at(first + ((last - first) * i) / 64)))
  const apex = -vy / (2 * a)
  const dense = (lo: number, hi: number) =>
    samples.some(
      (p, i) =>
        i > 0 && samples[i - 1].t <= lo && p.t >= hi && p.t - samples[i - 1].t <= (last - first) * 0.32,
    )
  const nearStart = ids[0] === r && samples[1].t <= (last - first) * 0.32
  const hasPeak = apex > first && apex < last && dense(apex, apex)
  const consistent = !!(ref && scale && Math.abs((-2 * a) / (ref.pxPerMetre * scale ** 2) - 9.81) < 1.5)
  result.metricReady = consistent
  if (nearStart && hasPeak) {
    result.releaseDeg = (Math.atan2(vy, Math.abs(vx)) * 180) / Math.PI
    if (consistent) result.speedMps = Math.hypot(vx, vy) / (ref!.pxPerMetre * scale!)
  }
  if (hasPeak) {
    result.apexTime = s.frames[r].t + apex
    if (nearStart) {
      result.apexRisePx = at(apex).y - y0
      if (consistent) result.apexRiseM = result.apexRisePx / ref!.pxPerMetre
    }
  }
  if (f.rim && hasPeak) {
    const rim = project(f.rim)
    const delta = (rim.y - at(apex).y) / a
    const crossing = apex + Math.sqrt(delta)
    if (
      delta > 0 &&
      crossing <= last + 1e-7 &&
      dense(Math.min(crossing, last), Math.min(crossing, last)) &&
      Math.abs(at(crossing).x - rim.x) <= (ref ? ref.pxPerMetre * 0.25 : s.w * 0.035)
    ) {
      result.entryDeg = (Math.atan2(-(vy + 2 * a * crossing), Math.abs(vx)) * 180) / Math.PI
      if (nearStart && scale) result.flightSec = crossing * scale
    }
  }
  result.quality = !nearStart
    ? '缺少出手當格或鄰近球心'
    : !hasPeak
      ? '最高點附近資料不足'
      : result.entryDeg == null
        ? '已擬合，未確認下降穿越框面'
        : '已涵蓋出手、最高點與框面'
  return result
}
