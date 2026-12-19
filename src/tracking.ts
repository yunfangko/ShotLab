import { visible, type Frame, type Hand } from './analysis.ts'
import type { XY, Flight } from './flight.ts'

export type Detection = XY & { width: number; score: number; source: 'model' | 'color' }
export type Observation = { balls: Detection[]; rims: Detection[] }
export type Sample = Detection & { index: number }
export type Candidates = {
  model: string | null
  modelPasses: number
  modelHits: number
  track: Sample[]
  rim: Detection | null
  release: number | null
  crossing: number | null
  outcome: '命中' | '未中' | '未知'
}
const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)

// The compact color mask supplements the general sports-ball detector between passes.
// Connected components are measured in the same orientation as the pose overlay.
export function components(data: Uint8ClampedArray, w: number, h: number, scale: number): Observation {
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < mask.length; i++) {
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2]
    if (r > 85 && r > 1.32 * g && r > 1.65 * b && g >= 0.75 * b) mask[i] = 1
  }
  const queue = new Int32Array(mask.length),
    balls: Detection[] = [],
    rims: Detection[] = []
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    let l = w,
      t = h,
      r = 0,
      b = 0,
      n = 1
    mask[i] = 0
    queue[0] = i
    for (let j = 0; j < n; j++) {
      const p = queue[j],
        x = p % w,
        y = Math.floor(p / w)
      l = Math.min(l, x)
      t = Math.min(t, y)
      r = Math.max(r, x)
      b = Math.max(b, y)
      for (let row = Math.max(0, y - 1); row <= Math.min(h - 1, y + 1); row++) {
        for (let q = row * w + Math.max(0, x - 1); q <= row * w + Math.min(w - 1, x + 1); q++) {
          if (mask[q]) {
            queue[n++] = q
            mask[q] = 0
          }
        }
      }
    }
    const width = r - l + 1,
      height = b - t + 1,
      aspect = width / height,
      fill = n / width / height
    const obj = {
      x: (l + r + 1) * 0.5 * scale,
      y: (t + b + 1) * 0.5 * scale,
      width: width * scale,
      source: 'color' as const,
    }
    if (width >= 5 && width < Math.min(w, h) * 0.26 && aspect >= 0.7 && aspect <= 1.4 && fill > 0.4) {
      balls.push({ ...obj, score: 0.65 - 0.25 * Math.abs(1 - aspect) - 0.4 * Math.abs(0.77 - fill) })
    }
    if (width >= 12 && width < w * 0.45 && aspect >= 3.2 && aspect <= 30 && t < h * 0.75 && fill > 0.17) {
      rims.push({ ...obj, score: Math.min(0.92, 0.4 + 0.3 * fill + 0.02 * aspect) })
    }
  }
  const best = (arr: Detection[]) => arr.sort((a, b) => b.score - a.score).slice(0, 12)
  return { balls: best(balls), rims: best(rims) }
}
function stableRim(observations: Observation[]) {
  const groups: { rim: Detection; votes: number; last: number }[] = []
  observations.forEach(({ rims }, i) => {
    for (const r of rims) {
      const g = groups.find(
        (g) => distance(g.rim, r) < r.width * 0.16 && Math.abs(g.rim.width - r.width) < r.width * 0.28,
      )
      if (!g) groups.push({ rim: r, votes: 1, last: i })
      else if (g.last !== i) {
        g.votes++
        g.last = i
      }
    }
  })
  const top = groups.sort((a, b) => b.votes * b.rim.score - a.votes * a.rim.score)[0]
  if (!top || top.votes < Math.max(3, observations.length * 0.45)) return null
  return { ...top.rim, score: top.votes / observations.length }
}
function wrist(frame: Frame, hand: Hand, w: number, h: number) {
  const p = frame.points[hand === '右手' ? 16 : 15]
  return visible(p) ? { x: p.x * w, y: p.y * h } : null
}
// Constant velocity predicts only where to search. No predicted samples are exported.
export function associate(obs: Observation[], frames: Frame[], hand: Hand, w: number, h: number) {
  const tracks: Sample[][] = []
  const short = Math.min(w, h)
  obs.forEach(({ balls }, i) => {
    const handPos = wrist(frames[i], hand, w, h)
    const used = new Set<Sample[]>()
    for (const p of [...balls].sort(
      (a, b) => Number(b.source === 'model') - Number(a.source === 'model') || b.score - a.score,
    )) {
      let best: Sample[] | undefined,
        cost = Infinity
      for (const track of tracks) {
        const prev = track.at(-1)!,
          old = track.at(-2)
        const dt = frames[i].t - frames[prev.index].t
        if (
          used.has(track) ||
          dt <= 0 ||
          dt > 0.16 ||
          p.width / prev.width < 0.52 ||
          p.width / prev.width > 1.9
        )
          continue
        const ratio = old ? Math.min(2, dt / (frames[prev.index].t - frames[old.index].t)) : 0
        const predicted = old
          ? { x: prev.x + (prev.x - old.x) * ratio, y: prev.y + (prev.y - old.y) * ratio }
          : prev
        const d = distance(predicted, p)
        const limit = Math.max(prev.width * 1.6, short * (0.025 + dt * (old ? 1.2 : 2.5)))
        if (d <= limit && d < cost) {
          cost = d
          best = track
        }
      }
      if (!best) {
        if (
          balls.some(
            (other) =>
              p.source === 'color' && other.source === 'model' && distance(p, other) < other.width * 0.65,
          )
        )
          continue
        if (p.source !== 'model' && (!handPos || distance(p, handPos) > Math.max(p.width * 3, short * 0.16)))
          continue
        best = []
        tracks.push(best)
      }
      best.push({ ...p, index: i })
      used.add(best)
    }
  })
  function strength(track: Sample[]) {
    const start = track[0]
    const span = Math.max(...track.map((p) => distance(start, p)))
    const model = track.filter((p) => p.source === 'model').length
    if (!model && span < start.width * 1.3) return 0
    return (
      track.reduce((sum, p) => sum + p.score + (p.source === 'model' ? 1 : 0), 0) *
      Math.min(1, 0.1 + span / (short * 0.22))
    )
  }
  return (
    tracks.filter((t) => t.length >= 3 && strength(t) > 0).sort((a, b) => strength(b) - strength(a))[0] ?? []
  )
}
export function separation(track: Sample[], frames: Frame[], hand: Hand, w: number, h: number) {
  const gap = (p: Sample) => {
    const q = wrist(frames[p.index], hand, w, h)
    return q ? distance(p, q) / p.width : null
  }
  for (let i = 1; i + 1 < track.length; i++) {
    const a = track[i - 1],
      b = track[i],
      c = track[i + 1]
    const g0 = gap(a),
      g1 = gap(b),
      g2 = gap(c)
    if (
      g0 == null ||
      g1 == null ||
      g2 == null ||
      g0 > 1.22 ||
      g1 <= 1.22 ||
      g2 <= g1 ||
      c.y >= a.y - 0.25 * a.width
    )
      continue
    const shoulder = frames[b.index].points[hand === '右手' ? 12 : 11]
    if (!visible(shoulder) || b.y >= shoulder.y * h || frames[c.index].t - frames[a.index].t > 0.23) continue
    return b.index
  }
  return null
}
export function crossing(track: Sample[], rim: Detection | null, release: number | null, frames: Frame[]) {
  const unknown = { crossing: null, outcome: '未知' as const }
  if (!rim || release == null) return unknown
  for (let i = 1; i + 1 < track.length; i++) {
    const a = track[i - 1],
      b = track[i],
      c = track[i + 1]
    if (a.index < release || a.y >= rim.y || b.y < rim.y || b.y >= c.y) continue
    if (
      frames[c.index].t - frames[a.index].t > 0.22 ||
      b.width > rim.width * 0.85 ||
      b.width < rim.width * 0.22
    )
      continue
    const x = a.x + ((b.x - a.x) * (rim.y - a.y)) / (b.y - a.y)
    const offset = Math.abs(x - rim.x) / rim.width
    // Check the path at the lower edge of the rim, not at an arbitrary next
    // timestamp which may already be far below the hoop in low-fps footage.
    const below = rim.y + b.width * 0.4
    const [left, right] = b.y >= below ? [a, b] : [b, c]
    const exitX = left.x + ((right.x - left.x) * (below - left.y)) / (right.y - left.y)
    if (offset < 0.27 && c.y >= below && Math.abs(exitX - rim.x) < rim.width * 0.38)
      return { crossing: b.index, outcome: '命中' as const }
    if (offset > 0.75 && offset < 2.5 && Math.abs(c.x - rim.x) > rim.width * 0.68)
      return { crossing: b.index, outcome: '未中' as const }
  }
  return unknown
}
export function candidates(
  observations: Observation[],
  frames: Frame[],
  hand: Hand,
  w: number,
  h: number,
  modelPasses: number,
): Candidates {
  const track = associate(observations, frames, hand, w, h)
  const rim = stableRim(observations),
    release = separation(track, frames, hand, w, h)
  return {
    track,
    rim,
    release,
    model: modelPasses ? 'EfficientDet-Lite0 INT8 v1' : null,
    modelPasses,
    modelHits: observations.filter((o) => o.balls.some((d) => d.source === 'model')).length,
    ...crossing(track, rim, release, frames),
  }
}
export function mergeTrack(f: Flight, track: Sample[], release: number | null) {
  const points = { ...f.points }
  for (const { index, x, y, source, score } of track) {
    if (index < (release ?? 0) || index >= (f.contact ?? Infinity) || points[index]) continue
    points[index] = { x, y, source, score }
  }
  return { ...f, points }
}
