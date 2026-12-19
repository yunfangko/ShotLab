import { indexAt, visible, type Shot } from './analysis.ts'

// Video time multiplied by this factor gives elapsed time on court.
export function timeScale(speed: string) {
  switch (speed) {
    case '正常速度':
      return 1
    case '慢動作 1/2':
      return 0.5
    case '慢動作 1/4':
      return 0.25
    case '慢動作 1/8':
      return 0.125
    default:
      return null
  }
}
export function velocities(s: Shot) {
  const scale = timeScale(s.speed)
  return s.frames.map((f, i) => {
    const prev = s.frames[i - 1]
    return f[s.hand].map((a, j) => {
      if (!scale || !prev || a == null) return null
      const b = prev[s.hand][j],
        dt = f.t - prev.t
      if (b == null || dt <= 0 || dt > 0.15) return null
      return (a - b) / (dt * scale)
    })
  })
}
// Work backwards from release to the nearest contiguous bend and recovery.
// The thresholds filter small tracking fluctuations, not athletic performance.
export function crouch(s: Shot, r = s.release) {
  const none = { dip: null, extension: null, hip: false }
  if (r == null || r < 1) return none
  const { frames, hand } = s
  // Bridge isolated lost samples for timing only, never for angle measurements.
  const angle = (i: number) => {
    const v = frames[i][hand][1]
    if (v != null) return v
    const before = frames[i - 1],
      after = frames[i + 1]
    if (!before || !after || after.t - before.t > 0.15 || after.t <= before.t) return null
    const a = before[hand][1],
      b = after[hand][1]
    if (a == null || b == null || Math.abs(a - b) > 20) return null
    return a + ((b - a) * (frames[i].t - before.t)) / (after.t - before.t)
  }
  const scale = timeScale(s.speed) ?? 1
  const intact = (i: number) =>
    angle(i) != null &&
    frames[i + 1].t - frames[i].t <= 0.15 &&
    frames[i + 1].t > frames[i].t &&
    (frames[r].t - frames[i].t) * scale <= 2.5
  const manual = s.motion?.extension
  if (manual === null) return none
  let low = manual ?? r
  if (manual === undefined && angle(r) != null) {
    for (let i = r - 1; i >= 0 && intact(i); i--) {
      if (angle(i)! < angle(low)!) low = i
      if (angle(i)! - angle(low)! >= 8 && angle(r)! - angle(low)! >= 8) break
    }
    if (angle(r)! - angle(low)! < 8) low = r
  }
  if (low < 0 || (manual != null && low >= r)) return none
  let peak = low
  if (low < r && angle(low) != null) {
    for (let i = low - 1; i >= 0 && intact(i); i--) {
      if (angle(i)! > angle(peak)!) peak = i
      if (angle(peak)! - angle(i)! >= 5) break
    }
  }
  const found = peak < low && angle(peak)! - angle(low)! >= 8
  if (!found) {
    // A visible hip descent and recovery can time a dip when knee motion
    // is foreshortened. Use no coordinates outside the current segment.
    const id = hand === '右手' ? 24 : 23
    const hip = (i: number) => frames[i].points[id]
    const shoulder = frames[r].points[id - 12]
    if (visible(hip(r)) && visible(shoulder) && (manual == null || visible(hip(manual)))) {
      const threshold = Math.max(0.012, (hip(r).y - shoulder.y) * 0.09)
      let bottom = manual ?? r,
        first = r
      for (
        let i = r - 1;
        i >= 0 &&
        visible(hip(i)) &&
        frames[i + 1].t - frames[i].t <= 0.15 &&
        (frames[r].t - frames[i].t) * scale <= 2.5;
        i--
      ) {
        first = i
        if (manual == null && hip(i).y > hip(bottom).y) bottom = i
        if (i < bottom && hip(bottom).y - hip(i).y > threshold && hip(bottom).y - hip(r).y > threshold) break
      }
      if (
        first < bottom &&
        bottom < r &&
        hip(bottom).y - hip(first).y > threshold &&
        hip(bottom).y - hip(r).y > threshold
      ) {
        while (
          first > 0 &&
          visible(hip(first - 1)) &&
          frames[first].t - frames[first - 1].t <= 0.15 &&
          hip(first - 1).y < hip(first).y - 0.001 &&
          (frames[r].t - frames[first - 1].t) * scale <= 2.5
        )
          first--
        return { dip: first, extension: bottom, hip: true }
      }
    }
    if (manual === undefined) return none
  }
  // Skip the standing plateau without drifting into a slow descent.
  const baseline = angle(peak)
  while (
    found &&
    baseline != null &&
    peak + 1 < low &&
    angle(peak + 1)! >= baseline - 2 &&
    angle(peak + 1)! - angle(low)! >= 8
  )
    peak++
  return { dip: found ? peak : null, extension: low, hip: false }
}
export function reviewStart(s: Shot) {
  const r = s.release ?? s.suggestions?.release
  const marked = s.motion?.dip
  const estimate = crouch(s, r)
  if (marked != null && r != null && marked >= 0 && marked < (estimate.extension ?? r)) return marked
  return estimate.dip ?? 0
}
export function describeMotion(s: Shot) {
  const { frames, release: r } = s,
    scale = timeScale(s.speed),
    rates = velocities(s)
  const manual = s.motion?.extension
  const estimate = crouch(s)
  const candidate = estimate.extension
  const extension = r != null && candidate != null && candidate >= 0 && candidate < r ? candidate : null
  const userDip = s.motion?.dip
  const manualDip = userDip != null && userDip >= 0 && r != null && userDip < (extension ?? r)
  const dip = manualDip ? userDip : estimate.dip
  const end = s.motion?.landing
  const landing = r != null && end != null && end > r && end < frames.length ? end : null
  const span = (from: number | null, to: number | null) =>
    from == null || to == null || !scale ? null : (frames[to].t - frames[from].t) * scale
  const phases = [
    { label: '開始下蹲', from: dip, to: extension },
    { label: '向上伸展', from: extension, to: r },
    { label: '球離手', from: r, to: r },
    { label: '跟隨動作', from: r, to: r == null ? null : (landing ?? frames.length - 1) },
    { label: '落地', from: landing, to: landing },
  ].map((p) => ({ ...p, duration: span(p.from, p.to) }))
  const peaks = [0, 1].map((j) => {
    if (r == null || extension == null || scale == null) return null
    let best: number | null = null
    for (let i = extension + 1; i <= r; i++) {
      const value = rates[i][j]
      if (value != null && value > 0 && (best == null || value > rates[best][j]!)) best = i
    }
    const rate = best == null ? null : rates[best][j]
    return best == null || rate == null
      ? null
      : { index: best, t: frames[best].t, rate, relative: (frames[best].t - frames[r].t) * scale }
  })
  return {
    dip,
    dipSource: dip == null ? '未知' : manualDip ? '手動' : estimate.hip ? '髖部高度估計' : '膝角估計',
    bend:
      dip != null &&
      extension != null &&
      frames[dip][s.hand][1] != null &&
      frames[extension][s.hand][1] != null
        ? frames[dip][s.hand][1]! - frames[extension][s.hand][1]!
        : null,
    dipToRelease: span(dip, r),
    scale,
    extension,
    extensionSource:
      extension == null
        ? '未知'
        : manual === undefined
          ? estimate.hip
            ? '髖部高度估計'
            : '膝角估計'
          : '手動',
    landing,
    phases,
    peaks,
    rates,
  }
}
export function sharedWindow(pair: Shot[]) {
  const windows = pair.map((s) => {
    const scale = timeScale(s.speed),
      r = s.release
    if (!scale || r == null) return null
    const times = s.frames.map((f) => (f.t - s.frames[r].t) * scale)
    return { min: times[0], max: times[times.length - 1] }
  })
  if (windows.some((w) => !w)) return null
  return { min: Math.max(...windows.map((w) => w!.min)), max: Math.min(...windows.map((w) => w!.max)) }
}
export function atOffset(s: Shot, seconds: number) {
  const scale = timeScale(s.speed)
  if (!scale || s.release == null) throw Error('需已知倍率與出手時間')
  return indexAt(s.frames, s.frames[s.release].t + seconds / scale + 1e-8)
}
export function summarize(group: Shot[]) {
  const known = group.filter((s) => s.outcome === '命中' || s.outcome === '未中')
  const made = known.filter((s) => s.outcome === '命中').length
  function stats(samples: Shot[], j: number) {
    const xs = samples
      .map((s) => (s.release == null ? null : s.frames[s.release][s.hand][j]))
      .filter((v): v is number => v != null)
    const n = xs.length,
      mean = n ? xs.reduce((a, b) => a + b, 0) / n : null
    return { n, mean, sd: n < 2 ? null : Math.sqrt(xs.reduce((v, x) => v + (x - mean!) ** 2, 0) / (n - 1)) }
  }
  return {
    known: known.length,
    unknown: group.length - known.length,
    made,
    rate: known.length ? made / known.length : null,
    rows: [0, 1, 2, 3].map((j) => [
      stats(group, j),
      stats(
        known.filter((s) => s.outcome === '命中'),
        j,
      ),
      stats(
        known.filter((s) => s.outcome === '未中'),
        j,
      ),
    ]),
  }
}
