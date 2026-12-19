import { useRef, useEffect, useMemo } from 'react'
import { describeMotion } from './motion'
import { centerAnchor, neckAnchor, drawablePoint, goalKind, parallelAtFrame } from './technique'
import {
  colors,
  skeletonLinks,
  joints,
  visible,
  neck,
  neckCenter,
  pelvis,
  type Shot,
  type Frame,
} from './analysis'
import { handPose } from './hand'

export function Skeleton({
  shot,
  frame,
  angles = false,
  simple = false,
  goalLines = false,
  showHand = false,
}: {
  shot: Shot
  frame: Frame
  angles?: boolean
  simple?: boolean
  goalLines?: boolean
  showHand?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!,
      c = canvas.getContext('2d')!
    const { width: w, height: h } = canvas
    c.clearRect(0, 0, w, h)
    const unit = Math.max(w, h) / 640
    c.lineWidth = (simple ? 2 : 2.6) * unit
    c.lineCap = 'round'
    c.shadowColor = '#0008'
    c.shadowBlur = 3 * unit
    const p = frame.points
    const index = shot.frames.indexOf(frame)
    const side = shot.hand === '右手' ? 1 : 0
    const links = skeletonLinks(shot.hand, simple)
    const drawing = new Map(
      [...new Set(links.flat())].map((id) => [
        id,
        id === neckCenter
          ? neckAnchor(shot, index)
          : id === neck
            ? centerAnchor(shot.frames, index, 11)
            : id === pelvis
              ? centerAnchor(shot.frames, index, 23)
              : drawablePoint(shot.frames, index, id),
      ]),
    )
    const connected = new Set<number>()
    for (const [a, b] of links) {
      const from = drawing.get(a),
        to = drawing.get(b)
      if (!from || !to) continue
      connected.add(a)
      connected.add(b)
      c.setLineDash(from.estimated || to.estimated ? [5 * unit, 4 * unit] : [])
      c.strokeStyle = a === neck || a % 2 === 1 - side ? '#ff7029' : '#69e1ff'
      c.beginPath()
      c.moveTo(from.p.x * w, from.p.y * h)
      c.lineTo(to.p.x * w, to.p.y * h)
      c.stroke()
    }
    c.setLineDash([])
    if (showHand) {
      const hand = handPose(shot, index)
      if (hand) {
        c.strokeStyle = '#65eff8'
        c.lineWidth = 2.5 * unit
        c.beginPath()
        for (const tip of [hand.index, hand.pinky, hand.thumb]) {
          if (!tip) continue
          c.moveTo(hand.wrist.x * w, hand.wrist.y * h)
          c.lineTo(tip.x * w, tip.y * h)
        }
        c.stroke()
      }
    }
    const kind = goalLines && goalKind(shot.goal?.note ?? '')
    if (kind === 'parallel' || kind === 'crouchParallel') {
      parallelAtFrame(shot, index).lines?.forEach(([a, b], j) => {
        c.strokeStyle = j ? '#65eff8' : '#ff7029'
        c.lineWidth = 4 * unit
        c.beginPath()
        c.moveTo(a.x * w, a.y * h)
        c.lineTo(b.x * w, b.y * h)
        c.stroke()
      })
    }
    for (const i of connected) {
      const joint = drawing.get(i)
      if (!joint || joint.estimated) continue
      c.beginPath()
      c.arc(joint.p.x * w, joint.p.y * h, (simple ? 2.5 : 3.5) * unit, 0, Math.PI * 2)
      c.fillStyle = 'white'
      c.fill()
    }
    if (angles) {
      c.font = 'bold ' + Math.max(10, 16 * unit) + 'px Segoe UI, sans-serif'
      c.textBaseline = 'middle'
      const used: number[] = []
      ;[13, 25, 11, 23].forEach((base, j) => {
        const q = p[base + (shot.hand === '右手' ? 1 : 0)],
          a = frame[shot.hand][j]
        if (a == null || !visible(q)) return
        const label = joints[j] + ' ' + a.toFixed(1) + '°'
        const width = c.measureText(label).width + 12 * unit
        const x = Math.min(w - width, Math.max(0, q.x * w + (q.x > 0.5 ? -width - 12 * unit : 12 * unit)))
        let y = Math.max(13 * unit, Math.min(h - 13 * unit, q.y * h))
        while (used.some((v) => Math.abs(v - y) < 26 * unit) && y + 39 * unit < h) y += 26 * unit
        used.push(y)
        c.fillStyle = '#111b29df'
        c.fillRect(x, y - 12 * unit, width, 24 * unit)
        c.fillStyle = '#fff'
        c.fillText(label, x + 6 * unit, y)
      })
    }
  }, [shot, frame, angles, simple, goalLines, showHand])
  return <canvas aria-label="人體骨架" ref={ref} width={shot.w} height={shot.h} />
}

export function Graph({
  s,
  index,
  jump,
  motion = false,
}: {
  s: Shot
  index: number
  jump: (t: number) => void
  motion?: boolean
}) {
  const { frames, hand, start, end } = s
  const analysis = useMemo(() => (motion ? describeMotion(s) : null), [motion, s])
  const data = analysis?.rates ?? frames.map((f) => f[hand])
  const names = motion ? joints.slice(0, 2) : joints
  const bound = motion
    ? Math.ceil(data.reduce((m, row) => Math.max(m, Math.abs(row[0] ?? 0), Math.abs(row[1] ?? 0)), 1) / 10) *
      10
    : 180
  const low = motion ? -bound : 0
  const margin = motion ? 52 : 36
  const x = (t: number) => margin + ((t - start) / (end - start)) * (582 - margin)
  const y = (a: number) => 148 - ((a - low) / (bound - low)) * 132
  const extension = analysis?.extension
  if (analysis && !analysis.scale) return <div className="graph fine">原片倍率未知，角速度曲線暫不顯示。</div>
  return (
    <div className="graph">
      <div className="row spread">
        <b>{motion ? '角速度（°/s）' : '關節角度變化'}</b>
        <small>{extension != null ? '淺橘區間為向上伸展' : '拖曳曲線定位影格'}</small>
      </div>
      <svg
        viewBox="0 0 600 179"
        aria-label={motion ? '肘膝角速度曲線' : '2D 關節角度曲線'}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
      >
        {extension != null && s.release != null && (
          <rect
            x={x(frames[extension].t)}
            width={x(frames[s.release].t) - x(frames[extension].t)}
            y={16}
            height={132}
            fill="#fff1e7"
          />
        )}
        {(motion ? [-bound, -bound / 2, 0, bound / 2, bound] : [0, 45, 90, 135, 180]).map((a) => (
          <g key={a}>
            <text y={y(a) + 4} x={0}>
              {a}
              {!motion && '°'}
            </text>
            <path d={'M' + margin + ' ' + y(a) + ' H582'} stroke={a === 0 ? '#a8b0bc' : '#e4e5e8'} />
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <text key={v} textAnchor={v === 1 ? 'end' : 'middle'} y="171" x={margin + v * (582 - margin)}>
            {(start + v * (end - start)).toFixed(2)}s
          </text>
        ))}
        {names.map((name, j) => {
          let path = '',
            last = -Infinity
          for (const [i, f] of frames.entries()) {
            const a = data[i][j]
            if (a == null) {
              last = -Infinity
              continue
            }
            path += (f.t - last > 0.15 ? 'M' : 'L') + x(f.t) + ' ' + y(a)
            last = f.t
          }
          const current = data[index][j]
          const peak = analysis?.peaks[j]
          return (
            <g key={name}>
              <path d={path} fill="none" stroke={colors[j]} strokeWidth={2} />
              {peak?.rate != null && (
                <circle
                  cx={x(peak.t)}
                  cy={y(peak.rate)}
                  r={5}
                  stroke={colors[j]}
                  strokeWidth={2}
                  fill="white"
                />
              )}
              {current != null && <circle cx={x(frames[index].t)} cy={y(current)} r={4} fill={colors[j]} />}
            </g>
          )
        })}
        {s.release != null && (
          <path
            d={'M' + x(frames[s.release].t) + ' 8v140'}
            stroke="#ff5a17"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
        )}
        <path d={'M' + x(frames[index].t) + ' 8v140'} stroke="#222" />
      </svg>
      <div className="row legend">
        {names.map((name, i) => (
          <span key={name}>
            <i style={{ background: colors[i] }} />
            {name}
          </span>
        ))}
      </div>
    </div>
  )
  function move(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    jump(start + ((((e.clientX - rect.left) / rect.width) * 600 - margin) / (582 - margin)) * (end - start))
  }
}
