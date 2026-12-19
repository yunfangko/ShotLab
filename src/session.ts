import type { Shot } from './analysis.ts'
import { trajectory, type XY } from './flight.ts'
import { timeScale } from './motion.ts'

export function windows(marks: number[], duration: number, speed: string) {
  const ordered = [...marks].sort((a, b) => a - b)
  const scale = timeScale(speed) ?? 1
  return ordered.map((t, i) => {
    if (!Number.isFinite(t) || t < 0 || t >= duration || (i && t - ordered[i - 1] < 0.1))
      throw Error('請確認出手位置在影片範圍內，且沒有重複標記。')
    return {
      start: Math.max(0, t - 1.5 / scale, ((ordered[i - 1] ?? -Infinity) + t) / 2),
      end: Math.min(duration, t + 2 / scale, (t + (ordered[i + 1] ?? Infinity)) / 2),
      mark: t,
    }
  })
}

export function summary(shots: Shot[]) {
  const made = shots.filter((s) => s.outcome === '命中').length
  const missed = shots.filter((s) => s.outcome === '未中').length
  const known = made + missed
  return { made, missed, unknown: shots.length - known, rate: known ? (made / known) * 100 : null }
}

export function arc(s: Shot) {
  const fit = trajectory(s)
  const release = s.release ?? s.suggestions?.release ?? 0
  const usable = (i: number) => i >= release && i < (s.flight?.contact ?? Infinity)
  const confirmed = Object.entries(s.flight?.points ?? {}).filter(([i]) => usable(+i))
  const preview = !confirmed.length
  const points: [number, XY][] = preview
    ? (s.suggestions?.track ?? []).filter((p) => usable(p.index)).map((p) => [p.index, p])
    : confirmed.map(([i, p]) => [+i, p])
  return {
    fit,
    preview,
    points,
    byFrame: new Map(points),
    rim: s.flight?.rim ?? (preview ? s.suggestions?.rim : undefined),
  }
}

export function sameView(a: Shot, b: Shot) {
  return a.w === b.w && a.h === b.h && a.view === b.view && a.mirror === b.mirror
}
