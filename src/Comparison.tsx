import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Play, Pause, Flag, Upload, StepBack, StepForward } from 'lucide-react'
import { type Shot, joints, deg } from './analysis'
import { summarize, atOffset, sharedWindow, timeScale } from './motion'
import { videoFile } from './storage'
import { Skeleton } from './Graph'
import { Stability } from './StabilityPanel'
import { timingCheck, twoViews } from './multiview'

type SharedView = { url: string; numbers: number[] }
function View({
  shot: s,
  offset,
  label,
  shared,
}: {
  shot: Shot
  offset: number
  label: string
  shared?: SharedView
}) {
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const index = atOffset(s, offset),
    frame = s.frames[index]
  const sameVideo = !!shared
  useEffect(() => {
    let live = true
    if (!sameVideo && s.keep)
      videoFile(s.id)
        .then((f) => {
          if (live) setFile(f)
        })
        .catch(() => {
          if (live) setError('無法讀取原片')
        })
    return () => {
      live = false
    }
  }, [s, sameVideo])
  useEffect(() => {
    if (shared?.url) setError('')
  }, [shared?.url])
  useEffect(() => {
    if (!file || !video.current) return
    const src = URL.createObjectURL(file)
    video.current.src = src
    return () => URL.revokeObjectURL(src)
  }, [file])
  useEffect(() => {
    const v = video.current
    if (v && v.readyState >= 1) v.currentTime = frame.t
  }, [file, frame, shared?.url])
  return (
    <div className="panel side">
      <div className="row spread">
        <h3>
          {label} · {s.outcome}
        </h3>
        <small>
          {s.model.toUpperCase()}　{frame.t.toFixed(3)}s
        </small>
      </div>
      <div className="preview" style={shared ? { aspectRatio: s.w + ' / ' + s.h } : undefined}>
        {(file || shared?.url) && (
          <video
            src={shared?.url}
            muted
            playsInline
            ref={video}
            className={s.mirror ? 'mirror' : ''}
            onError={() => {
              setFile(undefined)
              setError('無法播放原片')
            }}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth !== s.w || v.videoHeight !== s.h || Math.abs(v.duration - s.duration) > 0.02) {
                setError('尺寸或片長不相符')
                setFile(undefined)
                return
              }
              v.currentTime = frame.t
            }}
          />
        )}
        <Skeleton shot={s} frame={frame} />
      </div>
      {!file && !shared && (
        <label className="outline row relink">
          <Upload size={16} />
          補選原片
          <input
            type="file"
            hidden
            accept="video/*"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              if (f.name !== s.name || f.size !== s.size) {
                setError('檔名或大小不相符')
                return
              }
              setFile(f)
              setError('')
            }}
          />
        </label>
      )}
      {error && <p className="warning">{error}</p>}
      {!shared && (
        <small className="fileName">
          {file ? '' : '僅骨架 · '}
          {s.name}
        </small>
      )}
      <div className="readout">
        {joints.map((name, i) => (
          <span key={i}>
            {name} <b>{deg(frame[s.hand][i])}</b>
          </span>
        ))}
      </div>
    </div>
  )
}
function Sync({
  pair,
  range,
  shared,
  multi = false,
}: {
  pair: Shot[]
  range: { min: number; max: number }
  shared?: SharedView
  multi?: boolean
}) {
  const [offset, setOffset] = useState(0),
    [play, setPlay] = useState(false),
    [rate, setRate] = useState(0.25)
  const { min, max } = range
  useEffect(() => {
    setPlay(false)
    setOffset(0)
  }, [pair[1].release])
  function seek(t: number) {
    setPlay(false)
    setOffset(Math.max(min, Math.min(max, t)))
  }
  useEffect(() => {
    if (!play) return
    const start = performance.now(),
      base = offset >= max ? min : offset
    let id = 0
    function tick(now: number) {
      const t = base + (rate * (now - start)) / 1000
      setOffset(Math.min(t, max))
      if (t >= max) setPlay(false)
      else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [play, rate, max, min])
  function step(dir: number) {
    const a = pair[0],
      idx = atOffset(a, offset)
    const next = a.frames[Math.max(0, Math.min(a.frames.length - 1, idx + dir))]
    seek((next.t - a.frames[a.release!].t) * timeScale(a.speed)!)
  }
  return (
    <>
      <div className="pair">
        {pair.map((s, i) => (
          <View
            key={s.id}
            shot={s}
            offset={offset}
            shared={shared}
            label={
              (i ? 'B' : 'A') + (shared ? ' · 第 ' + shared.numbers[i] + ' 球' : multi ? ' · ' + s.view : '')
            }
          />
        ))}
      </div>
      <div className="panel sync">
        <div className="row spread">
          <b>{multi ? '雙視角同步' : '出手對齊'}</b>
          <strong>
            {offset > 0 ? '+' : ''}
            {offset.toFixed(3)} 秒
          </strong>
        </div>
        <div className="timeline">
          <i style={{ left: (-min / (max - min)) * 100 + '%' }} />
          <input
            aria-label="同步時間軸"
            type="range"
            min={min}
            max={max}
            step="any"
            value={offset}
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div className="row wrap transport">
          <button className="icon" title="A 上一格" onClick={() => step(-1)}>
            <StepBack />
          </button>
          <button
            className="icon black"
            title={play ? '同步暫停' : '同步播放'}
            onClick={() => setPlay(!play)}
          >
            {play ? <Pause /> : <Play />}
          </button>
          <button className="icon" title="A 下一格" onClick={() => step(1)}>
            <StepForward />
          </button>
          <select aria-label="同步速度" value={rate} onChange={(e) => setRate(+e.target.value)}>
            {[0.25, 0.5, 1].map((x) => (
              <option key={x} value={x}>
                {x}×
              </option>
            ))}
          </select>
          <button className="primary push" onClick={() => seek(0)}>
            <Flag />
            回到出手
          </button>
        </div>
        <p className="fine">
          {multi ? '0 秒對齊 A 的出手與 B 的同步點。' : '以場上實際時間對齊，0 秒為兩次出手標記。'}
          只播放重疊區間，逐格以 A 為準。
          {shared ? '請確認兩球的離手標記、投籃者和機位一致。' : '補選的原片僅用於本次比較。'}
        </p>
      </div>
    </>
  )
}
export function SessionComparison({
  shots,
  current,
  other,
  url,
  relink,
  review,
}: {
  shots: Shot[]
  current: number
  other?: string
  url: string
  relink: () => void
  review: (index: number) => void
}) {
  const [indices, setIndices] = useState(() => {
    const selected = shots.findIndex((s) => s.id === other)
    const second = selected >= 0 && selected !== current ? selected : (current + 1) % shots.length
    return [current, second]
  })
  const pair = useMemo(() => indices.map((i) => shots[i]), [indices, shots])
  const numbers = indices.map((i) => i + 1)
  const range = sharedWindow(pair)
  const missing = indices.find((i) => shots[i].release == null)
  function choose(side: number, index: number) {
    const next = [...indices]
    if (index === next[1 - side]) next[1 - side] = next[side]
    next[side] = index
    setIndices(next)
  }
  return (
    <section className="comparison sameVideo" aria-label="同片比較">
      <div className="pair pickPair">
        {indices.map((index, side) => (
          <label key={side}>
            {side ? 'B' : 'A'}
            <select
              aria-label={side ? '選擇 B 球' : '選擇 A 球'}
              value={index}
              onChange={(e) => choose(side, Number(e.target.value))}
            >
              {shots.map((s, i) => (
                <option key={s.id} value={i}>
                  第 {i + 1} 球 · {s.release == null ? '未標記' : s.frames[s.release].t.toFixed(2) + 's'}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {!url && (
        <div className="row wrap relinkPair">
          <button className="outline" onClick={relink}>
            <Upload />
            補選原片
          </button>
          <small>目前僅顯示骨架，選一次原片即可同時回看兩球。</small>
        </div>
      )}
      {missing != null ? (
        <button className="link" onClick={() => review(missing)}>
          請先標記第 {missing + 1} 球的出手時間
        </button>
      ) : range && range.min < range.max ? (
        <Sync key={indices.join('-')} pair={pair} range={range} shared={{ url, numbers }} />
      ) : (
        <p className="warning">
          {range ? '兩球沒有重疊的回放時間，請核對出手位置。' : '影片倍率未知，無法同步回放。'}
        </p>
      )}
      <ComparisonStats group={pair} numbers={numbers} />
    </section>
  )
}
function MultiView({ pair }: { pair: Shot[] }) {
  const [a, b] = pair
  const [shift, setShift] = useState(0)
  if (a.release == null || b.release == null || !timeScale(a.speed) || !timeScale(b.speed))
    return <p className="warning">請先為兩個視角標記離手時間，並確認原片倍率。</p>
  const anchor = b.release + shift
  const synced = [a, { ...b, release: anchor }]
  const range = sharedWindow(synced)
  const residual = timingCheck(a, b, anchor)
  return (
    <>
      <div className="panel sync multiView">
        <div className="row wrap">
          <b>
            B 同步點 · {shift > 0 ? '+' : ''}
            {shift} 格
          </b>
          <button className="outline" disabled={anchor === 0} onClick={() => setShift(shift - 1)}>
            提前一格
          </button>
          <button
            className="outline"
            disabled={anchor === b.frames.length - 1}
            onClick={() => setShift(shift + 1)}
          >
            延後一格
          </button>
          <button className="link" disabled={!shift} onClick={() => setShift(0)}>
            還原
          </button>
        </div>
        <p className="fine">以 A 的離手為準，將 B 調到同一瞬間。微調只用於這次回看，保留原標記。</p>
        <p className="fine">
          {residual == null
            ? '缺少可比的起身時間，無法交叉檢查。'
            : '兩機位從起身到同步點的時間相差 ' +
              residual.toFixed(0) +
              ' ms。差異也可能來自動作分期，請核對起身影格。'}
          兩側各顯示原視角投影，未做相機標定，不合併角度或重建 3D。
        </p>
      </div>
      {range && range.min < range.max ? (
        <Sync pair={synced} range={range} multi />
      ) : (
        <p className="warning">兩段沒有重疊時間，請調整同步點。</p>
      )}
    </>
  )
}

export function Comparison({ group, back }: { group: Shot[]; back: () => void }) {
  const [confirmed, setConfirmed] = useState(false)
  const multi = twoViews(group)
  const first = group[0],
    same = group.every(
      (s) =>
        s.type === first.type &&
        s.view === first.view &&
        s.hand === first.hand &&
        Number(s.distance) === Number(first.distance),
    )
  const range = group.length === 2 ? sharedWindow(group) : null
  return (
    <div className="comparison">
      <div className="row title">
        <button className="icon" onClick={back} title="返回紀錄">
          <ArrowLeft />
        </button>
        <h2>{multi ? '雙視角回看' : '投籃比較'}</h2>
        <small>{group.length} 筆紀錄</small>
      </div>
      <div className="panel sync">
        {group.map((s, i) => (
          <p key={s.id} className="fine">
            {group.length === 2 ? (i ? 'B' : 'A') : i + 1}　{s.type} · {s.hand} · {s.view} ·{' '}
            {s.distance ? s.distance + ' m' : '距離未填'} · {s.outcome}　
            {new Date(s.date).toLocaleString('zh-TW')}
          </p>
        ))}
        {!same && !multi ? (
          <p className="warning">類型、投籃手、距離或視角不同。請返回選擇相同設定的紀錄。</p>
        ) : (
          <label className="row consent">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            {multi ? '確認兩支影片是不同機位同時拍攝的同一球' : '確認為同一人、相同距離及機位，可進行比較'}
          </label>
        )}
        {group.some((s) => s.model !== first.model) && <small>模型版本不同，角度差異可能來自模型。</small>}
      </div>
      {confirmed && multi && <MultiView pair={group} />}
      {confirmed && same && (
        <>
          {group.length === 2 &&
            (range && range.min < range.max ? (
              <Sync pair={group} range={range} />
            ) : (
              <p className="warning">雙片同步需要兩筆出手標記、已知倍率及重疊時間。仍可查看統計。</p>
            ))}
          <ComparisonStats group={group} />
        </>
      )}
    </div>
  )
}

function ComparisonStats({ group, numbers }: { group: Shot[]; numbers?: number[] }) {
  const summary = summarize(group)
  return (
    <>
      <div className="panel sync">
        <Stability shots={group} numbers={numbers} />
      </div>
      <div className="panel sync">
        <h3>出手角度統計 · 2D 投影</h3>
        <p>
          命中率 <b>{summary.rate == null ? '資料不足' : (summary.rate * 100).toFixed(1) + '%'}</b>　命中{' '}
          {summary.made} ／已知 {summary.known}　未知 {summary.unknown}
        </p>
        <p className="fine">
          顯示平均值 ± 樣本標準差與有效筆數。只有一筆時不計標準差，未知結果只計入整體角度。
        </p>
        <div className="stats">
          {['關節', '全部', '命中', '未中'].map((h) => (
            <b key={h}>{h}</b>
          ))}
          {summary.rows.flatMap((row, j) => [
            <b key={'j' + j}>{joints[j]}</b>,
            ...row.map(({ mean, n, sd }, i) => (
              <span key={j + '-' + i}>
                {deg(mean)}
                {sd != null && ' ± ' + deg(sd)}
                <small>n = {n}</small>
              </span>
            )),
          ])}
        </div>
      </div>
    </>
  )
}
