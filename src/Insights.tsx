import { useMemo, useEffect, useRef } from 'react'
import { Undo2, Crosshair, MapPin, Trash2 } from 'lucide-react'
import type { Shot } from './analysis'
import { describeMotion, timeScale } from './motion'
import { blank, trajectory, type Flight, type XY } from './flight'
export type Controls = {
  s: Shot
  index: number
  jump: (t: number) => void
  update: (p: Partial<Shot>) => void
}
const fmt = (x?: number | null, n = 1, unit = '') => (x == null ? '—' : x.toFixed(n) + unit)
export function Motion({ s, index, jump, update }: Controls) {
  const analysis = useMemo(() => describeMotion(s), [s])
  const { rates, peaks, phases, dip, dipSource, extension, extensionSource, landing, scale } = analysis
  const go = (i: number) => jump(s.frames[i].t)
  const r = s.release
  const here =
    r == null
      ? '尚未標記出手'
      : index === r
        ? '球離手'
        : index > r
          ? landing != null && index >= landing
            ? '落地'
            : '跟隨動作'
          : extension != null && index >= extension
            ? '向上伸展'
            : dip != null && index >= dip
              ? '開始下蹲'
              : '準備'
  return (
    <div className="insights">
      <div className="row spread">
        <h3>動作分期</h3>
        <b className="tag">{here}</b>
      </div>
      <p className="fine">
        點階段定位，逐格移動後可修正。下蹲為{dipSource}，起身為{extensionSource}。
      </p>
      {phases.map(({ label, from, to, duration }) => (
        <button
          key={label}
          className={'phase ' + (label === here ? 'current' : '')}
          disabled={from == null}
          onClick={() => go(from!)}
        >
          <b>{label}</b>
          <span>{from == null ? '未標記' : fmt(s.frames[from].t, 3, 's')}</span>
          <small>{from === to ? '' : fmt(duration, 3, ' 秒')}</small>
        </button>
      ))}
      {r != null && (
        <div className="row wrap edits">
          <button
            className="outline"
            disabled={index >= (extension ?? r)}
            onClick={() => update({ motion: { ...s.motion, dip: index } })}
          >
            此格開始下蹲
          </button>
          {s.motion?.dip != null && (
            <button className="link" onClick={() => update({ motion: { ...s.motion, dip: undefined } })}>
              恢復下蹲估計
            </button>
          )}
          <button
            className="outline"
            disabled={index >= r || index <= (s.motion?.dip ?? -1)}
            onClick={() => update({ motion: { ...s.motion, extension: index } })}
          >
            此格開始伸展
          </button>
          <button
            className="outline"
            disabled={index <= r}
            onClick={() => update({ motion: { ...s.motion, landing: index } })}
          >
            此格落地
          </button>
          {extension != null && (
            <button className="link" onClick={() => update({ motion: { ...s.motion, extension: null } })}>
              清除伸展
            </button>
          )}
          {s.motion?.extension !== undefined && (
            <button
              className="link"
              onClick={() => update({ motion: { ...s.motion, extension: undefined } })}
            >
              恢復估計
            </button>
          )}
          {landing != null && (
            <button className="link" onClick={() => update({ motion: { ...s.motion, landing: undefined } })}>
              清除落地
            </button>
          )}
        </div>
      )}
      <hr />
      <h3>
        角速度 <small>°/s</small>
      </h3>
      {!scale ? (
        <p className="warning">原片倍率未知，無法換算實際耗時與角速度。</p>
      ) : (
        <>
          <div className="values">
            {['肘', '膝'].map((j, k) => (
              <div key={j}>
                <span>{j}關節</span>
                <strong>{fmt(rates[index][k])}</strong>
              </div>
            ))}
          </div>
          <p className="fine">正值為伸展，負值為屈曲。下方顯示伸展起點至出手間的伸展峰值及相對出手時間。</p>
          {peaks.map((p, j) => (
            <button className="phase" key={j} disabled={!p} onClick={() => go(p!.index)}>
              <b>{j === 0 ? '肘' : '膝'}峰值</b>
              <span>{fmt(p?.rate, 1, ' °/s')}</span>
              <small>{fmt(p?.relative, 3, ' 秒')}</small>
            </button>
          ))}
        </>
      )}
    </div>
  )
}
export const modes = { points: '球心', rim: '籃框中心', origin: '原點', right: '水平向右', up: '垂直向上' }
export type Mode = keyof typeof modes
export function BallOverlay({
  s,
  index,
  mark,
  simple = false,
}: {
  s: Shot
  index: number
  mark?: (p: XY) => void
  simple?: boolean
}) {
  const f = s.flight ?? blank
  const { path } = useMemo(() => trajectory(s), [s])
  const u = Math.max(s.w, s.h) / 640
  return (
    <svg
      className="overlay"
      aria-label="球路標記畫布"
      viewBox={'0 0 ' + s.w + ' ' + s.h}
      style={{ pointerEvents: mark ? 'auto' : 'none' }}
      onClick={(e) => {
        const matrix = e.currentTarget.getScreenCTM()
        if (!matrix || !mark) return
        const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
        if (x >= 0 && x <= s.w && y >= 0 && y <= s.h) mark({ x, y })
      }}
    >
      <polyline
        points={path.map((p) => p.x + ',' + p.y).join(' ')}
        stroke="#ff732e"
        fill="none"
        strokeWidth={(simple ? 1.8 : 2.5) * u}
      />
      {Object.entries(f.points)
        .filter(([id]) => !simple || !path.length || +id === index)
        .map(([id, p]) => (
          <circle
            key={id}
            cx={p.x}
            cy={p.y}
            r={(+id === index ? 6 : 3.6) * u}
            fill={
              +id === index
                ? '#ff6020'
                : +id < (s.release ?? 0) || +id >= (f.contact ?? Infinity)
                  ? '#777'
                  : '#101114'
            }
            stroke="white"
            strokeWidth={1.6 * u}
          />
        ))}
      {f.rim && (
        <g stroke="#4deaff" strokeWidth={2 * u}>
          <circle cx={f.rim.x} cy={f.rim.y} r={9 * u} fill="none" />
          <path d={'M' + (f.rim.x - 16 * u) + ' ' + f.rim.y + 'h' + 32 * u} />
        </g>
      )}
      {!simple &&
        [f.origin, f.right, f.up].map(
          (p, i) =>
            p && (
              <g key={i} fill="#b1ff80">
                {f.origin && (
                  <line
                    x1={f.origin.x}
                    x2={p.x}
                    y1={f.origin.y}
                    y2={p.y}
                    stroke="#b1ff80"
                    strokeWidth={1.5 * u}
                  />
                )}
                <circle cx={p.x} cy={p.y} r={4 * u} />
                <text x={p.x + 6 * u} y={p.y - 6 * u} fontSize={16 * u}>
                  {['O', 'X', 'Y'][i]}
                </text>
              </g>
            ),
        )}
    </svg>
  )
}
type Tools = Controls & {
  mode: Mode
  setMode: (m: Mode) => void
  edit: (f: Flight) => void
  undo: () => void
  canUndo: boolean
  hasVideo: boolean
}
export function BallTools({ s, index, jump, mode, setMode, edit, undo, canUndo, hasVideo }: Tools) {
  const f = s.flight ?? blank,
    ids = Object.keys(f.points).map(Number)
  const dots = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = dots.current
    const active = el?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    if (el && active) el.scrollLeft = active.offsetLeft + (active.offsetWidth - el.clientWidth) / 2
  }, [index, f.points])
  const put = (p: Partial<Flight>) => edit({ ...f, ...p })
  const current = mode === 'points' ? f.points[index] : f[mode]
  return (
    <div className="tools">
      <div className="row wrap">
        <select aria-label="標記工具" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          {Object.entries(modes).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
        <button className="icon" title="復原標記" disabled={!canUndo} onClick={undo}>
          <Undo2 />
        </button>
        <button
          className="icon"
          title="移除目前標記"
          disabled={!current}
          onClick={() => {
            if (mode === 'points') {
              const points = { ...f.points }
              delete points[index]
              put({ points })
            } else put({ [mode]: undefined, ...(mode === 'rim' ? {} : { confirmed: false }) })
          }}
        >
          <Trash2 />
        </button>
        <small className="push">{ids.length} 個球心</small>
      </div>
      <p className="fine">
        {!hasVideo
          ? '請先重新選取原片才能標點。'
          : current
            ? '再點一次影片可修正位置。'
            : '暫停後點選影片中的「' + modes[mode] + '」。'}
      </p>
      {!!ids.length && (
        <div ref={dots} className="dots" style={{ position: 'relative' }}>
          {ids.map((i) => (
            <button key={i} aria-pressed={i === index} onClick={() => jump(s.frames[i].t)}>
              {s.frames[i].t.toFixed(3)}s
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function FlightPanel({ s, index, jump, edit, mode, setMode }: Tools) {
  const f = s.flight ?? blank
  const result = useMemo(() => trajectory(s), [s])
  const put = (values: Partial<Flight>) => edit({ ...f, ...values })
  const { samples, rmsPx, quality, calibrated, metricReady } = result
  return (
    <div className="insights">
      <div className="row spread">
        <h3>自由飛行段</h3>
        <b className="tag">{metricReady ? '平面估計' : '2D 投影'}</b>
      </div>
      <p className="fine">
        從出手當格逐格點球心，至少 5 格，涵蓋最高點及下降過框前後。固定機位下，籃框中心只需標一次。
      </p>
      <div className="row wrap edits">
        <button className="outline" aria-pressed={mode === 'points'} onClick={() => setMode('points')}>
          <Crosshair />
          球心
        </button>
        <button className="outline" aria-pressed={mode === 'rim'} onClick={() => setMode('rim')}>
          <MapPin />
          籃框中心{f.rim ? ' ✓' : ''}
        </button>
      </div>
      <div className="row wrap edits">
        <button
          className="link"
          disabled={s.release == null || index <= s.release}
          onClick={() => put({ contact: index })}
        >
          此格起碰框或碰板
        </button>
        {f.contact != null && (
          <>
            <button className="link" onClick={() => jump(s.frames[f.contact!].t)}>
              {fmt(s.frames[f.contact].t, 3, 's')}
            </button>
            <button className="link" onClick={() => put({ contact: undefined })}>
              清除截點
            </button>
          </>
        )}
      </div>
      <hr />
      <div className="row spread">
        <b>
          {result.source === '手動球心' ? '手動標記' : result.source} · {samples} 格
        </b>
        <small>均方根誤差 {fmt(rmsPx, 2, ' px')}</small>
      </div>
      <p className="fine">{quality}</p>
      {result.from != null && result.to != null && (
        <small>
          取樣區間 {fmt(s.frames[result.from].t, 3)} – {fmt(s.frames[result.to].t, 3, 's')}
        </small>
      )}
      <div className="values">
        <div>
          <span>出手仰角</span>
          <strong>{fmt(result.releaseDeg, 1, '°')}</strong>
        </div>
        <div>
          <span>下降入框角</span>
          <strong>{fmt(result.entryDeg, 1, '°')}</strong>
        </div>
        <div>
          <span>最高點升幅</span>
          <strong>{metricReady ? fmt(result.apexRiseM, 2, ' m') : fmt(result.apexRisePx, 1, ' px')}</strong>
        </div>
        <div>
          <span>至框面耗時</span>
          <strong>{fmt(result.flightSec, 3, ' s')}</strong>
        </div>
      </div>
      {metricReady && (
        <p>
          平面出手速度 <b>{fmt(result.speedMps, 2, ' m/s')}</b>
        </p>
      )}
      <p className="fine">
        「—」表示資料不足。升幅以出手位置為基準。{!timeScale(s.speed) && '原片倍率未知，無法換算時間。'}
      </p>
      <details className="calibration" open={['origin', 'right', 'up'].includes(mode) || undefined}>
        <summary>平面校準 · {calibrated ? '比例已核對' : '未校準'}</summary>
        <p className="fine">
          僅適用固定側面、鏡頭垂直投籃平面的影片。在同一平面標記直角原點、右端和上端，各段至少 30
          px。請使用實際量過的兩段距離。
        </p>
        <div className="row wrap edits">
          {(['origin', 'right', 'up'] as const).map((k) => (
            <button key={k} className="outline" aria-pressed={mode === k} onClick={() => setMode(k)}>
              {modes[k]}
              {f[k] ? ' ✓' : ''}
            </button>
          ))}
        </div>
        <fieldset>
          <label>
            水平長度（m）
            <input
              type="number"
              min="0"
              step="any"
              value={f.width ?? ''}
              onChange={(e) => put({ width: e.target.value, confirmed: false })}
            />
          </label>
          <label>
            垂直長度（m）
            <input
              type="number"
              min="0"
              step="any"
              value={f.height ?? ''}
              onChange={(e) => put({ height: e.target.value, confirmed: false })}
            />
          </label>
          <label className="row span">
            <input
              type="checkbox"
              checked={!!f.confirmed}
              onChange={(e) => put({ confirmed: e.target.checked })}
            />
            已確認同平面、固定側拍及已知長度
          </label>
        </fieldset>
        <p className="fine">
          {s.view !== '側面'
            ? '正面拍攝無法校準。'
            : !calibrated
              ? '請檢查三個端點、直角方向及水平／垂直比例。'
              : !metricReady
                ? '尚未通過時間及重力一致性檢查，維持投影單位。'
                : '僅為平面估計，透視或離開平面會產生偏差。'}
        </p>
      </details>
    </div>
  )
}
