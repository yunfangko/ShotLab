import { useMemo } from 'react'
import { deg, type Shot } from './analysis'
import { oblique, parallelAtFrame, parallelTrace } from './technique'

type Props = {
  shot: Shot
  index: number
  jump: (t: number) => void
  tolerance: number
}

export function ParallelTrace({ shot, index, jump, tolerance }: Props) {
  const trace = useMemo(() => parallelTrace(shot), [shot])
  if (!trace)
    return shot.release != null && (shot.view === '側面' || shot.view === oblique) ? (
      <p className="fine">在「動作分期」確認下蹲或起身時間後，即可查看角度變化。</p>
    ) : null
  const { start, end, samples, extension, dip, peak, valid } = trace
  const first = shot.frames[start].t,
    last = shot.frames[end].t
  if (last <= first) return null
  const current = samples[index - start]
  const directions = current?.projection != null ? parallelAtFrame(shot, index).lines : null
  const upper = Math.min(
    90,
    Math.max(20, Math.ceil((Math.max(tolerance, ...samples.map((p) => p.angle ?? 0)) + 2) / 10) * 10),
  )
  const x = (t: number) => 36 + (274 * (t - first)) / (last - first)
  const y = (a: number) => 105 - (91 * a) / upper
  const path = samples
    .map(({ angle, t }, i) => {
      const prev = samples[i - 1]
      if (angle == null) return ''
      const gap = prev?.angle == null || t - prev.t > 0.15
      return (gap ? 'M' : 'L') + x(t) + ',' + y(angle)
    })
    .join(' ')
  const markers = [
    { label: '開始下蹲', i: dip },
    { label: '最低點', i: extension },
    { label: '離手', i: end },
  ]
  return (
    <div className="angleTrace">
      <div className="row spread wrap">
        <b>
          {dip == null ? '起身' : '下蹲'}到離手 · {shot.view === oblique ? '3D 估計' : '2D 夾角'}
        </b>
        <span>{current ? current.t.toFixed(3) + ' s　' + deg(current.angle) : '目前在區間外'}</span>
      </div>
      {directions && current && (
        <div className="traceDirections">
          <svg role="img" aria-label="當格軀幹與小腿的畫面方向" viewBox="0 0 128 80">
            <path d="M64 6 V70 M6 70 H122" stroke="#637585" strokeDasharray="3 4" />
            {directions.map(([a, b], i) => {
              const dx = (b.x - a.x) * shot.w,
                dy = (b.y - a.y) * shot.h
              const scale = ((dy > 0 ? -1 : 1) * (i ? 48 : 57)) / Math.hypot(dx, dy)
              return (
                <line
                  key={i}
                  x1={64}
                  y1={70}
                  x2={64 + dx * scale}
                  y2={70 + dy * scale}
                  stroke={i ? '#65eff8' : '#ff7029'}
                  strokeWidth={i ? 3 : 5}
                  strokeLinecap="round"
                />
              )
            })}
            <circle cx="64" cy="70" r="4" fill="white" />
          </svg>
          <div>
            當格畫面夾角 <b>{deg(current.projection)}</b>
            <small>兩線移至同一起點</small>
          </div>
        </div>
      )}
      <div className="tracePlot">
        <svg aria-label="小腿與軀幹夾角變化" role="img" viewBox="0 0 320 120">
          <rect x="36" width="274" y={y(tolerance)} height={105 - y(tolerance)} fill="#dbf2eb" />
          {[0, upper / 2, upper].map((a) => (
            <g key={a}>
              <line x1="36" x2="310" y1={y(a)} y2={y(a)} stroke="#d9e0e8" />
              <text x="30" y={y(a) + 4} textAnchor="end" fill="#536577" fontSize="11">
                {a}°
              </text>
            </g>
          ))}
          <line x1="36" x2="310" y1={y(tolerance)} y2={y(tolerance)} stroke="#138872" strokeDasharray="4 3" />
          {extension != null && (
            <line
              x1={x(shot.frames[extension].t)}
              x2={x(shot.frames[extension].t)}
              y1="14"
              y2="105"
              stroke="#70859c"
              strokeDasharray="2 3"
            />
          )}
          <path d={path} fill="none" stroke="#243e59" strokeWidth="2" strokeLinejoin="round" />
          {samples.map(
            (p) =>
              p.angle != null && <circle key={p.index} cx={x(p.t)} cy={y(p.angle)} r="1.8" fill="#243e59" />,
          )}
          {current && (
            <g stroke="#e65319">
              <line x1={x(current.t)} x2={x(current.t)} y1="10" y2="109" strokeWidth="1.5" />
              {current.angle != null && (
                <circle cx={x(current.t)} cy={y(current.angle)} r="4" fill="white" strokeWidth="2" />
              )}
            </g>
          )}
        </svg>
        <input
          type="range"
          aria-label="回看夾角變化"
          min={first}
          max={last}
          step="any"
          value={current?.t ?? (index < start ? first : last)}
          onChange={(e) => jump(+e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            jump(shot.frames[Math.min(end, Math.max(start, index + (e.key === 'ArrowRight' ? 1 : -1)))].t)
          }}
        />
      </div>
      <div className="traceStops">
        {markers.map(({ label, i }) => (
          <button
            key={label}
            disabled={i == null}
            aria-pressed={i === index}
            onClick={() => i != null && jump(shot.frames[i].t)}
          >
            {label}
            <b>{deg(i == null ? null : samples[i - start]?.angle)}</b>
          </button>
        ))}
      </div>
      <p className="fine">
        拖曳曲線回看原片。綠區為容許範圍，僅在目標影格判斷達標。有效 {valid} / {samples.length} 格。
      </p>
      {peak != null && valid > 1 && (
        <button className="link" onClick={() => jump(shot.frames[peak].t)}>
          回看最大夾角 {deg(samples[peak - start].angle)} · {shot.frames[peak].t.toFixed(3)} s
        </button>
      )}
    </div>
  )
}
