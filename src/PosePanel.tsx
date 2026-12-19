import { useMemo, useState, type CSSProperties, type PointerEvent } from 'react'
import { deg, visible, type Shot, type Correction, type ArmMode } from './analysis'
import { jointName, jointsToEdit, modes } from './poseReview'
import './pose.css'

type Props = {
  s: Shot
  index: number
  id: number
  select: (id: number) => void
  edit: (id: number, point: Correction | undefined) => void
  locked: boolean
  zoom: number
  setZoom: (zoom: number) => void
}

// Transform the image, skeleton and pointer surface together. Keep the selected
// point near the center without revealing empty space beyond the original frame.
export function poseViewport(s: Shot, index: number, id: number, zoom: number): CSSProperties {
  const f = s.frames[index]
  const p = f.points[id] ?? f.raw[id]
  const origin = (v: number) =>
    zoom === 1 || !Number.isFinite(v) ? 50 : 100 * Math.min(1, Math.max(0, (v * zoom - 0.5) / (zoom - 1)))
  return {
    width: 'min(100%, ' + (80 * s.w) / s.h + 'svh)',
    aspectRatio: s.w + ' / ' + s.h,
    transformOrigin: origin(p?.x) + '% ' + origin(p?.y) + '%',
    transform: 'scale(' + zoom + ')',
  }
}

export function PoseTools({ s, index, id, select, edit, locked, zoom, setZoom }: Props) {
  const f = s.frames[index]
  return (
    <div className="poseTools">
      <select aria-label="校正關節" value={id} onChange={(e) => select(Number(e.target.value))}>
        {[s.hand === '右手' ? 1 : 0, s.hand === '右手' ? 0 : 1].map((side) => (
          <optgroup key={side} label={side ? '右側' : '左側'}>
            {jointsToEdit.map(([base]) => (
              <option key={base} value={base + side}>
                {jointName(base + side)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <select
        aria-label="校正放大倍率"
        value={zoom}
        disabled={locked}
        onChange={(e) => setZoom(+e.target.value)}
      >
        {[1, 2, 3].map((n) => (
          <option value={n} key={n}>
            {n}×
          </option>
        ))}
      </select>
      <button
        className="outline"
        disabled={locked || !f.points[id] || f.edits?.[id] === null}
        onClick={() => edit(id, null)}
      >
        標為遮擋
      </button>
      <button
        className="link"
        disabled={locked || f.edits?.[id] === undefined}
        onClick={() => edit(id, undefined)}
      >
        還原此點
      </button>
      <small>
        {locked
          ? '暫停回放並選取原片後，即可在畫面校正。'
          : !f.points.length
            ? '這格缺少有效骨架，請切換影格。'
            : '拖曳關節，或選好關節後點選正確位置。只修改當格。'}
      </small>
    </div>
  )
}

export function PoseOverlay({ s, index, id, select, edit, locked }: Props) {
  const f = s.frames[index]
  const [drag, setDrag] = useState<{
    id: number
    x: number
    y: number
    pointer: number
    startX: number
    startY: number
    onPoint: boolean
  }>()
  function position(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const clamp = (x: number) => Math.max(0, Math.min(1, x))
    return { x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height) }
  }
  const ids = jointsToEdit.flatMap(([n]) => [n, n + 1])
  const unit = Math.max(s.w, s.h) / 640
  if (locked || !f.points.length) return null
  return (
    <svg
      className="overlay poseOverlay"
      preserveAspectRatio="none"
      aria-label="骨架校正畫布"
      viewBox={'0 0 ' + s.w + ' ' + s.h}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        const target = (e.target as Element).getAttribute('data-joint')
        const chosen = target === null ? id : Number(target)
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag({
          ...position(e),
          id: chosen,
          pointer: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          onPoint: target !== null,
        })
      }}
      onPointerMove={(e) => {
        if (drag?.pointer === e.pointerId) setDrag({ ...drag, ...position(e) })
      }}
      onPointerCancel={() => setDrag(undefined)}
      onPointerUp={(e) => {
        if (!drag || drag.pointer !== e.pointerId) return
        select(drag.id)
        if (!drag.onPoint || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 2)
          edit(drag.id, position(e))
        setDrag(undefined)
      }}
    >
      {ids
        .filter((n) => n !== id)
        .concat(id)
        .map((n) => {
          const p = drag?.id === n ? drag : f.points[n]
          if (!p || (p !== drag && !visible(f.points[n]))) return null
          const selected = n === id
          const color = selected ? '#ffcf47' : f.edits?.[n] ? '#51efca' : f.alerts?.[n] ? '#ff8173' : 'white'
          return (
            <g key={n} transform={'translate(' + p.x * s.w + ' ' + p.y * s.h + ')'}>
              <circle r={(selected ? 10 : 5) * unit} stroke={color} strokeWidth={2 * unit} fill="#11253999" />
              <circle r={2 * unit} fill={color} />
              <circle data-joint={n} r={13 * unit} fill="transparent" />
            </g>
          )
        })}
    </svg>
  )
}

type PanelProps = {
  s: Shot
  index: number
  id: number
  select: (id: number) => void
  jump: (t: number) => void
  changeMode: (mode: ArmMode) => void
  reset: () => void
  locked: boolean
}
export function PosePanel({ s, index, id, select, jump, changeMode, reset, locked }: PanelProps) {
  const f = s.frames[index]
  const mode = s.armMode ?? '原版'
  const [shootingOnly, setShootingOnly] = useState(true)
  const warnings = useMemo(
    () =>
      s.frames.flatMap((f, i) => {
        const ids = Object.keys(f.alerts ?? {})
          .map(Number)
          .filter((n) => !shootingOnly || n % 2 === (s.hand === '右手' ? 0 : 1))
          .filter((n) => f.edits?.[n] === undefined)
        return ids.length ? [{ i, ids }] : []
      }),
    [s.frames, s.hand, shootingOnly],
  )
  const current = warnings.find((p) => p.i === index)
  const manual = Object.keys(f.edits ?? {}).map(Number)
  function go(dir: number) {
    const targets = dir === 1 ? warnings : [...warnings].reverse()
    const next = targets.find((p) => (p.i - index) * dir > 0) ?? targets[0]
    if (next) {
      select(next.ids[0])
      jump(s.frames[next.i].t)
    }
  }
  return (
    <section className="posePanel">
      <div className="row spread">
        <h3>骨架校正</h3>
        <small>
          第 {index + 1} 格 · {f.t.toFixed(3)} s
        </small>
      </div>
      <div className="poseModes" role="group" aria-label="手臂追蹤模式">
        {(Object.keys(modes) as ArmMode[]).map((m) => (
          <button
            key={m}
            disabled={locked}
            aria-pressed={mode === m}
            onClick={() => mode !== m && changeMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <p className="fine">{modes[mode]} 切換只套用本球，保留手動修正。</p>
      <div className="poseCheck">
        <label className="poseScope">
          <input type="checkbox" checked={shootingOnly} onChange={(e) => setShootingOnly(e.target.checked)} />
          只提示投籃側（{s.hand}）
        </label>
        <b>
          建議覆核 · {warnings.length} / {s.frames.length} 格
        </b>
        <div className="row">
          <button className="link" disabled={!warnings.length} onClick={() => go(-1)}>
            上一個疑點
          </button>
          <button className="link push" disabled={!warnings.length} onClick={() => go(1)}>
            下一個疑點
          </button>
        </div>
        {current ? (
          current.ids.map((n) => (
            <button key={n} onClick={() => select(n)} aria-pressed={id === n} className="poseAlert">
              {jointName(n)} · {f.alerts![n]}
              {f.blocked?.includes(n) ? '（已排除）' : ''}
            </button>
          ))
        ) : (
          <p className="fine">
            {!s.armMode && !f.alerts
              ? '舊紀錄尚未檢查，切換到「動態」即可檢查這一球。'
              : '這格沒有待覆核提示，仍可自行修正。'}
          </p>
        )}
      </div>
      <div className="poseAngles">
        {['左手', '右手'].map((side) => (
          <div key={side}>
            {side}肘角<b>{deg(f[side as Shot['hand']][0])}</b>
          </div>
        ))}
      </div>
      <div className="row spread wrap">
        <b>{jointName(id)}</b>
        <span>
          {f.edits?.[id] === null
            ? '手動遮擋'
            : f.edits?.[id]
              ? '手動修正'
              : visible(f.points[id])
                ? '模型估計'
                : '無有效點'}
        </span>
      </div>
      {manual.length > 0 && <p>已修改 {manual.map(jointName).join('、')}</p>}
      <button className="outline full" disabled={locked || !manual.length} onClick={reset}>
        還原這格全部關節
      </button>
      <p className="fine">
        只在清楚看見關節時移動。遮住時選「標為遮擋」。手動點會更新 2D 角度，涉及該點的 3D
        估計會留白。切換模式後請核對離手時間。
      </p>
    </section>
  )
}
