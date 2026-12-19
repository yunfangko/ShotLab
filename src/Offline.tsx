import { useEffect, useState } from 'react'
import { MonitorDown } from 'lucide-react'
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let pending: InstallEvent | null = null
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  pending = event as InstallEvent
  window.dispatchEvent(new Event('installready'))
})
let state = import.meta.env.PROD ? '正在準備離線資源…' : '開發模式不啟用離線快取。'
function notify(value: string) {
  state = value
  window.dispatchEvent(new Event('appcache'))
}
if (import.meta.env.PROD) {
  if (!('serviceWorker' in navigator)) notify('此環境不支援離線模式，請使用 HTTPS 或 localhost。')
  else
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js')
      .then((reg) => {
        const check = () => {
          const worker = reg.installing
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'redundant' && !reg.active) notify('快取失敗，請檢查空間及網路後重新整理。')
            if (worker.state === 'installed' && reg.active)
              notify('更新已就緒，關閉所有 ShotLab 分頁後生效。')
          })
        }
        check()
        reg.addEventListener('updatefound', check)
        navigator.serviceWorker.ready.then(() => notify('離線資源已備妥，包含姿勢與球體模型。'))
      })
      .catch(() => notify('無法註冊離線服務，請檢查網站權限。'))
}
export function Offline() {
  const [status, setStatus] = useState(state)
  const [install, setInstall] = useState(!!pending)
  useEffect(() => {
    function listen() {
      setStatus(state)
      setInstall(!!pending)
    }
    window.addEventListener('installready', listen)
    window.addEventListener('appcache', listen)
    return () => {
      window.removeEventListener('installready', listen)
      window.removeEventListener('appcache', listen)
    }
  }, [])
  return (
    <div className="offline">
      <h3>安裝與離線使用</h3>
      <p role="status">{status}</p>
      {install ? (
        <button
          className="outline"
          onClick={async () => {
            const request = pending
            pending = null
            setInstall(false)
            try {
              await request?.prompt()
              await request?.userChoice
            } catch {
              setStatus('請從瀏覽器選單安裝。')
            }
          }}
        >
          <MonitorDown />
          安裝 ShotLab
        </button>
      ) : (
        <p>也可在支援的瀏覽器選單選擇「安裝應用程式」或「加入主畫面」。</p>
      )}
    </div>
  )
}
