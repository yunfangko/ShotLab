import { useMemo, useState } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import type { Shot } from './analysis'
import { stability, posture, power, fmtStat, labels, type Metric } from './stability'
import './stability.css'

type Props = {
  shots: Shot[]
  numbers?: number[]
  current?: number
  locate?: (i: number, frame: number) => void
}
export function Stability({ shots, numbers, current, locate }: Props) {
  const { metrics, spatial, compatible, mixedMass, auto } = useMemo(() => stability(shots), [shots])
  const [key, setKey] = useState<Metric>('elbow')
  const pose = posture.includes(key)
  const metric = metrics.find((m) => m.key === key)!
  const { samples, mean, sd, n, low, high, range, furthest } = metric
  const fmt = (v: number | null) => fmtStat(key, v)
  const mode = pose
    ? spatial && key !== 'wrist'
      ? '3D 關節估計'
      : '2D 畫面投影'
    : key === 'force'
      ? '校準後估算'
      : key === 'arm' || key === 'leg'
        ? '2D 投影角速度'
        : '依原片倍率換算'
  const subset = metrics.filter((m) => (pose ? posture : power).includes(m.key))
  const maxDelta = Math.max(...samples.map((s) => Math.abs((s.value ?? mean ?? 0) - (mean ?? 0))), 1)
  const reason =
    key === 'force'
      ? mixedMass
        ? '這組使用不同球重，請選相同重量再比較。'
        : shots[0].view !== '側面'
          ? '牛頓估算需要固定側面校準。此視角可比較伸膝、伸肘和發力時間。'
          : '請在「發力分析」填球重、標記上推起點，並完成平面校準與球路標記。'
      : key === 'wrist'
        ? '需看清投籃側的肘、腕、食指和小指。'
        : key === 'crouch'
          ? '請核對下蹲最低點和關節可見度。'
          : pose
            ? '請核對離手影格和關節可見度。' + (spatial ? '深度不足時不採用平面角度替代。' : '')
            : '請確認影片倍率、下蹲與起身時間，並核對關節辨識。'
  return (
    <section className="stability">
      <div className="row spread">
        <h3>
          <ChartNoAxesCombined size={19} />
          多球穩定度
        </h3>
        <small>
          {shots[0].view} · {shots.length} 球
        </small>
      </div>
      {!compatible ? (
        <p className="warning">請選擇投籃手、視角、距離與投籃類型相同的紀錄。</p>
      ) : (
        <>
          <div className="segments">
            <button aria-pressed={pose} onClick={() => setKey('elbow')}>
              出手姿勢
            </button>
            <button aria-pressed={!pose} onClick={() => setKey('duration')}>
              發力節奏
            </button>
          </div>
          <div className="metricGrid">
            <div>
              <span>選擇比較項目</span>
              <span>平均</span>
              <span>標準差</span>
              <span>有效球</span>
            </div>
            {subset.map((m) => (
              <button key={m.key} aria-pressed={key === m.key} onClick={() => setKey(m.key)}>
                <b>{labels[m.key]}</b>
                <span>{fmtStat(m.key, m.mean)}</span>
                <span>{fmtStat(m.key, m.sd)}</span>
                <span>
                  {m.n}/{shots.length}
                </span>
              </button>
            ))}
          </div>
          <p className="fine">
            同一項目的標準差愈小，這組動作愈一致。不同單位不能直接比較。
            {auto > 0 ? '有 ' + auto + ' 球採用自動離手時間，建議先覆核。' : ''}
          </p>
          <div className="row spread">
            <b>{labels[key]} · 逐球差異</b>
            <small>{mode}</small>
          </div>
          {n < 2 ? (
            <p className="warning">
              目前有 {n} 球可用，至少需兩球。{reason}
            </p>
          ) : (
            <>
              <p className="spreadNote">
                最小 {fmt(low!.v)}，最大 {fmt(high!.v)}，相差 <b>{fmt(range)}</b>。
                {furthest
                  ? '第 ' +
                    (numbers?.[furthest.i] ?? furthest.i + 1) +
                    ' 球與平均值相差 ' +
                    fmt(Math.abs(furthest.v - mean!)) +
                    '，可優先回看。'
                  : n === 2
                    ? '兩球僅供初步對照。'
                    : '本組各球數值相同。'}
              </p>
              <div className="deviationLegend">
                <span>低於平均</span>
                <span>平均 {fmt(mean)}</span>
                <span>高於平均</span>
              </div>
              <div className="deviationList">
                {samples.map(({ value, frame }, i) => {
                  const delta = value == null ? 0 : value - mean!
                  const size = (Math.abs(delta) / maxDelta) * 47
                  const cells = (
                    <>
                      <span>第 {numbers?.[i] ?? i + 1} 球</span>
                      <span className="deviationAxis">
                        {value != null && (
                          <i
                            style={{
                              left: (delta < 0 ? 50 - size : 50) + '%',
                              width: size + '%',
                              background: delta < 0 ? '#287e8e' : '#ed6b2c',
                            }}
                          />
                        )}
                      </span>
                      <b>{fmt(value)}</b>
                    </>
                  )
                  return locate ? (
                    <button
                      key={shots[i].id}
                      aria-pressed={current === i}
                      disabled={value == null || frame == null}
                      onClick={() => locate(i, frame!)}
                    >
                      {cells}
                    </button>
                  ) : (
                    <div key={shots[i].id}>{cells}</div>
                  )
                })}
              </div>
              {locate && (
                <p className="fine">點球號跳至對應影格。柱長表示與本組平均的差距，顏色只區分高低。</p>
              )}
            </>
          )}
          {key === 'sequence' && (
            <p className="fine">伸肘峰值時間減去伸膝峰值時間。正值表示膝先達峰，負值表示肘先達峰。</p>
          )}
          {key === 'force' && n >= 2 && (
            <p className="fine">只比較相同球重下的手對球平均力估計，無法代表肌肉力量。</p>
          )}
          {(key === 'parallel' || key === 'crouch') && (
            <p className="fine">
              比較橘色軀幹中線（雙髖中點到雙肩中點）與投籃側小腿。夾角愈接近 0°，兩線愈平行。
            </p>
          )}
          {key === 'wrist' && (
            <p className="fine">取前臂與手部方向的二維轉折角。請固定機位，僅比較同一位投籃者。</p>
          )}
          {n >= 2 && n < shots.length && (
            <p className="fine">
              已略過 {shots.length - n} 球的缺失值。{reason}
            </p>
          )}
          <details>
            <summary>怎麼判讀穩定度？</summary>
            <p className="fine">
              先比較同一人、同機位、同位置的重複投籃。每一列只計有效資料，採樣本標準差。數據集中代表動作重複性高，是否命中仍要另外看。
              {spatial ? '姿勢使用單鏡頭推估的三維關節，深度誤差也可能造成差異。' : ''}
              發力節奏使用分期時間與二維角速度，無法由快慢推算施力大小。
            </p>
          </details>
        </>
      )}
    </section>
  )
}
