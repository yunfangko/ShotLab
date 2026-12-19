import { useMemo } from 'react'
import { ScanLine, StepForward, StepBack } from 'lucide-react'
import { type Controls } from './Insights'
import { blank, type Flight } from './flight'
import { crossing, mergeTrack } from './tracking'
import type { Shot } from './analysis'
export function DetectionLayer({ s, index, simple = false }: { s: Shot; index: number; simple?: boolean }) {
  const data = s.suggestions
  if (!data) return null
  const { track, rim } = data
  const u = Math.max(s.w, s.h) / 640
  const current = track.find((p) => p.index === index)
  return (
    <svg
      className="overlay"
      aria-label="自動偵測候選"
      style={{ pointerEvents: 'none' }}
      viewBox={'0 0 ' + s.w + ' ' + s.h}
      fill="none"
    >
      {rim && (
        <ellipse
          cx={rim.x}
          cy={rim.y}
          rx={rim.width * 0.5}
          ry={Math.max(4 * u, rim.width * 0.11)}
          stroke="#68edff"
          strokeWidth={2 * u}
          strokeDasharray={4 * u}
        />
      )}
      {!simple &&
        track
          .filter((p) => p.index <= index && s.frames[index].t - s.frames[p.index].t < 0.65)
          .map((p) => <circle key={p.index} cx={p.x} cy={p.y} r={2.5 * u} fill="#ffcb47" />)}
      {current && (
        <circle
          cx={current.x}
          cy={current.y}
          r={current.width * 0.55 + 3 * u}
          stroke="#ffcb47"
          strokeWidth={2.5 * u}
        />
      )}
    </svg>
  )
}
export function Review({
  s,
  index,
  jump,
  update,
  edit,
  openFlight,
}: { edit: (f: Flight) => void; openFlight: () => void } & Controls) {
  const data = s.suggestions!
  const { track, rim, release } = data
  const f = s.flight ?? blank
  const proposed = s.release ?? release
  const match = useMemo(() => crossing(track, rim, proposed, s.frames), [track, rim, proposed, s.frames])
  const find = (n: number) => jump(s.frames[n].t)
  const sample = track.find((p) => p.index === index)
  const prev = track.filter((p) => p.index < index).at(-1),
    next = track.find((p) => p.index > index)
  const add = mergeTrack(f, track, proposed)
  const count = Object.keys(add.points).length - Object.keys(f.points).length
  const accepted = Object.values(f.points).filter((p) => p.source).length
  return (
    <div className="review">
      <div className="row spread">
        <h3>偵測候選</h3>
        <b className="tag">需人工覆核</b>
      </div>
      <p className="fine">先播放或逐格核對。黃圈為球，藍圈為固定籃框。只有採用的標記才參與分析。</p>
      {!data.model && <p className="warning">球體模型未載入，目前僅使用顏色與形狀。</p>}
      <div className="values">
        <div>
          <span>追蹤影格</span>
          <strong>
            {track.length} / {s.frames.length}
          </strong>
        </div>
        <div>
          <span>籃框位置</span>
          <strong>{rim ? '待核對' : '未識別'}</strong>
        </div>
      </div>
      <div className="row spread">
        <button className="icon" title="上一個球心" disabled={!prev} onClick={() => prev && find(prev.index)}>
          <StepBack />
        </button>
        <small>
          {sample
            ? (sample.source === 'model' ? '模型分數 ' : '輪廓分數 ') + sample.score.toFixed(2)
            : '這格沒有球心'}
        </small>
        <button className="icon" title="下一個球心" disabled={!next} onClick={() => next && find(next.index)}>
          <StepForward />
        </button>
      </div>
      {data.model && (
        <p className="fine">
          {data.model} · {data.modelPasses} 次推論，{data.modelHits} 次有球體候選。分數不代表準確率。
        </p>
      )}
      <hr />
      <div className="row spread">
        <b>出手候選</b>
        {release == null ? (
          <small>無法判定</small>
        ) : (
          <button className="link" onClick={() => find(release)}>
            定位 {s.frames[release].t.toFixed(3)}s
          </button>
        )}
      </div>
      {release != null && s.release == null && (
        <button
          className="outline full"
          onClick={() => {
            find(release)
            update({ release, releaseSource: 'reviewed' })
          }}
        >
          採用出手候選
        </button>
      )}
      <p className="fine">
        {s.release != null
          ? '已標記出手。可在播放控制列手動改選。'
          : '也可逐格找到球離手的瞬間，按「標記出手」。'}
      </p>
      <div className="row wrap edits">
        <button className="outline" disabled={!count || s.release == null} onClick={() => edit(add)}>
          採用 {count} 個球心
        </button>
        <button className="outline" disabled={!rim || !!f.rim} onClick={() => rim && edit({ ...f, rim })}>
          {f.rim ? '已有籃框' : '採用籃框'}
        </button>
      </div>
      <p className="fine">只補出手後空白位置，保留手動標記。已採用 {accepted} 個球心。</p>
      <button className="link" onClick={openFlight}>
        <ScanLine />
        前往球路分析修正或復原
      </button>
      <hr />
      <div className="row spread">
        <b>結果候選 · {match.outcome}</b>
        {match.crossing != null && (
          <button className="link" onClick={() => find(match.crossing!)}>
            查看過框
          </button>
        )}
      </div>
      <p className="fine">依自動球心與框面位置估計。單一視角可能看不出前後偏差，請以影片確認。</p>
      {match.outcome !== '未知' && s.outcome === '未知' && (
        <button
          className="outline full"
          onClick={() => update({ outcome: match.outcome, outcomeSource: 'reviewed' })}
        >
          確認為{match.outcome}
        </button>
      )}
    </div>
  )
}
