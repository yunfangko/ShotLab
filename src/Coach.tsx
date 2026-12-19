import { useMemo } from 'react'
import { Lightbulb, RotateCcw } from 'lucide-react'
import { deg, type Shot } from './analysis'
import { describeMotion } from './motion'
import { cue, ballForce } from './coaching'
import { ballOptions } from './technique'
import type { Controls } from './Insights'

const seconds = (n: number | null) => (n == null ? '—' : n.toFixed(2) + ' 秒')
export function Steps({
  s,
  index,
  jump,
  edit,
}: {
  s: Shot
  index: number
  jump: (t: number) => void
  edit: () => void
}) {
  const m = useMemo(() => describeMotion(s), [s])
  const follow = s.release != null && s.release < s.frames.length - 1 ? s.release + 1 : null
  const steps = [m.dip, m.extension, s.release, follow]
  if (s.release == null)
    return <div className="stepHelp">先停在球剛離手的影格，按「標記出手」，就能往前找下蹲。</div>
  return (
    <div className="shotSteps">
      <div className="row spread">
        <b>這球怎麼投？</b>
        <button className="link" onClick={edit}>
          修正動作時間
        </button>
      </div>
      <div className="stepTrack">
        {['開始下蹲', '起身伸展', '球離手', '跟隨'].map((label, i) => {
          const f = steps[i]
          const active = f != null && index >= f && !steps.slice(i + 1).some((v) => v != null && v <= index)
          return (
            <button
              key={label}
              disabled={f == null}
              aria-current={active ? 'step' : undefined}
              onClick={() => f != null && jump(s.frames[f].t)}
            >
              {label}
              <small>{f == null ? '未辨識' : s.frames[f].t.toFixed(2) + ' s'}</small>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function Coach({
  s,
  index,
  jump,
  update,
  group,
  forcePage,
  edit,
}: { group: Shot[]; forcePage: boolean; edit: () => void } & Controls) {
  const { m, tip, force } = useMemo(() => {
    const m = describeMotion(s)
    return { m, tip: cue(s, group, m), force: ballForce(s) }
  }, [s, group])
  const { rest, grams, preset } = s.push ?? {}
  const option = ballOptions.find((o) => o.name === preset)
  const [arm, leg] = m.peaks
  const peak = (p: typeof arm) => (p ? p.rate.toFixed(0) + ' °/s' : '—')
  const disabled = s.release == null || index >= s.release || s.view !== '側面'
  return (
    <div className="coach">
      {!forcePage && (
        <>
          <div className="coachTip">
            <h3>
              <Lightbulb size={18} />
              技術建議
            </h3>
            <b>{tip.title}</b>
            <p>{tip.text}</p>
            <button className="link" onClick={() => jump(s.frames[tip.at].t)}>
              <RotateCcw size={15} />
              定位這個動作
            </button>
          </div>
          <h3>這項建議怎麼來的？</h3>
          <ol className="reasoning">
            <li>
              定位離手 ·{' '}
              {s.release == null
                ? '尚未確認'
                : s.frames[s.release].t.toFixed(3) +
                  ' 秒（' +
                  (s.releaseSource === 'auto'
                    ? '自動估計，請覆核'
                    : s.releaseSource === 'reviewed'
                      ? '已覆核'
                      : '手動') +
                  '）'}
            </li>
            <li>
              回溯下蹲 ·{' '}
              {m.dip == null
                ? '下蹲資料不足'
                : m.dipSource + '，從 ' + s.frames[m.dip].t.toFixed(3) + ' 秒開始'}
              。{m.bend != null ? '膝角變化 ' + deg(m.bend) + '。' : ''}
            </li>
            <li>
              比較起身至離手之間的關節角速度。
              {arm && leg
                ? '伸膝與伸肘峰值分別出現在 ' + leg.t.toFixed(3) + ' 秒與 ' + arm.t.toFixed(3) + ' 秒。'
                : '缺少可靠峰值時不推論先後。'}
            </li>
          </ol>
          <p className="fine">
            節奏比較採同組其他至少三球的中位數，差異超過 15% 且大於 0.08 秒才提示。伸肘峰值早於伸膝超過 0.08
            秒，或離手約 0.2 秒後肘角縮小超過 20°，會提醒回看。這些是程式提示門檻，並非投籃標準。
          </p>
        </>
      )}
      <div className="row spread">
        <h3>發力節奏</h3>
        <button className="link" onClick={edit}>
          查看分期
        </button>
      </div>
      <dl>
        {[
          ['下蹲至離手', seconds(m.dipToRelease)],
          ['下蹲膝角變化', deg(m.bend)],
          ['伸膝速度峰值', peak(leg)],
          ['伸肘速度峰值', peak(arm)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="fine">
        {leg && arm
          ? leg.index === arm.index
            ? '伸膝與伸肘在同一格達到速度峰值。'
            : (leg.index < arm.index ? '伸膝' : '伸肘') +
              '先達到速度峰值，相差 ' +
              Math.abs(leg.relative - arm.relative).toFixed(3) +
              ' 秒。'
          : '需要清楚的關節、動作分期和已知影片倍率。'}{' '}
        角速度表示動作快慢。
      </p>
      {forcePage ? (
        <details className="pushCalc" open>
          <summary>
            估算手對球的平均作用力 {force.newtons == null ? '' : ' · ' + force.newtons.toFixed(1) + ' N'}
          </summary>
          <p className="fine">
            只適用於固定側面、球從近乎靜止開始、雙手持續接觸到離手的投籃。若球持續移動或接球即投，請跳過此估算。
          </p>
          <label>
            常用球款
            <select
              value={preset ?? ''}
              onChange={(e) => {
                const item = ballOptions.find((o) => o.name === e.target.value)
                update({ push: { rest, grams: item?.grams ?? grams, preset: item?.name } })
              }}
            >
              <option value="">自訂球重</option>
              {ballOptions.map((o) => (
                <option value={o.name} key={o.name}>
                  {o.name} · 約 {o.grams} g
                </option>
              ))}
            </select>
          </label>
          {option && (
            <p className="fine">
              採用{' '}
              <a href="https://www.spalding.com/size-guide/basketball" target="_blank" rel="noreferrer">
                斯伯丁尺寸表
              </a>{' '}
              {option.range} 的中間值，力量僅為估算，可輸入實測值取代。
            </p>
          )}
          <label>
            球重（公克）
            <input
              type="number"
              min="1"
              step="any"
              placeholder="填入實際球重"
              value={grams ?? ''}
              onChange={(e) =>
                update({ push: { rest, grams: e.target.value === '' ? undefined : Number(e.target.value) } })
              }
            />
          </label>
          <button
            className="outline full"
            disabled={disabled}
            onClick={() => update({ push: { grams, preset, rest: index } })}
          >
            此格球近乎靜止，開始上推
          </button>
          {rest != null && (
            <div className="row spread">
              <button className="link" onClick={() => jump(s.frames[rest].t)}>
                起點 {s.frames[rest].t.toFixed(3)} s
              </button>
              <button className="link" onClick={() => update({ push: { grams, preset } })}>
                清除起點
              </button>
            </div>
          )}
          {force.newtons == null ? (
            <p className="warning">{force.reason}</p>
          ) : (
            <p>
              上推至離手共 {seconds(force.seconds)}，平面平均作用力向量的大小約{' '}
              <b>{force.newtons.toFixed(1)} N</b>。
            </p>
          )}
          <p className="fine">
            由球重、出手速度與方向、上推時間估計，已計入重力，忽略空氣阻力及離開畫面平面的運動。不能代表腿部力量、肌肉出力或瞬間峰值。
          </p>
        </details>
      ) : (
        <details>
          <summary>建議依據與教學影片</summary>
          <p className="fine">
            依本球的二維角度與時間提示回看重點，並非動作評分。比較節奏時使用同組至少三個其他有效樣本。以下連結將開啟外部網站。
          </p>
          <a href="https://jr.nba.com/video/fundamentals-of-shooting/" target="_blank" rel="noreferrer">
            Jr. NBA 投籃基本功影片 ↗
          </a>
          <a href="https://jr.nba.com/basketball-practice-plans/rookie" target="_blank" rel="noreferrer">
            Jr. NBA 基礎練習 ↗
          </a>
          <a href="https://pubmed.ncbi.nlm.nih.gov/35050967/" target="_blank" rel="noreferrer">
            兩分球與三分球動作研究 ↗
          </a>
          <a
            href="https://openstax.org/books/physics/pages/8-1-linear-momentum-force-and-impulse"
            target="_blank"
            rel="noreferrer"
          >
            OpenStax 動量與衝量 ↗
          </a>
        </details>
      )}
    </div>
  )
}
