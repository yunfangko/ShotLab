import { useRef, useEffect, useState } from 'react'
import { Video, X, Square, Circle } from 'lucide-react'

async function makeClip(parts: Blob[], mime: string) {
  const webm = mime.includes('webm')
  let blob = new Blob(parts, { type: webm ? 'video/webm' : 'video/mp4' })
  if (!blob.size) throw Error()
  // MediaRecorder often omits the duration and seek index from a WebM stream.
  if (webm) {
    const { Input, BlobSource, ALL_FORMATS, Output, BufferTarget, WebMOutputFormat, Conversion } =
      await import('mediabunny')
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
    try {
      const target = new BufferTarget()
      const output = new Output({ target, format: new WebMOutputFormat() })
      const job = await Conversion.init({ input, output })
      await job.execute()
      blob = new Blob([target.buffer!], { type: 'video/webm' })
    } finally {
      input.dispose()
    }
  }
  return new File([blob], 'ShotLab-' + Date.now() + (webm ? '.webm' : '.mp4'), { type: blob.type })
}

export function Camera({ close, load }: { close: () => void; load: (f: File) => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null),
    rec = useRef<MediaRecorder | null>(null)
  const live = useRef(true),
    timer = useRef(0),
    limit = useRef(0)
  const [state, set] = useState<'idle' | 'waiting' | 'ready' | 'recording' | 'processing'>('idle')
  const [error, setError] = useState(''),
    [seconds, setSeconds] = useState(0)
  function shutdown() {
    window.clearInterval(timer.current)
    window.clearTimeout(limit.current)
    if (rec.current) {
      rec.current.onstop = null
      rec.current.ondataavailable = null
      rec.current.onerror = null
      if (rec.current.state !== 'inactive') rec.current.stop()
      rec.current = null
    }
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    if (video.current) video.current.srcObject = null
  }
  function fail(msg: string) {
    shutdown()
    if (live.current) {
      setError(msg)
      set('idle')
    }
  }
  useEffect(() => {
    dialog.current?.showModal()
    const hidden = () => {
      if (document.hidden && stream.current) fail('離開畫面，已停止相機並捨棄未完成的錄影。')
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      live.current = false
      shutdown()
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  async function enable() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      return fail('此環境無法錄影。請使用 HTTPS 或 localhost，或改用匯入影片。')
    set('waiting')
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      if (!live.current || document.hidden) {
        media.getTracks().forEach((t) => t.stop())
        return fail('相機已關閉。')
      }
      stream.current = media
      media.getVideoTracks()[0].onended = () => fail('相機已中斷，請重新啟用。')
      video.current!.srcObject = media
      await Promise.race([
        video.current!.play(),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('Camera timed out')), 9000),
        ),
      ])
      if (live.current && stream.current === media) set('ready')
    } catch {
      fail('無法開啟相機。請確認已允許相機權限，或改用匯入影片。')
    }
  }
  function finish() {
    if (rec.current?.state === 'recording') {
      set('processing')
      rec.current.stop()
    }
  }
  function start() {
    if (!stream.current) return
    try {
      const mimeType = ['video/webm;codecs=vp8', 'video/mp4', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m),
      )
      const recorder = new MediaRecorder(stream.current, mimeType ? { mimeType } : undefined)
      rec.current = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      recorder.onerror = () => fail('無法錄影，請改用匯入影片。')
      recorder.onstop = async () => {
        shutdown()
        if (!live.current) return
        set('processing')
        try {
          const file = await makeClip(chunks, recorder.mimeType || chunks[0]?.type || '')
          if (live.current) {
            close()
            load(file)
          }
        } catch {
          fail('錄影無法讀取，請錄製較長片段或改用匯入影片。')
        }
      }
      recorder.start()
      const clock = performance.now()
      set('recording')
      setSeconds(0)
      timer.current = window.setInterval(
        () => setSeconds(Math.floor((performance.now() - clock) / 1000)),
        250,
      )
      limit.current = window.setTimeout(finish, 30000)
    } catch {
      fail('瀏覽器不支援此錄影格式，請改用匯入影片。')
    }
  }
  return (
    <dialog ref={dialog} onCancel={close} aria-label="拍攝投籃">
      <div className="modal camera">
        <div className="row spread">
          <h2>
            <Video />
            拍攝投籃
          </h2>
          <button className="icon" aria-label="關閉相機" onClick={close}>
            <X />
          </button>
        </div>
        <video autoPlay muted playsInline ref={video} hidden={state === 'idle' || state === 'processing'} />
        <p>請先取得拍攝同意，固定鏡頭並讓全身與籃框入鏡。只錄影、不收音，最長 30 秒。關閉視窗會捨棄錄影。</p>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        {state === 'idle' ? (
          <button className="primary full" onClick={enable}>
            <Video />
            啟用相機
          </button>
        ) : state === 'ready' ? (
          <button className="primary full" onClick={start}>
            <Circle />
            開始錄影
          </button>
        ) : state === 'recording' ? (
          <button className="primary full" onClick={finish}>
            <Square />
            停止並分析 · {seconds}s
          </button>
        ) : (
          <p role="status">{state === 'waiting' ? '等待相機授權…' : '處理影片中…'}</p>
        )}
      </div>
    </dialog>
  )
}
