import { useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { SwipeRow } from './SwipeRow'
import { deg, joints, type Shot } from './analysis'
import { summarize } from './motion'
import { arc, sameView, summary } from './session'
import { saveFile } from './storage'
import type { XY } from './flight'

type Props = { shots: Shot[]; current: number; pick: (i: number) => void }
const colors: Record<string, string> = { 命中: '#41dfbc', 未中: '#ff864a', 未知: '#bcc9d9' }
const outcomes = ['全部', '命中', '未中', '未知']
function limits(charts: ReturnType<typeof arc>[], shot: Shot) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  function add(p: XY) {
    left = Math.min(left, p.x)
    right = Math.max(right, p.x)
    top = Math.min(top, p.y)
    bottom = Math.max(bottom, p.y)
  }
  for (const chart of charts) {
    for (const [, p] of chart.points) add(p)
    for (const p of chart.fit.path) add(p)
    if (chart.rim) add(chart.rim)
  }
  const scale = Math.min(
    760 / (right - left || 1),
    320 / (bottom - top || 1),
    2400 / Math.max(shot.w, shot.h),
  )
  return { scale, cx: (left + right) / 2, cy: (top + bottom) / 2 }
}
function GroupResults({ shots, charts }: { shots: Shot[]; charts: ReturnType<typeof arc>[] }) {
  const { rows } = summarize(shots)
  const avg = (outcome: string, key: 'releaseDeg' | 'entryDeg') => {
    const values = charts.flatMap((c, i) =>
      shots[i].outcome === outcome && c.fit[key] != null ? [c.fit[key]] : [],
    )
    return values.length
      ? deg(values.reduce((a, b) => a + b, 0) / values.length) + ' (' + values.length + ')'
      : '—'
  }
  return (
    <details className="groupResults">
      <summary>命中與未中比較</summary>
      <table>
        <thead>
          <tr>
            <th>平均角度</th>
            <th>命中</th>
            <th>未中</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>出手時{joints[i]}角</td>
              {r.slice(1).map((v, j) => (
                <td key={j}>{v.n ? deg(v.mean) + ' (' + v.n + ')' : '—'}</td>
              ))}
            </tr>
          ))}
          <tr>
            <td>出手仰角</td>
            <td>{avg('命中', 'releaseDeg')}</td>
            <td>{avg('未中', 'releaseDeg')}</td>
          </tr>
          <tr>
            <td>下降入框角</td>
            <td>{avg('命中', 'entryDeg')}</td>
            <td>{avg('未中', 'entryDeg')}</td>
          </tr>
        </tbody>
      </table>
      <small>括號內為有效球數。僅描述本組差異。</small>
    </details>
  )
}
export function SessionBar({ shots, current, pick }: Props) {
  const { made, missed, unknown, rate } = summary(shots)
  return (
    <div className="sessionBar panel">
      <div className="row spread wrap">
        <b>
          逐球回看　·　第 {current + 1} / {shots.length} 球
        </b>
        <small>
          命中 {made}　未中 {missed}　未知 {unknown}　已確認命中率{' '}
          {rate == null ? '—' : rate.toFixed(1) + '%'}
        </small>
      </div>
      <SwipeRow className="shotNumbers" active={current} label="逐球回看">
        {shots.map((s, i) => (
          <button
            key={s.id}
            aria-pressed={current === i}
            onClick={() => pick(i)}
            aria-label={'第 ' + (i + 1) + ' 球，' + s.outcome}
          >
            <i style={{ background: colors[s.outcome] }} />第 {i + 1} 球　
            {s.outcome === '未知' ? '待確認' : s.outcome}
          </button>
        ))}
      </SwipeRow>
      <p className="fine">
        點球號換球，從下蹲開始回看。若未辨識下蹲，會從該段片頭開始。命中率只計入已確認的球。
      </p>
    </div>
  )
}

async function exportChart(svg: SVGSVGElement, png: boolean) {
  const source = new Blob([new XMLSerializer().serializeToString(svg)], {
    type: 'image/svg+xml;charset=utf-8',
  })
  if (!png) return saveFile(source, 'ShotLab-arcs.svg')
  const img = new Image()
  const url = URL.createObjectURL(source)
  try {
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 1800
    canvas.height = 1120
    canvas.getContext('2d')!.drawImage(img, 0, 0, 1800, 1120)
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok))
    if (!blob) throw Error()
    saveFile(blob, 'ShotLab-arcs.png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function ArcBoard({ shots, current, pick, index }: Props & { index: number }) {
  const svg = useRef<SVGSVGElement>(null)
  const [filter, setFilter] = useState('全部')
  const [error, setError] = useState(false)
  const charts = useMemo(() => shots.map(arc), [shots])
  const shot = shots[current],
    active = charts[current],
    fit = active.fit
  const { scale, cx, cy } = useMemo(
    () =>
      limits(
        charts.filter((c, i) => !c.preview && c.fit.path.length && sameView(shots[i], shot)),
        shot,
      ),
    [charts, shot],
  )
  const x = (p: XY) => 450 + (p.x - cx) * scale
  const y = (p: XY) => 270 + (p.y - cy) * scale
  const visible = charts
    .map((_, i) => i)
    .filter(
      (i) =>
        sameView(shots[i], shot) &&
        (filter === '全部' || shots[i].outcome === filter) &&
        !charts[i].preview &&
        charts[i].fit.path.length,
    )
  const shown = visible.includes(current)
  const pos = shown ? active.byFrame.get(index) : null
  const rim = shown ? active.rim : null
  const incomplete = shots.filter((s, i) => !charts[i].fit.path.length || !sameView(s, shot)).length
  const save = (png: boolean) => {
    setError(false)
    if (svg.current) void exportChart(svg.current, png).catch(() => setError(true))
  }
  const paths = useMemo(
    () =>
      visible
        .filter((i) => i !== current)
        .concat(shown ? [current] : [])
        .map((i) => {
          const c = charts[i],
            selected = i === current
          const color = colors[shots[i].outcome]
          const path = c.fit.path
          return (
            <g
              key={shots[i].id}
              opacity={selected ? 1 : 0.68}
              onClick={() => pick(i)}
              style={{ cursor: 'pointer' }}
            >
              <title>
                第 {i + 1} 球 · {shots[i].outcome} · {c.preview ? '候選' : '已標記'}
              </title>
              {path.length > 0 && (
                <polyline
                  points={path.map((p) => x(p) + ',' + y(p)).join(' ')}
                  fill="none"
                  stroke={color}
                  strokeWidth={selected ? 5 : 3}
                  strokeLinejoin="round"
                />
              )}
              {selected && (
                <circle cx={x(path[0])} cy={y(path[0])} r="7" stroke="white" fill={color} strokeWidth="2" />
              )}
            </g>
          )
        }),
    [charts, current, filter],
  )
  return (
    <section className="arcBoard">
      <div className="row spread wrap arcTop">
        <h3>投籃弧線</h3>
        <select aria-label="弧線篩選" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {outcomes.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <small>已擬合 {shots.length - incomplete} 球</small>
      </div>
      <svg
        className="arcDrawing"
        ref={svg}
        aria-label="球路同步圖"
        xmlns="http://www.w3.org/2000/svg"
        width="900"
        height="560"
        viewBox="0 0 900 560"
        fontFamily="Segoe UI, Microsoft JhengHei, sans-serif"
      >
        <rect width="900" height="560" fill="#111c29" />
        <rect x="30" y="64" width="840" height="412" rx="10" fill="#19293a" />
        <g stroke="#324457" fill="none">
          {Array.from({ length: 11 }, (_, i) => (
            <path d={'M' + (100 + 70 * i) + ' 64V476'} key={i} />
          ))}
          {Array.from({ length: 5 }, (_, i) => (
            <path d={'M30 ' + (126 + 72 * i) + 'H870'} key={i} />
          ))}
        </g>
        <g fontSize="23" fill="#cfdeed">
          <text x="30" y="41" fontWeight="bold">
            ShotLab　/　{shot.view} · 2D 投影
          </text>
          <text x="870" y="41" textAnchor="end">
            {visible.length} / {shots.length} 球{'　'}
            {shown ? '第 ' + (current + 1) + ' 球 · ' + shot.outcome : '篩選結果'}
          </text>
        </g>
        {paths}
        {rim && (
          <g
            transform={'translate(' + x(rim) + ' ' + y(rim) + ')'}
            fill="none"
            stroke="#9deaff"
            strokeWidth="3"
          >
            <path d="M-21 0H21M-17 1L-10 26H10L17 1M-9 1L7 26M9 1L-7 26" />
            <circle r="5" fill="#9deaff" />
          </g>
        )}
        {pos && (
          <g transform={'translate(' + x(pos) + ' ' + y(pos) + ')'} data-testid="current-ball">
            <circle r="14" fill="#ff7935" stroke="#fff" strokeWidth="3" />
            <path
              d="M-13 0H13M0 -13V13M-9 -9Q0 0 -9 9M9 -9Q0 0 9 9"
              fill="none"
              stroke="#552c1b"
              strokeWidth="2"
            />
          </g>
        )}
        {!visible.length && (
          <g textAnchor="middle">
            <text x="450" y="249" fill="white" fontSize="31" fontWeight="bold">
              {incomplete === shots.length ? '還沒有足夠的球路資料' : '沒有符合篩選條件的球路'}
            </text>
            <text x="450" y="303" fill="#b9cadc" fontSize="23">
              {incomplete === shots.length
                ? '先確認離手，再採用或標記至少 5 格球心'
                : '切回「全部」查看已完成的球路'}
            </text>
          </g>
        )}
        {outcomes.slice(1).map((label, i) => (
          <g key={label} fill={colors[label]}>
            <circle cx={50 + i * 135} cy="521" r="8" />
            <text x={70 + i * 135} y="529" fontSize="24">
              {label}
            </text>
          </g>
        ))}
        <text x="864" y="529" textAnchor="end" fontSize="22" fill="#c6d5e3">
          圓點為軌跡起點　球形為當前位置
        </text>
      </svg>
      <div className="row wrap arcActions">
        <small>
          {shown ? (active.preview ? '候選待覆核' : pos ? '同步球心' : '此格無標記') : '本球未顯示'} ·{' '}
          {shot.frames[index].t.toFixed(3)} s
        </small>
        <button disabled={!visible.length} className="link push" onClick={() => save(false)}>
          <Download /> SVG
        </button>
        <button disabled={!visible.length} className="link" onClick={() => save(true)}>
          PNG
        </button>
      </div>
      {error && <p role="alert">匯出失敗，請改用 SVG。</p>}
      <div className="arcValues">
        <span>
          出手仰角<b>{deg(fit.releaseDeg)}</b>
        </span>
        <span>
          下降入框角<b>{deg(fit.entryDeg)}</b>
        </span>
        <span>
          球心標記<b>{fit.samples} 格</b>
        </span>
      </div>
      <p className="fine">
        第 {current + 1} 球 · {fit.quality}。
        {active.preview && active.points.length ? '自動找到的點還沒覆核，請到「自動偵測」確認。' : ''}
        曲線是同機位的二維球路估計，顏色依你確認的結果區分，灰色表示結果未知。
      </p>
      {shots.length > 1 && <GroupResults shots={shots} charts={charts} />}
    </section>
  )
}
