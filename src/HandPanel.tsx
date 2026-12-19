import { useMemo } from 'react'
import { deg, type Shot, type Point } from './analysis'
import { handPose, handSamples } from './hand'
import { describeValues } from './stability'

export function HandPanel({
  s,
  shots,
  index,
  jump,
}: {
  s: Shot
  shots: Shot[]
  index: number
  jump: (t: number) => void
}) {
  const pose = handPose(s, index)
  const samples = useMemo(() => handSamples(s), [s])
  const others = useMemo(
    () =>
      describeValues(
        shots
          .filter(
            (o) =>
              o.id !== s.id &&
              o.hand === s.hand &&
              o.view === s.view &&
              o.distance === s.distance &&
              o.type === s.type &&
              o.model === s.model,
          )
          .map((o) => ({ value: handPose(o, o.release)?.bend ?? null, frame: o.release })),
      ),
    [shots, s],
  )
  const release = samples[1]?.bend
  const fingers = pose ? [pose.index, pose.pinky, pose.thumb].filter((p): p is Point => !!p) : []
  const point = (p: Point) => [p.x * s.w, p.y * s.h]
  const points = pose ? [pose.elbow, pose.wrist, ...fingers].map(point) : []
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs),
    h = Math.max(...ys) - Math.min(...ys)
  const margin = Math.max(w, h) * 0.13
  return (
    <section className="handPanel">
      <div className="row spread">
        <h3>手部細節</h3>
        <small>{s.hand} · 2D 投影</small>
      </div>
      <div className="handDetail">
        {pose ? (
          <>
            <svg
              role="img"
              aria-label="投籃手局部骨架"
              viewBox={[
                Math.min(...xs) - margin,
                Math.min(...ys) - margin,
                w + 2 * margin,
                h + 2 * margin,
              ].join(' ')}
            >
              {[pose.elbow, ...fingers].map((p, i) => (
                <line
                  key={i}
                  x1={point(pose.wrist)[0]}
                  y1={point(pose.wrist)[1]}
                  x2={point(p)[0]}
                  y2={point(p)[1]}
                  stroke={i ? '#65eff8' : '#ff8947'}
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {points.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={margin * (i === 1 ? 0.32 : 0.19)} fill="white" />
              ))}
            </svg>
            <div>
              當格手腕轉折<strong>{deg(pose.bend)}</strong>
              <small>{s.frames[index].t.toFixed(3)} 秒</small>
            </div>
          </>
        ) : (
          <p>這格手部被遮擋或投影太短，無法量測。請逐格查看相鄰畫面。</p>
        )}
      </div>
      <p className="fine">
        橘線為前臂，青線為可見的手指方向。以肘到腕、腕到食指與小指中點的方向差估計轉折，直線延伸為 0°。
      </p>
      {!samples.length ? (
        <p className="warning">先標記出手，即可比較離手前後。</p>
      ) : (
        <>
          <div className="handSamples">
            {samples.map(({ frame, elapsed, bend }, i) => (
              <button
                key={i}
                disabled={frame == null}
                aria-pressed={frame === index}
                onClick={() => frame != null && jump(s.frames[frame].t)}
              >
                {['離手前', '離手', '離手後'][i]}
                <b>{deg(bend)}</b>
                <small>
                  {elapsed == null ? '缺資料' : (elapsed > 0 ? '+' : '') + Math.round(elapsed * 1000) + ' ms'}
                </small>
              </button>
            ))}
          </div>
          <p className="fine">
            點選回看離手前後約 0.1 秒的影格。遮擋或缺格時不補值，倍率未知時只比較離手當格。
          </p>
          {shots.length > 1 && (
            <div className="handBaseline">
              <b>與自己其他球比較</b>
              <p>
                {release != null && others.mean != null && others.sd != null
                  ? '其他 ' +
                    others.n +
                    ' 球離手平均 ' +
                    deg(others.mean) +
                    '，標準差 ' +
                    deg(others.sd) +
                    '。本球與平均相差 ' +
                    deg(Math.abs(release - others.mean)) +
                    '。'
                  : '需要本球及同條件的另外兩球都有可用的離手手部資料。'}
              </p>
            </div>
          )}
        </>
      )}
      <p className="fine">僅供同人、同機位回看。手部輪廓來自姿勢模型，無法據此判斷手指施力或球的旋轉。</p>
    </section>
  )
}
