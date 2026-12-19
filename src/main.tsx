import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Settings2, History, BookOpen, ScanLine, X, ShieldCheck, Settings, TriangleAlert } from 'lucide-react'
import { defaults, type Config, type Shot } from './analysis'
import { list, persist, videoFile } from './storage'
import { Hero, Records, Illustration, tips } from './Home'
import { Editor } from './Editor'
import './style.css'
import './insights.css'
import { Offline } from './Offline'

function readConfig(): Config {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('shotlab:defaults') || '{}') }
  } catch {
    return defaults
  }
}
function App() {
  const [history, setHistory] = useState(false),
    [modal, setModal] = useState(''),
    [error, setError] = useState('')
  const [editor, setEditor] = useState<{ file?: File; shot?: Shot; compareWith?: string }>()
  const [config, setConfig] = useState(readConfig)
  const [records, setRecords] = useState<Shot[]>([])
  const dialog = useRef<HTMLDialogElement>(null),
    file = useRef<HTMLInputElement>(null)
  const dirty = useRef(false)
  async function refresh() {
    try {
      setRecords(await list())
    } catch {
      setError('無法讀取本機資料庫，請允許網站儲存資料。')
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  function navigate(records: boolean) {
    if (dirty.current && !confirm('分析或標記尚未儲存，確定離開？')) return
    dirty.current = false
    setError('')
    setHistory(records)
    setEditor(undefined)
    window.scrollTo(0, 0)
  }
  function load(f: File) {
    if (!f.size || (!f.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v)$/i.test(f.name))) {
      setError('請選擇可播放的投籃影片，例如 MP4 或 WebM。')
      return
    }
    setError('')
    setEditor({ file: f })
    window.scrollTo(0, 0)
  }
  async function open(s: Shot, compareWith?: string) {
    try {
      const file = s.keep ? await videoFile(s.id) : undefined
      setEditor({ file, shot: s, compareWith })
      window.scrollTo(0, 0)
    } catch {
      setError('無法開啟本機影片，請確認網站儲存權限。')
    }
  }
  async function remove(s: Shot, onlyVideo: boolean) {
    if (!confirm(onlyVideo ? '刪除此筆紀錄的原片？角度和標記仍會保留。' : '永久刪除此筆投籃紀錄及所附原片？'))
      return
    try {
      await persist({ ...s, keep: false }, undefined, !onlyVideo)
      await refresh()
    } catch {
      setError('刪除失敗，請重新整理後重試。')
    }
  }
  const guide = () => setModal('拍攝指南')
  const pick = () => file.current?.click()
  return (
    <>
      <header>
        <div className="container bar">
          <button className="brand" aria-label="ShotLab 首頁" onClick={() => navigate(false)}>
            <img src={import.meta.env.BASE_URL + 'shotlab.svg'} alt="" />
            ShotLab
          </button>
          <nav>
            <button className={!history || editor ? 'active' : ''} onClick={() => navigate(false)}>
              <ScanLine />
              動作分析
            </button>
            <button className={history && !editor ? 'active' : ''} onClick={() => navigate(true)}>
              <History />
              投籃紀錄
            </button>
            <button onClick={guide}>
              <BookOpen />
              拍攝指南
            </button>
          </nav>
          <div className="row right">
            <span title="影片只在這台裝置上處理">
              <ShieldCheck />
              本機處理
            </span>
            <button
              className="icon"
              aria-label="設定"
              onClick={() => {
                setConfig(readConfig())
                setModal('設定')
              }}
            >
              <Settings size={21} />
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        <input
          ref={file}
          type="file"
          accept="video/*,.mp4,.webm,.mov"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) load(f)
            e.target.value = ''
          }}
        />
        {error && (
          <div className="error" role="alert">
            <TriangleAlert />
            {error}
            <button className="icon push" onClick={() => setError('')}>
              <X />
            </button>
          </div>
        )}
        {editor ? (
          <Editor
            initial={editor.shot}
            compareWith={editor.compareWith}
            group={
              editor.shot?.sessionId
                ? records
                    .filter((r) => r.sessionId === editor.shot!.sessionId)
                    .sort((a, b) => a.start - b.start)
                : undefined
            }
            original={editor.file}
            config={config}
            leave={() => navigate(history)}
            change={(value) => (dirty.current = value)}
            refresh={refresh}
          />
        ) : (
          <>
            {!history && <Hero pick={pick} load={load} guide={guide} />}
            <Records
              key={String(history)}
              all={history}
              records={records}
              pick={pick}
              history={() => navigate(true)}
              open={open}
              remove={remove}
            />
          </>
        )}
      </main>
      <dialog
        ref={dialog}
        onCancel={() => setModal('')}
        onClick={(e) => {
          if (e.target === dialog.current) setModal('')
        }}
      >
        <div className="modal">
          <div className="row spread">
            <h2>
              {modal === '設定' ? <Settings2 /> : <BookOpen />}
              {modal}
            </h2>
            <button aria-label="關閉" className="icon" onClick={() => setModal('')}>
              <X />
            </button>
          </div>
          {modal === '拍攝指南' ? (
            <>
              {tips.map(([title, desc, extra], i) => (
                <div className="tip" key={title}>
                  <Illustration i={i} />
                  <div>
                    <h3>{title}</h3>
                    <p>
                      {desc}
                      {extra}
                    </p>
                  </div>
                </div>
              ))}
              <p>
                請僅使用有權使用且已取得拍攝同意的影片。慢動作影片請記下播放倍率。建議先選一個完整的投籃動作。
              </p>
            </>
          ) : (
            <>
              <h3>新分析的預設值</h3>
              <fieldset disabled={false}>
                <label>
                  投籃手
                  <select
                    value={config.hand}
                    onChange={(e) => setConfig({ ...config, hand: e.target.value as Config['hand'] })}
                  >
                    <option>右手</option>
                    <option>左手</option>
                  </select>
                </label>
                <label>
                  姿勢模型
                  <select
                    value={config.model}
                    onChange={(e) => setConfig({ ...config, model: e.target.value as Config['model'] })}
                  >
                    <option value="lite">Lite · 輕量</option>
                    <option value="full">Full · 完整</option>
                  </select>
                </label>
              </fieldset>
              <Offline />
              <h3>隱私與資料</h3>
              <p>
                影片與骨架只在本機處理。儲存時預設不保留原片。可在投籃紀錄刪除單筆資料或原片。清除瀏覽器網站資料也會移除紀錄，請先匯出
                CSV。
              </p>
              <h3>指標限制</h3>
              <p>
                顯示單機位 2D 投影角度，視角與遮擋可能影響結果。讀值來自平滑後的 MediaPipe 關鍵點，可見度低於
                0.55 時不顯示。球路使用手動或已覆核的球心。自動偵測使用 EfficientDet-Lite0
                和顏色輪廓，適合固定機位與橘紅籃框。平面校準後的速度仍受透視與時間基準影響。
              </p>
              <button
                className="primary full"
                onClick={() => {
                  try {
                    localStorage.setItem('shotlab:defaults', JSON.stringify(config))
                    setModal('')
                  } catch {
                    alert('無法保存設定，請確認儲存權限。')
                  }
                }}
              >
                儲存設定
              </button>
            </>
          )}
        </div>
      </dialog>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
