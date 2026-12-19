import test from 'node:test'
import assert from 'node:assert/strict'
import { frame, defaults, type Shot } from '../src/analysis.ts'
import { velocities, describeMotion, summarize, sharedWindow, atOffset } from '../src/motion.ts'
import { trajectory, calibration, type Flight } from '../src/flight.ts'
import { ballForce, cue } from '../src/coaching.ts'
import { reviewStart } from '../src/motion.ts'
function shot(times: number[], overrides: Partial<Shot> = {}): Shot {
  return {
    ...defaults,
    frames: times.map((t) => ({ ...frame(t, [], [], 1200, 800), 右手: [30 + t * 50, 90, 0, 90] })),
    w: 1200,
    h: 800,
    release: 0,
    outcome: '未知',
    ...overrides,
  } as Shot
}
function close(a: number | null | undefined, b: number) {
  assert.ok(a != null && Math.abs(a - b) < 1e-6, String(a) + ' vs ' + b)
}
test('irregular intervals and missing samples do not fabricate rates', () => {
  const s = shot([0, 0.04, 0.061, 0.1, 0.32, 0.38, 0.44], { speed: '慢動作 1/4' })
  s.frames[5].右手[0] = null
  const speed = velocities(s)
  close(speed[1][0], 200)
  close(speed[2][0], 200)
  for (const i of [0, 4, 5, 6]) assert.equal(speed[i][0], null)
  assert.ok(
    velocities({ ...s, speed: '倍率未知' })
      .flat()
      .every((v) => v === null),
  )
})
test('extension candidate, manual correction, landing, peak and unknown release', () => {
  const s = shot([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6], { release: 4, motion: { landing: 6 } })
  ;[120, 100, 80, 100, 145, 155, 120].forEach((v, i) => (s.frames[i].右手[1] = v))
  const info = describeMotion(s)
  assert.equal(info.extension, 2)
  assert.equal(info.extensionSource, '膝角估計')
  close(info.phases[1].duration, 0.2)
  close(info.peaks[1]?.rate, 450)
  assert.equal(info.landing, 6)
  assert.equal(describeMotion({ ...s, motion: { extension: 1 } }).extension, 1)
  assert.equal(describeMotion({ ...s, motion: { extension: null } }).extension, null)
  assert.equal(describeMotion({ ...s, release: null }).landing, null)
})
test('synchronized comparison maps two source rates to the same real release clock', () => {
  const a = shot([1, 1.1, 1.2, 1.3], { release: 1 }),
    b = shot([0, 0.4, 0.8, 1.2], { speed: '慢動作 1/4', release: 1 })
  close(sharedWindow([a, b])?.min, -0.1)
  assert.equal(atOffset(a, 0), 1)
  assert.equal(atOffset(b, 0.1), 2)
  assert.equal(sharedWindow([a, { ...b, speed: '倍率未知' }]), null)
})
test('unknown outcomes excluded, sample standard deviation requires n>1', () => {
  const a = shot([0]),
    b = shot([0], { outcome: '命中' }),
    c = shot([0], { outcome: '未中' })
  c.frames[0].右手[0] = null
  const g = summarize([a, b, c])
  close(g.rate, 0.5)
  assert.equal(g.rows[0][0].n, 2)
  assert.equal(g.rows[0][1].sd, null)
  assert.equal(g.rows[0][2].n, 0)
  assert.equal(summarize([a]).rate, null)
})
function flight() {
  const t = Array.from({ length: 11 }, (_, i) => i / 10)
  const f: Flight = {
    origin: { x: 100, y: 700 },
    right: { x: 300, y: 700 },
    up: { x: 100, y: 600 },
    width: '2',
    height: '1',
    confirmed: true,
    points: Object.fromEntries(t.map((u, i) => [i, { x: 100 + 500 * u, y: 500 - 600 * u + 490.5 * u * u }])),
    rim: { x: 550, y: 500 - 600 * 0.9 + 490.5 * 0.81 },
  }
  return shot(t, { flight: f })
}
test('known planar parabola, speed, peak, downward crossing and RMS', () => {
  const s = flight(),
    p = trajectory(s)
  close(p.rmsPx, 0)
  close(p.speedMps, Math.hypot(5, 6))
  close(p.apexRiseM, 36 / 19.62)
  close(p.apexTime, 6 / 9.81)
  close(p.releaseDeg, (Math.atan2(6, 5) * 180) / Math.PI)
  close(p.flightSec, 0.9)
  close(p.entryDeg, (Math.atan2(9.81 * 0.9 - 6, 5) * 180) / Math.PI)
  const slow = trajectory({ ...s, speed: '慢動作 1/4', frames: s.frames.map((f) => ({ ...f, t: f.t * 4 })) })
  close(slow.speedMps, p.speedMps!)
  close(slow.flightSec, 0.9)
})
test('投籃建議以同組資料比較，膝角無變化時提示覆核', () => {
  const sample = (step: number) => {
    const s = shot([0,step,step*2,step*3,step*4], {release:4})
    ;[155,120,95,110,149].forEach((k,i)=>s.frames[i].右手[1]=k)
    return s
  }
  const s=sample(.12),others=[sample(.06),sample(.06),sample(.06)]
  assert.match(cue(s,[s,...others]).text,/中位時間長 0.24/)
  assert.doesNotMatch(cue(s,others.slice(1)).text,/中位時間/)
  s.motion={dip:0,extension:2}
  s.frames[0].右手[1]=95
  assert.match(cue(s,others).title,/核對/)
})
test('下蹲從最後一次屈膝開始，支援手動修正及缺格保護', () => {
  const s = shot(
    Array.from({ length: 10 }, (_, i) => i * 0.1),
    { release: 9 },
  )
  ;[150, 85, 110, 170, 170, 170, 149, 118, 135, 162].forEach((k, i) => (s.frames[i].右手[1] = k))
  const d = describeMotion(s)
  assert.equal(reviewStart(s), 5)
  assert.equal(d.extension, 7)
  close(d.bend, 52)
  close(d.dipToRelease, 0.4)
  assert.equal(reviewStart({ ...s, motion: { dip: 4 } }), 4)
  s.frames[7].右手[1] = null
  assert.equal(describeMotion(s).dip, null)
  assert.equal(reviewStart(s), 0)
  assert.match(cue(s, [s]).title, /下蹲/)
})
test('靜止上推的平均手力計入重力，缺比例、缺時間及非側面時不估算', () => {
  const s = flight()
  s.frames = [...shot([-0.4, -0.3, -0.2, -0.1]).frames, ...s.frames]
  s.flight!.points = Object.fromEntries(Object.entries(s.flight!.points).map(([i, p]) => [Number(i) + 4, p]))
  s.release = 4
  s.push = { rest: 0, grams: 600 }
  const f = ballForce(s)
  close(f.seconds, 0.4)
  close(f.newtons, 0.6 * Math.hypot(5 / 0.4, 6 / 0.4 + 9.81))
  for (const patch of [
    { view: '斜側面 45°' },
    { speed: '倍率未知' },
    { flight: undefined },
    { push: { rest: 0 } },
    { push: { rest: 3, grams: 600 } },
    { push: { grams: 600 } },
    { release: null },
  ]) {
    assert.equal(ballForce({ ...s, ...patch }).newtons, null)
  }
})
test('exclude contact and all later marks, suppress unsupported extrapolation', () => {
  const s = flight()
  s.flight!.contact = 8
  s.flight!.points[8].y = -500
  const p = trajectory(s)
  assert.equal(p.samples, 8)
  close(p.rmsPx, 0)
  assert.equal(p.entryDeg, null)
  assert.equal(p.flightSec, null)
  s.flight!.contact = 4
  assert.equal(trajectory(s).releaseDeg, null)
  s.flight!.contact = 8
  delete s.flight!.points[0]
  assert.equal(trajectory(s).speedMps, null)
})
test('unknown time, missing calibration, wrong plane or scale block metric outputs', () => {
  const s = flight(),
    f = s.flight!
  for (const p of [
    trajectory({ ...s, speed: '倍率未知' }),
    trajectory({ ...s, view: '正面' }),
    trajectory({ ...s, flight: { ...f, confirmed: false } }),
    trajectory({ ...s, flight: { ...f, width: '4', height: '2' } }),
  ]) {
    assert.equal(p.speedMps, null)
    assert.equal(p.apexRiseM, null)
  }
  assert.equal(calibration({ ...f, height: '1.5' }, '側面'), null)
  assert.equal(calibration({ ...f, up: { x: 180, y: 640 } }, '側面'), null)
})
test('no entry on rim miss, obstructed peak, missing release or high residual', () => {
  const s = flight(),
    f = s.flight!
  assert.equal(trajectory({ ...s, release: null }).samples, 0)
  assert.equal(trajectory({ ...s, flight: { ...f, rim: { x: 900, y: f.rim!.y } } }).entryDeg, null)
  const g = flight()
  for (const i of [4, 5, 6, 7]) delete g.flight!.points[i]
  assert.equal(trajectory(g).apexTime, null)
  f.points[4].x += 200
  assert.equal(trajectory(s).releaseDeg, null)
})
