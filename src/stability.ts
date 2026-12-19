import type { Shot } from './analysis.ts'
import { describeMotion } from './motion.ts'
import { ballForce } from './coaching.ts'
import { oblique, parallelAtCrouch, parallelAtRelease, releaseAngles } from './technique.ts'
import { handPose } from './hand.ts'

type Sample = { value: number | null; frame: number | null }
function sample(value: number | null | undefined, frame: number | null | undefined): Sample {
  return { value: value != null && Number.isFinite(value) ? value : null, frame: frame ?? null }
}
function measure(s: Shot) {
  const m = describeMotion(s)
  const [arm, leg] = m.peaks
  const [elbow, knee, shoulder, hip] = releaseAngles(s)
  const t = s.release
  return {
    elbow: sample(elbow, t),
    knee: sample(knee, t),
    shoulder: sample(shoulder, t),
    hip: sample(hip, t),
    parallel: sample(parallelAtRelease(s).angle, t),
    crouch: sample(parallelAtCrouch(s).angle, m.extension),
    wrist: sample(handPose(s, t)?.bend, t),
    duration: sample(m.dipToRelease == null ? null : m.dipToRelease * 1000, m.dip),
    drive: sample(m.phases[1].duration == null ? null : m.phases[1].duration * 1000, m.extension),
    leg: sample(leg?.rate, leg?.index),
    arm: sample(arm?.rate, arm?.index),
    sequence: sample(arm && leg ? (arm.relative - leg.relative) * 1000 : null, leg?.index),
    force: sample(ballForce(s).newtons, s.push?.rest),
  }
}
export type Metric = keyof ReturnType<typeof measure>
export const posture: Metric[] = ['elbow', 'knee', 'shoulder', 'hip', 'parallel', 'crouch', 'wrist']
export const power: Metric[] = ['duration', 'drive', 'leg', 'arm', 'sequence', 'force']
export const labels: Record<Metric, string> = {
  elbow: '離手肘角',
  knee: '離手膝角',
  shoulder: '離手肩角',
  hip: '離手髖角',
  parallel: '離手腿背夾角',
  crouch: '下蹲腿背夾角',
  wrist: '離手手腕轉折',
  duration: '下蹲至離手',
  drive: '起身至離手',
  leg: '伸膝峰值',
  arm: '伸肘峰值',
  sequence: '膝肘峰值時差',
  force: '手對球平均力',
}
export function unit(key: Metric) {
  if (posture.includes(key)) return '°'
  if (key === 'leg' || key === 'arm') return '°/s'
  return key === 'force' ? ' N' : ' ms'
}
export function fmtStat(key: Metric, value: number | null) {
  return value == null ? '—' : value.toFixed(unit(key) === ' ms' ? 0 : 1) + unit(key)
}
export function describeValues(samples: Sample[]) {
  const xs = samples.flatMap((s, i) => (s.value == null ? [] : [{ i, v: s.value }]))
  const n = xs.length
  if (!n) return { n, mean: null, sd: null, range: null, low: null, high: null, furthest: null }
  const mean = xs.reduce((sum, s) => sum + s.v, 0) / n
  const sd = n > 1 ? Math.sqrt(xs.reduce((sum, s) => sum + (s.v - mean) ** 2, 0) / (n - 1)) : null
  const low = xs.reduce((a, b) => (b.v < a.v ? b : a))
  const high = xs.reduce((a, b) => (b.v > a.v ? b : a))
  const furthest =
    n >= 3 && high.v > low.v ? (Math.abs(high.v - mean) > Math.abs(low.v - mean) ? high : low) : null
  return { n, mean, sd, range: n > 1 ? high.v - low.v : null, low, high, furthest }
}
export function stability(shots: Shot[]) {
  const first = shots[0]
  const compatible = shots.every(
    (s) =>
      s.view === first.view &&
      s.type === first.type &&
      s.distance === first.distance &&
      s.hand === first.hand,
  )
  const rows = shots.map(measure)
  const masses = new Set(shots.filter((_, i) => rows[i].force.value != null).map((s) => s.push?.grams))
  const spatial = first?.view === oblique
  const metrics = [...posture, ...power].map((key) => {
    const samples = rows.map((row) =>
      !compatible || (key === 'force' && masses.size > 1) ? sample(null, null) : row[key],
    )
    return { key, unit: unit(key).trim(), samples, ...describeValues(samples) }
  })
  return {
    metrics,
    spatial,
    compatible,
    mixedMass: masses.size > 1,
    auto: shots.filter((s) => s.release != null && s.releaseSource === 'auto').length,
  }
}
