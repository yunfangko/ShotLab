import {
  Upload,
  ArrowUpRight,
  ArrowRight,
  History,
  Film,
  ChevronRight,
  Download,
  Trash2,
  VideoOff,
  Plus,
  BookOpen,
  Video,
} from 'lucide-react'
import { Camera } from './Camera'
import { useState } from 'react'
import { download, downloadJson } from './storage'
import { Comparison } from './Comparison'
import { twoViews } from './multiview'
import type { Shot } from './analysis'

export const tips = [
  [
    '固定側面拍攝',
    '將手機固定在投籃手一側，讓鏡頭與投籃方向垂直。',
    '建議使用腳架，鏡頭保持水平。首輪練習以側面罰球最容易觀察。',
  ],
  [
    '全身完整入鏡',
    '從腳底到出手後的指尖都要入鏡，上方留出空間。',
    '讓畫面中只有一位球員，避免關節被其他人或物品遮住。',
  ],
  [
    '光線明亮均勻',
    '選擇光線充足的場地，避免逆光與動作模糊。',
    '服裝與背景保持對比，片段包含準備、出手與跟隨動作。',
  ],
]
export function Illustration({ i }: { i: number }) {
  return (
    <svg
      className="illustration"
      viewBox="0 0 98 84"
      aria-hidden="true"
      fill="none"
      stroke="#1e2025"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {i === 0 ? (
        <g>
          <path d="M9 73h80" stroke="#dbdce0" strokeWidth="1.6" />
          <rect x="21" y="10" width="56" height="32" rx="6" fill="white" />
          <path d="M27 22v8M35 42v4h28v-4M49 47v24M44 47 28 73M54 47l16 26" />
          <circle cx="49" cy="26" r="9" fill="#ff692a" stroke="none" />
          <circle cx="49" cy="26" r="4" stroke="white" strokeWidth="1.8" />
          <path d="M65 17h5v5M38 35h-5v-5" strokeWidth="1.5" />
        </g>
      ) : i === 1 ? (
        <g>
          <path d="M24 11H11v13M74 11h13v13M11 60v13h13M74 73h13V60" stroke="#ff6325" strokeWidth="3" />
          <circle cx="45" cy="23" r="5" fill="#222" />
          <path d="m44 33-3 15-7 11-4 9m11-20 10 8 1 12M44 34l12-3 3-11m-15 14-10 7 5 10" strokeWidth="5.4" />
          <circle cx="61" cy="13" r="7.8" fill="#ff692a" stroke="none" />
          <path d="M54 10l14 6m-4-10q-7 5-6 14" strokeWidth="1.1" />
        </g>
      ) : (
        <g>
          <circle cx="43" cy="37" r="17" fill="#ff692a" stroke="none" />
          {Array.from({ length: 8 }, (_, k) => (
            <path key={k} transform={'rotate(' + k * 45 + ' 43 37)'} d="M43 7v6" />
          ))}
          <path d="M72 42l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="white" strokeWidth="2.2" />
          <path d="M26 74h36M11 74h6M72 74h10" stroke="#dbdce0" strokeWidth="1.6" />
        </g>
      )}
    </svg>
  )
}
function Artwork() {
  return (
    <div className="art" aria-hidden="true">
      <img src={import.meta.env.BASE_URL + 'shot.png'} alt="" />
      <svg viewBox="0 0 1774 887" fill="none">
        <g stroke="white" strokeWidth="3.5">
          <path d="M1070 859L1128 501L1441 514L1343 251" stroke="#ff702e" strokeWidth="5" />
          <path d="M1344 510A97 97 0 0 1 1407 423" strokeDasharray="9 7" />
          {[
            [1128, 501],
            [1441, 514],
            [1343, 251],
          ].map(([x, y]) => (
            <g key={x}>
              <circle cx={x} cy={y} r="25" opacity=".42" strokeWidth="2" />
              <circle cx={x} cy={y} r="12" fill="#ff6220" strokeWidth="5" />
            </g>
          ))}
          <path
            d="M1531 425v48m-24-24h48M876 170h30m-15-15v30M1622 640h30m-15-15v30"
            opacity=".6"
            strokeWidth="2"
          />
        </g>
      </svg>
    </div>
  )
}
export function Hero({
  pick,
  load,
  guide,
}: {
  pick: () => void
  load: (file: File) => void
  guide: () => void
}) {
  const [drag, setDrag] = useState(false)
  const [camera, setCamera] = useState(false)
  return (
    <>
      <section
        className={'hero' + (drag ? ' drag' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          const f = e.dataTransfer.files[0]
          if (f) load(f)
        }}
      >
        <Artwork />
        <div className="heroCopy">
          <div className="eyebrow">
            <span />
            AI SHOT ANALYSIS
          </div>
          <h1>投籃動作分析</h1>
          <p>
            匯入影片，逐格查看骨架、關節角度與球路。
            <br className="wide" />
            設定投籃球數，疊加比較每一次出手。
          </p>
          <div className="row upload">
            <button className="primary" onClick={pick}>
              <Upload size={21} />
              匯入影片
            </button>
            <button className="capture" onClick={() => setCamera(true)}>
              <Video />
              拍攝影片
            </button>
          </div>
          <small>支援 MP4、WebM 等格式，也可拖放影片至此</small>
        </div>
      </section>
      {camera && <Camera load={load} close={() => setCamera(false)} />}
      <div className="sectionHead">
        <h2>
          <BookOpen />
          拍攝建議
        </h2>
        <button className="link" onClick={guide}>
          完整指南 <ArrowUpRight />
        </button>
      </div>
      <div className="tips">
        {tips.map(([title, desc], i) => (
          <div key={title} className="tip">
            <Illustration i={i} />
            <div>
              <h3>{title}</h3>
              <p>{desc}</p>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
type Properties = {
  all: boolean
  records: Shot[]
  history: () => void
  pick: () => void
  open: (s: Shot, compareWith?: string) => void
  remove: (s: Shot, onlyVideo: boolean) => void
}
export function Records({ all, records, history, pick, open, remove }: Properties) {
  const [filter, setFilter] = useState('全部')
  const [selected, setSelected] = useState<string[]>([])
  const [compare, setCompare] = useState(false)
  const rows = all ? records.filter((s) => filter === '全部' || s.type === filter) : records.slice(0, 3)
  const rowById = new Map(rows.map((s) => [s.id, s]))
  const group = selected.flatMap((id) => rowById.get(id) ?? [])
  const sessions = new Map<string, Shot[]>()
  const shotNumber = new Map<string, number>()
  for (const s of records) {
    if (!s.sessionId) continue
    if (!sessions.has(s.sessionId)) sessions.set(s.sessionId, [])
    sessions.get(s.sessionId)!.push(s)
  }
  for (const shots of sessions.values()) {
    shots.sort((a, b) => a.start - b.start)
    shots.forEach((s, index) => shotNumber.set(s.id, index + 1))
  }
  const first = group[0]
  const sameSession = first?.sessionId ? sessions.get(first.sessionId) : undefined
  const partner =
    group.length === 1
      ? sameSession?.find((s) => s.id !== first.id)
      : group.length === 2 && sameSession?.includes(group[1])
        ? group[1]
        : undefined
  if (all && compare && group.length >= 2) return <Comparison group={group} back={() => setCompare(false)} />
  return (
    <section className={all ? 'library' : ''}>
      <div className="sectionHead">
        <h2>
          <History />
          {all ? '投籃紀錄' : '最近紀錄'}
        </h2>
        {all ? (
          <button className="primary" onClick={pick}>
            <Plus />
            新增分析
          </button>
        ) : (
          <button className="link" onClick={history}>
            查看全部 <ArrowRight />
          </button>
        )}
      </div>
      {all && (
        <div className="row wrap controls">
          <select
            aria-label="投籃類型篩選"
            value={filter}
            onChange={(e) => {
              setSelected([])
              setFilter(e.target.value)
            }}
          >
            {['全部', '罰球', '定點中距離', '三分'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <small>共 {rows.length} 筆</small>
          <button
            className="outline"
            disabled={!partner && group.length < 2}
            onClick={() => (partner ? open(first, partner.id) : setCompare(true))}
          >
            {partner
              ? '同片比較'
              : group.length > 2
                ? '統計比較'
                : group.length === 2
                  ? twoViews(group)
                    ? '雙視角回看'
                    : '雙片比較'
                  : '選球比較'}
            （{group.length}）
          </button>
          <button className="outline push" disabled={!rows.length} onClick={() => download(rows)}>
            <Download />
            摘要 CSV
          </button>
          <button className="outline" disabled={!rows.length} onClick={() => downloadJson(rows)}>
            <Download />
            JSON
          </button>
        </div>
      )}
      {all && rows.some((s) => s.sessionId && sessions.get(s.sessionId)!.length > 1) && (
        <p className="compareHint">勾選同一組的兩球即可同步比較。只勾一球也能進入「同片比較」再選另一球。</p>
      )}
      <div className="panel">
        {!rows.length ? (
          <div className="empty">
            <Film />
            {records.length ? '沒有符合條件的紀錄' : '尚無投籃紀錄，完成分析並儲存後會顯示在這裡。'}
          </div>
        ) : (
          rows.map((s) => (
            <div className="record row" key={s.id}>
              {all && (
                <input
                  aria-label={
                    '選取比較 ' + s.name + (s.sessionId ? ' 第 ' + shotNumber.get(s.id) + ' 球' : '')
                  }
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  onChange={(e) =>
                    setSelected(e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id))
                  }
                />
              )}
              <button className="summary" onClick={() => open(s)}>
                <Film />
                <div>
                  <b>
                    {s.type} · {s.hand} · {s.view}
                    {s.sessionId ? ' · 第 ' + shotNumber.get(s.id) + ' 球 · ' + s.start.toFixed(2) + 's' : ''}
                  </b>
                  <small>
                    {new Date(s.date).toLocaleString('zh-TW')}　{s.name}
                  </small>
                </div>
                <span className="push">{s.outcome}</span>
                <ChevronRight />
              </button>
              {all && (
                <div className="row">
                  <button className="icon" title="匯出逐格 CSV" onClick={() => download([s], true)}>
                    <Download />
                  </button>
                  {s.keep && (
                    <button className="icon" title="只刪除原片" onClick={() => remove(s, true)}>
                      <VideoOff />
                    </button>
                  )}
                  <button className="icon" title="刪除紀錄" onClick={() => remove(s, false)}>
                    <Trash2 />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  )
}
