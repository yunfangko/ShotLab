import { useMemo } from 'react'
import { deg, type Shot, type Config } from './analysis'
import { describeMotion } from './motion'
import { defaultGoal, goalKind, goalFrame, parallelAtRelease, parallelAtCrouch, oblique } from './technique'
import { ParallelTrace } from './ParallelTrace'

type Goal = NonNullable<Config['goal']>
type Props = { goal?: Goal; setGoal: (g: Goal) => void }
const examples = [
  '出手時小腿跟背部平行',
  '下蹲時，背部與小腿平行',
  '下蹲到離手的節奏一致',
  '比較伸膝和伸肘的順序',
]
export function GoalInput({ goal = defaultGoal, setGoal }: Props) {
  return (
    <div className="goalInput">
      <label>
        本次訓練目標（選填）
        <textarea
          value={goal.note}
          rows={2}
          maxLength={240}
          placeholder="例如，出手時小腿跟背部平行"
          onChange={(e) => setGoal({ ...goal, note: e.target.value })}
        />
      </label>
      <div className="row wrap">
        {examples.map((x) => (
          <button
            key={x}
            className="goalChip"
            aria-pressed={goal.note === x}
            onClick={() => setGoal({ ...goal, note: x })}
          >
            {x}
          </button>
        ))}
      </div>
      {goal.note && (
        <button className="link" onClick={() => setGoal({ ...defaultGoal })}>
          清除目標
        </button>
      )}
    </div>
  )
}

export function GoalPanel({
  s,
  index,
  locate,
  reveal,
  group,
  jump,
  setGoal,
}: {
  s: Shot
  index: number
  locate: (i: number, frame?: number) => void
  reveal: () => void
  group: Shot[]
  jump: (t: number) => void
} & Pick<Props, 'setGoal'>) {
  const goal = s.goal ?? defaultGoal
  const kind = goalKind(goal.note)
  const atCrouch = kind === 'crouchParallel'
  const parallel = atCrouch || kind === 'parallel'
  const measure = atCrouch ? parallelAtCrouch : parallelAtRelease
  const g = measure(s)
  const spatial = s.view === oblique
  const m = useMemo(() => describeMotion(s), [s])
  const target = atCrouch ? m.extension : s.release
  const phase = atCrouch ? '下蹲最低點' : '離手當格'
  const [arm, leg] = m.peaks
  const eligible = useMemo(
    () =>
      group.filter(
        (p) => p.view === s.view && p.type === s.type && p.distance === s.distance && p.hand === s.hand,
      ),
    [group, s],
  )
  const rows = useMemo(
    () =>
      parallel ? eligible.map((p) => ({ shot: p, result: measure(p), target: goalFrame(p, goal.note) })) : [],
    [eligible, measure, parallel, goal.note],
  )
  const compared = rows.filter((x) => x.result.angle != null)
  const times =
    kind === 'rhythm'
      ? eligible.map((o) => describeMotion(o).dipToRelease).filter((n): n is number => n != null)
      : []
  const go = (i: number | null) => {
    if (i != null) jump(s.frames[i].t)
  }
  return (
    <section className="goalPanel">
      <h3>目標分析</h3>
      <p className="fine">整組共用一個目標。依文字選取可用的 AI 姿勢數據，原始量測與一般建議保持不變。</p>
      <GoalInput goal={goal} setGoal={setGoal} />
      {!goal.note.trim() ? (
        <p>可輸入自己的目標，或點上方範例開始。</p>
      ) : parallel ? (
        <>
          <h3>{phase} · 小腿與軀幹方向</h3>
          {atCrouch && target != null && (
            <p className="fine">
              取下蹲轉為起身的那一格（{s.frames[target].t.toFixed(3)} 秒，{m.extensionSource}
              ）。可在「動作分期」修正起身時間。
            </p>
          )}
          <label>
            容許夾角 {goal.tolerance}°{' '}
            <input
              type="range"
              min="0"
              max="30"
              step="1"
              value={goal.tolerance}
              onChange={(e) => setGoal({ ...goal, tolerance: +e.target.value })}
            />
          </label>
          <p className="fine">10° 是可調的起始設定，並非技術標準。</p>
          <b className="measureMode">
            {spatial ? '斜側面 45° · 3D 空間夾角估計' : s.view === '側面' ? '側面 · 2D 投影夾角' : s.view}
          </b>
          <p className="traceKey">
            <b>橘線</b>是雙髖中點到雙肩中點的軀幹中線，<b>青線</b>是投籃側小腿。愈接近 0°，兩線愈平行。
          </p>
          {g.reason ? (
            <p className="warning">{g.reason}</p>
          ) : (
            <>
              <div className="targetReadout">
                <b>{deg(g.angle)}</b>
                {phase} · {g.met ? '在目標範圍內' : '高於設定容許值 ' + deg(g.angle! - goal.tolerance)}
              </div>
            </>
          )}
          {spatial && g.lines && (
            <p className="fine">
              {phase}的畫面夾角為 {deg(g.projection)}。45° 斜拍以同一組端點的 3D
              估計判斷，單鏡頭深度可能有誤差。
            </p>
          )}
          <button
            className="outline full"
            disabled={target == null}
            onClick={() => {
              go(target)
              reveal()
            }}
          >
            {atCrouch ? '查看下蹲最低點對照線' : '查看離手對照線'}
          </button>
          <small>查看對照線時會開啟骨架並跳到目標影格。</small>
          <ParallelTrace shot={s} index={index} jump={jump} tolerance={goal.tolerance} />
          {group.length > 1 && (
            <div className="goalShots">
              <b>{phase} · 逐球比較</b>
              <p className="fine">
                同條件 {eligible.length} 球中，{compared.length} 球可比較，
                {compared.filter((v) => v.result.met).length} 球在範圍內。
              </p>
              {rows.map(({ shot, result, target }) => (
                <button
                  key={shot.id}
                  aria-pressed={shot.id === s.id}
                  disabled={target == null}
                  onClick={() => locate(group.indexOf(shot), target ?? undefined)}
                >
                  <span>第 {group.indexOf(shot) + 1} 球</span>
                  <b>{deg(result.angle)}</b>
                  <span>
                    {result.met == null
                      ? '資料不足'
                      : result.met
                        ? '範圍內'
                        : '超出 ' + deg(result.angle! - goal.tolerance)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : kind === 'rhythm' ? (
        <>
          <h3>從下蹲到離手</h3>
          <p>
            {m.dipToRelease == null
              ? '缺少下蹲、離手或影片倍率，請先核對動作分期。'
              : '這球共 ' + m.dipToRelease.toFixed(3) + ' 秒。'}
            {times.length > 1
              ? '同條件 ' +
                times.length +
                ' 球，最快與最慢相差 ' +
                (Math.max(...times) - Math.min(...times)).toFixed(3) +
                ' 秒。'
              : '需至少兩球有效資料才能比較。'}
          </p>
          <p className="fine">
            取離手時間減去下蹲起點，依影片倍率換算。固定距離回看最快與最慢的兩球，觀察起身停頓。
          </p>
          <button className="outline full" disabled={m.dip == null} onClick={() => go(m.dip)}>
            定位下蹲起點
          </button>
        </>
      ) : kind === 'order' ? (
        <>
          <h3>伸膝與伸肘的速度峰值</h3>
          <p>
            {leg && arm
              ? leg.index === arm.index
                ? '同一格到達峰值。'
                : (leg.index < arm.index ? '伸膝' : '伸肘') +
                  '先達到峰值，相差 ' +
                  Math.abs(leg.relative - arm.relative).toFixed(3) +
                  ' 秒。'
              : '缺少足夠的伸展數據，請先核對分期和速度。'}
          </p>
          <p className="fine">
            從起身至離手，比較兩個關節每秒角度增加最多的影格。速度峰值不代表開始施力的時刻。
          </p>
          <div className="row">
            <button className="outline" disabled={!leg} onClick={() => go(leg?.index ?? null)}>
              伸膝峰值
            </button>
            <button className="outline" disabled={!arm} onClick={() => go(arm?.index ?? null)}>
              伸肘峰值
            </button>
          </div>
        </>
      ) : (
        <p className="fine">已保留文字供回看。這段文字尚無對應的量測規則，可點選上方範例。</p>
      )}
    </section>
  )
}
