import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ScanLine,
  Play,
  Pause,
  StepBack,
  StepForward,
  Flag,
  Download,
  Save,
  Check,
  Upload,
  RotateCcw,
} from 'lucide-react'
import { colors, joints, deg, quality, indexAt, type Config, type Shot, type Correction } from './analysis'
import { poseViewport, PoseOverlay, PosePanel, PoseTools } from './PosePanel'
import { editJoint, modes, rebuildPose } from './poseReview'
import { Skeleton, Graph } from './Graph'
import { download, downloadJson, persist, saveSession } from './storage'
import { windows } from './session'
import { reviewStart } from './motion'
import { Coach, Steps } from './Coach'
import { GoalInput, GoalPanel } from './GoalPanel'
import { Stability } from './StabilityPanel'
import { HandPanel } from './HandPanel'
import { SessionComparison } from './Comparison'
import { SwipeRow } from './SwipeRow'
import { goalFrame, goalKind } from './technique'
import { timeScale } from './motion'
import { ArcBoard, SessionBar } from './ArcBoard'
import './session.css'
import { BallOverlay, BallTools, Motion, FlightPanel, type Mode } from './Insights'
import { blank, type Flight } from './flight'
import { Review, DetectionLayer } from './Review'

type Props = {
  initial?: Shot
  compareWith?: string
  group?: Shot[]
  original?: File
  config: Config
  leave: () => void
  change: (v: boolean) => void
  refresh: () => Promise<void>
}
const sec = (t: number) => t.toFixed(3) + 's'
export function Editor({ initial, compareWith, group, original, config, leave, change, refresh }: Props) {
  const [file, setFile] = useState(original),
    [url, setUrl] = useState('')
  const [shots, setShots] = useState<Shot[]>(group?.length ? group : initial ? [initial] : []),
    [cfg, setCfg] = useState<Config>(initial ?? config)
  const [current, setCurrent] = useState(() =>
    Math.max(
      0,
      shots.findIndex((s) => s.id === initial?.id),
    ),
  )
  const s = shots[current]
  const [view, setView] = useState(shots.length > 1 ? '綜合分析' : '動作分析')
  const [count, setCount] = useState(String(shots.length || 1))
  const [autoNotice, setAutoNotice] = useState('')
  const [marks, setMarks] = useState<number[]>(() =>
    shots.length > 1 ? shots.flatMap((s) => (s.release == null ? [] : [s.frames[s.release].t])) : [],
  )
  const [lines, setLines] = useState(true)
  const [angles, setAngles] = useState(false)
  const [simple, setSimple] = useState(true)
  const batch = +count > 1
  const composite = view === '綜合分析'
  const [start, setStart] = useState(initial?.start ?? 0),
    [end, setEnd] = useState(initial?.end ?? 0)
  const [duration, setDuration] = useState(initial?.duration ?? 0),
    [t, setT] = useState(() => (initial ? initial.frames[reviewStart(initial)].t : 0))
  const [busy, setBusy] = useState(''),
    [progress, setProgress] = useState(0),
    [error, setError] = useState('')
  const [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(1),
    [skeleton, setSkeleton] = useState(true)
  const [saved, setSaved] = useState(!!initial),
    [saving, setSaving] = useState(false)
  const video = useRef<HTMLVideoElement>(null),
    abort = useRef<AbortController | null>(null),
    select = useRef<HTMLInputElement>(null)
  const index = s ? indexAt(s.frames, t) : 0
  const frame = s?.frames[index]
  const [tab, setTab] = useState(compareWith && shots.length > 1 ? '同片比較' : '關節角度')
  const [picked, setPicked] = useState<number>()
  const [zoom, setZoom] = useState(1)
  const calibrating = tab === '骨架校正'
  const poseTools = {
    s,
    index,
    id: picked ?? (s?.hand === '左手' ? 13 : 14),
    select: setPicked,
    zoom,
    setZoom,
    locked: playing || saving || !file,
    edit: (id: number, point: Correction | undefined) => {
      if (!s || playing || saving || !file) return
      const values = editJoint(s, index, id, point)
      if (values) update(values)
    },
  }
  const comparing = tab === '同片比較' && shots.length > 1
  const chartOnly = !!s && view === '投籃弧線' && tab === '關節角度'
  const [mode, setMode] = useState<Mode>('points')
  const [undoList, setUndo] = useState<Flight[]>([])
  const tools = s
    ? {
        s,
        index,
        jump,
        update,
        mode,
        setMode,
        hasVideo: !!file,
        edit: (flight: Flight) => {
          if (saving) return
          setUndo((old) => [...old.slice(-49), s.flight ?? blank])
          update({ flight })
        },
        canUndo: !!undoList.length && !saving,
        undo: () => {
          update({ flight: undoList.at(-1) })
          setUndo((old) => old.slice(0, -1))
        },
      }
    : null
  const data = s ?? cfg
  useEffect(() => {
    if (!file) return
    const object = URL.createObjectURL(file)
    setUrl(object)
    return () => URL.revokeObjectURL(object)
  }, [file])
  useEffect(() => () => abort.current?.abort(), [])
  function update(values: Partial<Shot>) {
    if (s && !saving) {
      if ('release' in values && values.release !== s.release) {
        if (s.push) values.push = { grams: s.push.grams, preset: s.push.preset }
        if (values.release == null) values.motion = undefined
        else if (s.motion)
          values.motion = {
            dip: s.motion.dip != null && s.motion.dip < values.release ? s.motion.dip : undefined,
            extension:
              s.motion.extension != null && s.motion.extension >= values.release
                ? undefined
                : s.motion.extension,
            landing:
              s.motion.landing != null && s.motion.landing > values.release ? s.motion.landing : undefined,
          }
      }
      setShots(shots.map((shot, i) => (i === current ? { ...shot, ...values } : shot)))
      change(true)
      setSaved(false)
    }
  }
  function jump(value: number) {
    const v = video.current
    v?.pause()
    const time = s ? s.frames[indexAt(s.frames, value)].t : Math.max(0, Math.min(duration, value))
    setT(time)
    if (v) v.currentTime = time
  }
  function step(n: number) {
    if (s) jump(s.frames[Math.max(0, Math.min(s.frames.length - 1, index + n))].t)
  }
  function switchShot(i: number, target?: number) {
    const shot = shots[i]
    if (!shot) return
    if (i === current) {
      if (target != null) jump(shot.frames[target].t)
      return
    }
    video.current?.pause()
    const focus =
      tab === '目標分析' ? goalFrame(shot) : ['多球穩定度', '手部細節'].includes(tab) ? shot.release : null
    const time = shot.frames[target ?? focus ?? reviewStart(shot)].t
    if (video.current) video.current.currentTime = time
    setCurrent(i)
    setUndo([])
    setStart(shot.start)
    setEnd(shot.end)
    setT(time)
    setMode('points')
    if (tab === '自動偵測' && !shot.suggestions) setTab('關節角度')
  }
  useEffect(() => {
    const v = video.current
    if (!v || !playing) return
    let id = 0
    function tick() {
      if (!v || v.paused) return
      if (s && v.currentTime >= end) {
        jump(s.frames.at(-1)!.t)
        return
      }
      setT(v.currentTime)
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [playing, s, end])
  async function run(auto = false) {
    const v = video.current
    if (!v || !file || !duration) return
    v.pause()
    setError('')
    setAutoNotice('')
    if (
      !auto &&
      (!Number.isInteger(+count) || +count < 1 || +count > 100 || (batch && marks.length !== +count))
    ) {
      setError('請輸入 1 至 100 的整數，並標記每一球的出手位置。')
      return
    }
    if (
      !auto &&
      !batch &&
      (!Number.isFinite(start) || start < 0 || end > duration + 0.00001 || end <= start || end - start > 30)
    ) {
      setError('請選擇影片範圍內的片段，起點須早於終點，每次最多分析 30 秒。')
      return
    }
    if (cfg.distance && Number(cfg.distance) <= 0) {
      setError('請輸入大於零的距離，或留空。')
      return
    }
    const controller = new AbortController()
    abort.current = controller
    setBusy('準備分析')
    setProgress(0)
    change(true)
    try {
      const { analyze, scanFile } = await import('./infer')
      controller.signal.throwIfAborted()
      let stamps = marks
      if (auto) {
        setBusy('掃描整段影片，尋找投籃動作')
        stamps = await scanFile(file, v, cfg, controller.signal, (n) => setProgress(n * 0.45))
        controller.signal.throwIfAborted()
        if (!stamps.length) throw Error('沒有辨識到可信的出手。請確認投籃手與全身入鏡，或使用下方手動選段。')
        if (stamps.length > 100) throw Error('候選超過 100 球，請分成較短的影片再分析。')
        setCount(String(stamps.length))
        setMarks(stamps)
      }
      const ranges = auto || batch ? windows(stamps, duration, cfg.speed) : [{ start, end }]
      const results = await analyze(file, v, ranges, cfg, controller.signal, (label, n) => {
        setBusy(label)
        setProgress(auto ? 0.45 + n * 0.55 : n)
      })
      controller.signal.throwIfAborted()
      const sessionId = results.length > 1 ? crypto.randomUUID() : undefined
      const group: Shot[] = results.map(({ mark, detected, ...result }) => {
        let release =
          mark == null
            ? null
            : result.frames.reduce(
                (best, f, i) => (Math.abs(f.t - mark) < Math.abs(result.frames[best].t - mark) ? i : best),
                0,
              )
        const candidate = result.suggestions?.release
        if (
          auto &&
          candidate != null &&
          mark != null &&
          Math.abs(result.frames[candidate].t - mark) * (timeScale(cfg.speed) ?? 1) < 0.35
        )
          release = candidate
        return {
          ...cfg,
          ...result,
          id: crypto.randomUUID(),
          sessionId,
          date: Date.now(),
          name: file.name,
          size: file.size,
          w: v.videoWidth,
          h: v.videoHeight,
          duration,
          release,
          releaseSource: release == null ? undefined : auto ? 'auto' : 'manual',
          note: '',
          outcome: '未知',
          keep: false,
        }
      })
      setShots(group)
      if (auto)
        setAutoNotice(
          '自動找到 ' +
            group.length +
            ' 次可能出手，已擷取前後片段。請核對球數與離手時間，可用「標記出手」更正或「重新選段」增減球數。',
        )
      const shot = group[0]
      setStart(shot.start)
      setEnd(shot.end)
      setSaved(false)
      const first = shot.frames[reviewStart(shot)]
      v.currentTime = first.t
      setT(first.t)
    } catch (e) {
      change(false)
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '分析失敗，請重試。')
    } finally {
      setBusy('')
      abort.current = null
    }
  }
  async function save() {
    if (!s) return
    setSaving(true)
    setError('')
    try {
      if (shots.length > 1) await saveSession(shots)
      else await persist(s, file)
      setSaved(true)
      change(false)
      await refresh()
    } catch {
      setError('儲存失敗。請取消保留原片、釋放裝置空間或匯出 CSV。')
    } finally {
      setSaving(false)
    }
  }
  function next() {
    if (!saved && !confirm('目前的分析尚未儲存，確定要重新選段嗎？')) return
    video.current?.pause()
    setAutoNotice('')
    setMarks(shots.flatMap((p) => (p.release == null ? [] : [p.frames[p.release].t])))
    setCount(String(shots.length))
    setCfg({
      armMode: data.armMode,
      goal: data.goal,
      hand: data.hand,
      model: data.model,
      autoTrack: data.autoTrack,
      type: data.type,
      view: data.view,
      distance: data.distance,
      speed: data.speed,
      mirror: data.mirror,
    })
    setShots([])
    setCurrent(0)
    setUndo([])
    setTab('關節角度')
    setMode('points')
    setSaved(false)
    change(false)
    setError('')
  }
  function option(key: keyof Config, label: string, choices: string[]) {
    return (
      <label>
        {label}
        <select value={String(cfg[key])} onChange={(e) => setCfg({ ...cfg, [key]: e.target.value })}>
          {choices.map((x) => (
            <option value={x} key={x}>
              {x === 'lite' ? 'Lite · 輕量' : x === 'full' ? 'Full · 完整' : x}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const valid = s?.frames.filter((f) => f[s.hand].every((a) => a != null)).length
  return (
    <section className="editor">
      <div className="row title">
        <button className="icon" title="返回" onClick={leave}>
          <ArrowLeft />
        </button>
        <h2>{s ? '分析結果' : '分析設定'}</h2>
        <small>{file?.name ?? s?.name}</small>
        {s && file && (
          <button className="link push" onClick={next} disabled={saving}>
            <RotateCcw />
            重新選段
          </button>
        )}
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="analysisModes" role="group" aria-label="分析模式">
        {['動作分析', '投籃弧線', '綜合分析'].map((name) => (
          <button
            key={name}
            disabled={!!busy}
            aria-pressed={view === name}
            onClick={() => {
              setView(name)
              setTab('關節角度')
              if (name === '綜合分析') {
                setLines(true)
                setSkeleton(true)
              }
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {s && autoNotice && !comparing && <p className="autoNotice">{autoNotice}</p>}
      {s && shots.length > 1 && !comparing && (
        <>
          <SessionBar shots={shots} current={current} pick={switchShot} />
          <div className="reviewRow">
            <button className="outline" disabled={current === 0} onClick={() => switchShot(current - 1)}>
              上一球
            </button>
            <b>第 {current + 1} 球結果</b>
            <div className="segments">
              {['命中', '未中', '未知'].map((x) => (
                <button
                  key={x}
                  disabled={saving}
                  aria-pressed={s.outcome === x}
                  onClick={() => update({ outcome: x, outcomeSource: 'manual' })}
                >
                  {x}
                </button>
              ))}
            </div>
            <button
              className="outline"
              disabled={current === shots.length - 1}
              onClick={() => switchShot(current + 1)}
            >
              下一球
            </button>
          </div>
        </>
      )}
      {s && (
        <SwipeRow className="insightTabs" label="分析工具" active={tab}>
          {[
            '關節角度',
            ...(shots.length > 1 ? ['同片比較'] : []),
            '骨架校正',
            '動作分期',
            '手部細節',
            '發力分析',
            ...(shots.length > 1 ? ['多球穩定度'] : []),
            '技術建議',
            '目標分析',
            ...(s.suggestions ? ['自動偵測'] : []),
            '球路分析',
            '儲存與匯出',
          ].map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => {
                video.current?.pause()
                const focus =
                  name === '目標分析'
                    ? goalFrame(s)
                    : ['多球穩定度', '手部細節'].includes(name)
                      ? s.release
                      : null
                if (focus != null) jump(s.frames[focus].t)
                setTab(name)
              }}
            >
              {name === '關節角度' && view === '投籃弧線' ? '弧線總覽' : name}
            </button>
          ))}
        </SwipeRow>
      )}
      {comparing && (
        <SessionComparison
          shots={shots}
          current={current}
          other={compareWith}
          url={file ? url : ''}
          relink={() => select.current?.click()}
          review={(index) => {
            switchShot(index)
            setTab('關節角度')
          }}
        />
      )}
      <div hidden={comparing} className={'workspace' + (s && composite ? ' joined' : '')}>
        <div className="panel player">
          {s && calibrating && <PoseTools {...poseTools} />}
          {tools && tab === '球路分析' && <BallTools {...tools} />}
          <div className={calibrating ? 'screen poseScreen' : 'screen'} hidden={chartOnly}>
            {file ? (
              <div
                className="media"
                style={
                  s && calibrating ? poseViewport(s, index, poseTools.id, playing ? 1 : zoom) : undefined
                }
              >
                <video
                  ref={video}
                  src={url || undefined}
                  muted
                  playsInline
                  controls={!s && !busy}
                  className={s && s.mirror ? 'mirror' : ''}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget
                    if (!Number.isFinite(v.duration) || !v.videoWidth) {
                      setError('無法讀取片長，請重新匯出為 MP4 再試。')
                      return
                    }
                    if (
                      s &&
                      (v.videoWidth !== s.w ||
                        v.videoHeight !== s.h ||
                        Math.abs(v.duration - s.duration) > 0.02)
                    ) {
                      setFile(undefined)
                      setError('影片尺寸或片長與原始紀錄不符。')
                      return
                    }
                    setDuration(v.duration)
                    if (!s) setEnd(Math.min(30, v.duration))
                    else v.currentTime = t
                  }}
                  onError={() => {
                    setDuration(0)
                    setError('無法播放此格式，請返回並選用相容的 MP4 或 WebM 影片。')
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={(e) => {
                    setPlaying(false)
                    if (!s) setT(e.currentTarget.currentTime)
                  }}
                  onSeeked={(e) => {
                    if (!s && !busy) setT(e.currentTarget.currentTime)
                  }}
                />
                {s && frame && (skeleton || calibrating) && (
                  <Skeleton
                    shot={s}
                    frame={frame}
                    angles={!calibrating && angles}
                    simple={!calibrating && simple}
                    goalLines={tab === '目標分析'}
                    showHand={tab === '手部細節'}
                  />
                )}
                {s && calibrating && <PoseOverlay key={s.id + '-' + index} {...poseTools} />}
                {s &&
                  !calibrating &&
                  tab !== '球路分析' &&
                  tab !== '自動偵測' &&
                  lines &&
                  (s.flight?.rim || Object.keys(s.flight?.points ?? {}).length ? (
                    <BallOverlay s={s} index={index} simple={simple} />
                  ) : (
                    s.suggestions && <DetectionLayer s={s} index={index} simple={simple} />
                  ))}
                {s && tab === '自動偵測' && <DetectionLayer s={s} index={index} />}
                {s && tools && tab === '球路分析' && (
                  <BallOverlay
                    s={s}
                    index={index}
                    mark={
                      playing || saving
                        ? undefined
                        : (p) => {
                            const f = s.flight ?? blank
                            tools.edit(
                              mode === 'points'
                                ? { ...f, points: { ...f.points, [index]: p } }
                                : { ...f, [mode]: p, ...(mode === 'rim' ? {} : { confirmed: false }) },
                            )
                          }
                    }
                  />
                )}
              </div>
            ) : (
              <div className="missing">
                原片未保留，可直接檢視角度和標記。
                <button className="outline" onClick={() => select.current?.click()}>
                  <Upload />
                  重新選取原片
                </button>
                <input
                  ref={select}
                  type="file"
                  hidden
                  accept="video/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (!f || !s) return
                    if (f.size !== s.size || f.name !== s.name) {
                      setError('請選擇同名且檔案大小相符的原影片。')
                      return
                    }
                    setError('')
                    setFile(f)
                  }}
                />
              </div>
            )}
          </div>
          {chartOnly && <ArcBoard shots={shots} current={current} pick={switchShot} index={index} />}
          {s && frame ? (
            <div className="playbar">
              <div className="row spread">
                <b>
                  {sec(frame.t)} <small>／ {sec(end)}</small>
                </b>
                <small>
                  {s.method}　{index + 1} / {s.frames.length}
                </small>
              </div>
              <div className="timeline">
                {s.release != null && (
                  <i style={{ left: (100 * (s.frames[s.release].t - start)) / (end - start) + '%' }} />
                )}
                <input
                  aria-label="影格時間軸"
                  type="range"
                  min={start}
                  max={end}
                  value={frame.t}
                  step="any"
                  onChange={(e) => jump(+e.target.value)}
                />
              </div>
              <div className="row wrap transport">
                <button title="上一格" className="icon" onClick={() => step(-1)}>
                  <StepBack />
                </button>
                <button
                  className="icon black"
                  title={playing ? '暫停' : '播放'}
                  disabled={!file}
                  onClick={() => {
                    const v = video.current!
                    if (playing) v.pause()
                    else {
                      if (index === s.frames.length - 1) v.currentTime = s.frames[reviewStart(s)].t
                      v.playbackRate = rate
                      void v.play().catch(() => setError('無法播放影片，請重新選取原片。'))
                    }
                  }}
                >
                  {playing ? <Pause /> : <Play />}
                </button>
                <button title="下一格" className="icon" onClick={() => step(1)}>
                  <StepForward />
                </button>
                <select
                  aria-label="回放速度"
                  value={rate}
                  onChange={(e) => {
                    setRate(+e.target.value)
                    if (video.current) video.current.playbackRate = +e.target.value
                  }}
                >
                  {[0.25, 0.5, 1, 1.5].map((r) => (
                    <option key={r} value={r}>
                      {r}×
                    </option>
                  ))}
                </select>
                {!chartOnly && !calibrating && (
                  <>
                    <select
                      aria-label="骨架樣式"
                      value={simple ? '精簡' : '完整'}
                      onChange={(e) => setSimple(e.target.value === '精簡')}
                    >
                      <option value="精簡">簡易骨架</option>
                      <option value="完整">詳細骨架</option>
                    </select>
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={skeleton}
                        onChange={(e) => setSkeleton(e.target.checked)}
                      />
                      骨架
                    </label>
                    <label className="row">
                      <input
                        type="checkbox"
                        disabled={!skeleton}
                        checked={angles}
                        onChange={(e) => setAngles(e.target.checked)}
                      />
                      角度
                    </label>
                    {tab !== '自動偵測' && tab !== '球路分析' && (
                      <label className="row">
                        <input type="checkbox" checked={lines} onChange={(e) => setLines(e.target.checked)} />
                        球路
                      </label>
                    )}
                  </>
                )}
                <button
                  className="primary push"
                  disabled={saving}
                  onClick={() => {
                    jump(frame.t)
                    update({ release: index, releaseSource: 'manual' })
                  }}
                >
                  <Flag />
                  標記出手
                </button>
              </div>
              {!chartOnly && (tab === '關節角度' || tab === '動作分期' || tab === '球路分析') && (
                <Steps
                  s={s}
                  index={index}
                  jump={jump}
                  edit={() => {
                    video.current?.pause()
                    setTab('動作分期')
                  }}
                />
              )}
              {!chartOnly && (tab === '動作分期' || tab === '關節角度') && (
                <Graph s={s} index={index} jump={jump} motion={tab === '動作分期'} />
              )}
            </div>
          ) : (
            <div className="playbar">
              <div className="scanBox">
                <b>自動分球 · 測試版</b>
                <p className="fine">
                  不需填球數。先確認投籃手與影片倍率，再掃描整段影片。依抬腕、伸肘與伸膝找出手，分別分析下蹲到出手後的畫面。
                </p>
                <button className="primary full" disabled={!duration || !!busy} onClick={() => run(true)}>
                  <ScanLine />
                  自動數球並分析
                </button>
              </div>
              <div className="row spread batchCount">
                <label>
                  分析球數{' '}
                  <input
                    aria-label="分析球數"
                    type="number"
                    min="1"
                    max="100"
                    value={count}
                    disabled={!!busy}
                    onChange={(e) => setCount(e.target.value)}
                  />
                </label>
                <small>手動選段 · 最多 100 球</small>
              </div>
              {batch ? (
                <div className="batchSetup">
                  <p className="fine">
                    ① 拉到球剛離開手的畫面　② 按「記錄出手位置」　③
                    每球重複一次，再按「開始分析」。每次只需標離手，系統會往前找下蹲。
                  </p>
                  <div className="row spread">
                    <b>
                      {marks.length === +count
                        ? '已標完，可以開始分析'
                        : marks.length > +count
                          ? '請移除多出的 ' + (marks.length - Number(count)) + ' 個標記'
                          : '已標 ' + marks.length + ' 球，還差 ' + (+count - marks.length) + ' 球'}
                    </b>
                    <button
                      className="outline"
                      disabled={!!busy || !duration || marks.length >= +count}
                      onClick={() => {
                        const v = video.current!
                        v.pause()
                        const stamp = v.currentTime
                        if (stamp >= duration || marks.some((m) => Math.abs(m - stamp) < 0.1)) {
                          setError('請移到另一球的離手位置，避開影片末端。')
                          return
                        }
                        setError('')
                        setMarks([...marks, stamp].sort((a, b) => a - b))
                      }}
                    >
                      記錄出手位置
                    </button>
                  </div>
                  <div className="stamps">
                    {marks.map((m, i) => (
                      <span key={m}>
                        <button disabled={!!busy} onClick={() => jump(m)}>
                          {i + 1} · {sec(m)}
                        </button>
                        <button
                          disabled={!!busy}
                          aria-label={'移除第 ' + (i + 1) + ' 球'}
                          onClick={() => setMarks(marks.filter((x) => x !== m))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="row spread">
                    <b>選取投籃片段</b>
                    <small>每次最長 30 秒</small>
                  </div>
                  <fieldset disabled={!!busy || !duration}>
                    <label>
                      開始時間（秒）
                      <input
                        type="number"
                        step=".001"
                        min={0}
                        max={duration}
                        value={start}
                        onChange={(e) => setStart(+e.target.value)}
                      />
                      <button className="link" onClick={() => setStart(t)}>
                        設為目前位置
                      </button>
                    </label>
                    <label>
                      結束時間（秒）
                      <input
                        type="number"
                        step=".001"
                        min={0}
                        max={duration}
                        value={end}
                        onChange={(e) => setEnd(+e.target.value)}
                      />
                      <button className="link" onClick={() => setEnd(t)}>
                        設為目前位置
                      </button>
                    </label>
                  </fieldset>
                </>
              )}
            </div>
          )}
        </div>
        <aside className="panel">
          {s && frame ? (
            <>
              {composite && tab === '關節角度' && (
                <ArcBoard shots={shots} current={current} pick={switchShot} index={index} />
              )}
              {chartOnly ? (
                <>
                  <h3>球路覆核</h3>
                  <p className="fine">
                    先到「自動偵測」檢查候選，或到「球路分析」在原片逐格標記。點選弧線可切換投籃。
                  </p>
                  <button className="outline full" onClick={() => setTab('球路分析')}>
                    在原片標記球心
                  </button>
                </>
              ) : calibrating ? (
                <PosePanel
                  {...poseTools}
                  locked={saving || playing}
                  jump={jump}
                  changeMode={(mode) => update(rebuildPose(s, mode))}
                  reset={() => update(rebuildPose(s, s.armMode ?? '原版', index, {}))}
                />
              ) : tab === '手部細節' ? (
                <HandPanel s={s} shots={shots} index={index} jump={jump} />
              ) : tab === '多球穩定度' ? (
                <Stability shots={shots} current={current} locate={switchShot} />
              ) : tab === '目標分析' ? (
                <GoalPanel
                  s={s}
                  index={index}
                  locate={switchShot}
                  reveal={() => {
                    setSkeleton(true)
                    video.current?.scrollIntoView({ block: 'center', inline: 'nearest' })
                  }}
                  group={shots}
                  jump={jump}
                  setGoal={(goal) => {
                    if (saving) return
                    const kind = goalKind(goal.note)
                    if (
                      (kind === 'crouchParallel' || kind === 'parallel') &&
                      kind !== goalKind(s.goal?.note ?? '')
                    ) {
                      const focus = goalFrame(s, goal.note)
                      if (focus != null) jump(s.frames[focus].t)
                    }
                    setShots(shots.map((p) => ({ ...p, goal })))
                    change(true)
                    setSaved(false)
                  }}
                />
              ) : tab === '儲存與匯出' ? (
                <h3>儲存與匯出</h3>
              ) : (tab === '發力分析' || tab === '技術建議') && tools ? (
                <Coach
                  {...tools}
                  group={shots}
                  forcePage={tab === '發力分析'}
                  edit={() => setTab('動作分期')}
                />
              ) : tab === '自動偵測' && tools && s.suggestions ? (
                <Review {...tools} openFlight={() => setTab('球路分析')} />
              ) : tab === '動作分期' && tools ? (
                <Motion {...tools} />
              ) : tab === '球路分析' && tools ? (
                <FlightPanel {...tools} />
              ) : (
                <>
                  <div className="row spread">
                    <h3>{s.hand === '右手' ? '右' : '左'}側關節角度</h3>
                    <small>2D 投影 · {s.model.toUpperCase()}</small>
                  </div>
                  <div className="values">
                    {joints.map((name, i) => (
                      <div key={name}>
                        <span>
                          <i style={{ background: colors[i] }} />
                          {name}關節
                        </span>
                        <strong>{deg(frame[s.hand][i])}</strong>
                      </div>
                    ))}
                  </div>
                  <p className="fine">
                    {quality(frame, s.hand)} · 可用 {valid}/{s.frames.length} 格 · 分析 {s.elapsed.toFixed(1)}{' '}
                    秒
                  </p>
                  {Object.keys(frame.alerts ?? {}).some(
                    (n) => +n % 2 === (s.hand === '右手' ? 0 : 1) && frame.edits?.[+n] === undefined,
                  ) && (
                    <button
                      className="link"
                      onClick={() => {
                        video.current?.pause()
                        setTab('骨架校正')
                      }}
                    >
                      這格手臂可能有偏移，查看骨架校正
                    </button>
                  )}
                  {(valid ?? 0) < s.frames.length * 0.5 && (
                    <p className="warning">
                      完整偵測不足一半，請核對骨架位置。建議改用全身清晰入鏡的側面影片。
                    </p>
                  )}
                  <p className="fine">
                    {s.type} · {s.view} · {s.speed} · {s.distance ? s.distance + ' m' : '距離未填'}
                    {s.mirror ? ' · 已還原鏡像' : ''}
                  </p>
                </>
              )}
              {['關節角度', '動作分期', '自動偵測', '球路分析', '儲存與匯出'].includes(tab) && (
                <>
                  <hr />
                  <fieldset className="stack" disabled={saving}>
                    <div className="row">
                      <b>出手</b>
                      {s.release == null ? (
                        <small>尚未標記</small>
                      ) : (
                        <>
                          <button className="link orange" onClick={() => jump(s.frames[s.release!].t)}>
                            {s.releaseSource === 'auto'
                              ? '自動估計'
                              : s.releaseSource === 'reviewed'
                                ? '已覆核'
                                : '手動'}{' '}
                            · {sec(s.frames[s.release].t)}
                          </button>
                          <button
                            className="link push"
                            onClick={() => update({ release: null, releaseSource: undefined })}
                          >
                            清除
                          </button>
                        </>
                      )}
                    </div>
                    {s.release != null && (
                      <small>
                        出手時　
                        {joints.map((j, i) => j + ' ' + deg(s.frames[s.release!][s.hand][i])).join('　')}
                      </small>
                    )}
                    {shots.length === 1 && (
                      <div className="segments">
                        {['命中', '未中', '未知'].map((x) => (
                          <button
                            key={x}
                            aria-pressed={s.outcome === x}
                            onClick={() => update({ outcome: x, outcomeSource: 'manual' })}
                          >
                            {x}
                          </button>
                        ))}
                      </div>
                    )}
                    {tab === '儲存與匯出' && (
                      <>
                        <label>
                          備註
                          <input
                            value={s.note}
                            maxLength={500}
                            placeholder="記下這次出手的感受"
                            onChange={(e) => update({ note: e.target.value })}
                          />
                        </label>
                        {shots.length > 1 ? (
                          <small>整組儲存分析與標記，不含原片。請保留原檔供日後重新連結。</small>
                        ) : (
                          file && (
                            <label className="row">
                              <input
                                type="checkbox"
                                checked={s.keep}
                                onChange={(e) => update({ keep: e.target.checked })}
                              />
                              在本機保留原片
                            </label>
                          )
                        )}
                        <button className="primary full" disabled={saved} onClick={save}>
                          {saved ? (
                            <>
                              <Check />
                              已儲存
                            </>
                          ) : (
                            <>
                              <Save />
                              {saving ? '儲存中' : shots.length > 1 ? '儲存整組紀錄' : '儲存紀錄'}
                            </>
                          )}
                        </button>
                        <div className="row spread wrap">
                          <button className="link" onClick={() => download(shots)}>
                            <Download />
                            摘要 CSV
                          </button>
                          <button className="link" onClick={() => download(shots, true)}>
                            <Download />
                            逐格 CSV
                          </button>
                          <button className="link" onClick={() => downloadJson(shots)}>
                            <Download />
                            JSON
                          </button>
                        </div>
                      </>
                    )}
                  </fieldset>
                </>
              )}
            </>
          ) : (
            <>
              <h3>投籃資訊</h3>
              <fieldset disabled={!!busy}>
                {option('hand', '投籃手', ['右手', '左手'])}
                {option('type', '投籃類型', ['罰球', '定點中距離', '三分'])}
                {option('view', '拍攝視角', ['側面', '正面', '斜側面 45°', '背面'])}
                <label>
                  距離（公尺）
                  <input
                    type="number"
                    step=".1"
                    min=".1"
                    placeholder="選填"
                    value={cfg.distance}
                    onChange={(e) => setCfg({ ...cfg, distance: e.target.value })}
                  />
                </label>
                {option('speed', '原片播放速度', [
                  '正常速度',
                  '慢動作 1/2',
                  '慢動作 1/4',
                  '慢動作 1/8',
                  '倍率未知',
                ])}
                {option('model', '姿勢模型', ['lite', 'full'])}
                <label>
                  手臂追蹤
                  <select
                    value={cfg.armMode ?? '動態'}
                    onChange={(e) => setCfg({ ...cfg, armMode: e.target.value as Config['armMode'] })}
                  >
                    {Object.keys(modes).map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label className="row span">
                  <input
                    type="checkbox"
                    checked={cfg.autoTrack !== false}
                    onChange={(e) => setCfg({ ...cfg, autoTrack: e.target.checked })}
                  />
                  自動偵測籃球與籃框（測試版）
                </label>
                <label className="row span">
                  <input
                    type="checkbox"
                    checked={cfg.mirror}
                    onChange={(e) => setCfg({ ...cfg, mirror: e.target.checked })}
                  />
                  原片為鏡像，分析時水平翻轉
                </label>
              </fieldset>
              <hr />
              <p className="fine">
                請確認已取得拍攝與分析同意。影片只在這台裝置處理，建議先選單人全身側面罰球片段。時間軸使用原片播放秒數。
              </p>
              {busy ? (
                <div role="status">
                  <p>
                    {busy} · {Math.floor(progress * 100)}%
                  </p>
                  <progress value={progress} max={1} />
                  <button
                    className="outline full"
                    onClick={() => {
                      abort.current?.abort()
                      setBusy('正在取消')
                    }}
                  >
                    取消分析
                  </button>
                </div>
              ) : (
                <button className="primary full" disabled={!duration} onClick={() => run()}>
                  <ScanLine />
                  開始分析
                </button>
              )}
              {!busy && <GoalInput goal={cfg.goal} setGoal={(goal) => setCfg({ ...cfg, goal })} />}
            </>
          )}
        </aside>
      </div>
    </section>
  )
}
