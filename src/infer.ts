import { frame, type Frame, type Config } from './analysis'
import { FilesetResolver, PoseLandmarker, ObjectDetector } from '@mediapipe/tasks-vision'
import { components, candidates, type Observation } from './tracking'
import { findShots } from './technique'
import { timeScale } from './motion'
import { reviewFrames, refreshEvents } from './poseReview'
import { ALL_FORMATS, CanvasSink, BlobSource, Input } from 'mediabunny'

export async function analyze(
  file: File,
  video: HTMLVideoElement,
  ranges: { start: number; end: number; mark?: number }[],
  config: Config,
  signal: AbortSignal,
  progress: (label: string, n: number) => void,
  scan = false,
) {
  const w = video.videoWidth,
    h = video.videoHeight
  const buffer = document.createElement('canvas'),
    ratio = Math.min(1, (scan ? 480 : 960) / Math.max(w, h))
  buffer.width = Math.round(w * ratio)
  buffer.height = Math.round(h * ratio)
  const ctx = buffer.getContext('2d')!
  if (config.mirror) {
    ctx.translate(buffer.width, 0)
    ctx.scale(-1, 1)
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  let task: PoseLandmarker | undefined
  let detector: ObjectDetector | undefined
  const preview = document.createElement('canvas')
  const reduction = Math.min(1, 480 / Math.max(w, h))
  preview.width = Math.max(1, Math.round(w * reduction))
  preview.height = Math.max(1, Math.round(h * reduction))
  const pixels = preview.getContext('2d', { willReadFrequently: true })!
  try {
    progress('載入本機模型', 0)
    const base = import.meta.env.BASE_URL
    const wasm = await FilesetResolver.forVisionTasks(base + 'wasm')
    signal.throwIfAborted()
    task = await PoseLandmarker.createFromOptions(wasm, {
      baseOptions: { modelAssetPath: base + 'models/' + config.model + '.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
    })
    signal.throwIfAborted()
    if (!scan && config.autoTrack !== false) {
      progress('載入球體偵測模型', 0)
      try {
        detector = await ObjectDetector.createFromOptions(wasm, {
          baseOptions: { modelAssetPath: base + 'models/efficientdet_lite0_int8.tflite', delegate: 'CPU' },
          runningMode: 'VIDEO',
          categoryAllowlist: ['sports ball'],
          scoreThreshold: 0.16,
          maxResults: 4,
        })
      } catch {
        detector = undefined
      }
      signal.throwIfAborted()
    }
    const track = await input.getPrimaryVideoTrack().catch(() => null)
    const sink =
      track && (await track.canDecode().catch(() => false))
        ? new CanvasSink(track, {
            width: buffer.width,
            height: buffer.height,
            fit: 'fill',
            poolSize: 2,
          })
        : null
    const shots = []
    let previousTime = -Infinity
    for (const [i, { start, end, mark }] of ranges.entries()) {
      const frames: Frame[] = []
      const observations: Observation[] = []
      const clock = performance.now()
      let passes = 0,
        lastDetection = -Infinity
      const measure = async (source: CanvasImageSource, t: number) => {
        signal.throwIfAborted()
        const last = frames.at(-1)
        if (t < start - 0.00001 || t >= end || t <= previousTime) return
        if (scan && (t - previousTime) * (timeScale(config.speed) ?? 1) < 0.069) return
        previousTime = t
        ctx.drawImage(source, 0, 0, buffer.width, buffer.height)
        const result = task!.detectForVideo(buffer, t * 1000)
        frames.push(frame(t, result.landmarks[0] ?? [], result.worldLandmarks[0] ?? [], w, h, last))
        if (scan) {
          const latest = frames.at(-1)!
          latest.raw = []
          latest.world = []
          if (last) last.points = last.points.slice(0, 25)
        }
        if (!scan && config.autoTrack !== false) {
          pixels.drawImage(buffer, 0, 0, preview.width, preview.height)
          const img = pixels.getImageData(0, 0, preview.width, preview.height)
          const obs = components(img.data, img.width, img.height, 1 / reduction)
          if (detector && t - lastDetection >= 0.079) {
            try {
              const detections = detector.detectForVideo(buffer, t * 1000).detections
              passes++
              lastDetection = t
              for (const d of detections) {
                const b = d.boundingBox
                if (!b || b.width <= 0 || b.height <= 0) continue
                obs.balls.push({
                  x: ((b.originX + b.width / 2) * w) / buffer.width,
                  y: ((b.originY + b.height / 2) * h) / buffer.height,
                  width: (b.width + b.height) / (2 * ratio),
                  score: d.categories[0].score,
                  source: 'model',
                })
              }
            } catch {
              detector.close()
              detector = undefined
            }
          }
          observations.push(obs)
        }
        progress(
          (ranges.length > 1 ? '第 ' + (i + 1) + ' / ' + ranges.length + ' 球 · ' : '') +
            '分析第 ' +
            frames.length +
            ' 格',
          (i + Math.max(0, (t - start) / (end - start))) / ranges.length,
        )
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      let method = '原始影格'
      if (sink) {
        for await (const sample of sink.canvases(start, end)) {
          await measure(sample.canvas, sample.timestamp)
        }
      } else {
        method = '抽樣影格（每 0.083 秒定位）'
        for (let i = 0; start + i / 12 < end; i++) {
          const t = start + i / 12
          signal.throwIfAborted()
          await seek(video, t, signal)
          await measure(video, t)
        }
      }
      signal.throwIfAborted()
      if (!frames.length) throw new Error('此區間沒有可讀取的影格，請增加片段長度。')
      const suggestions = observations.length
        ? candidates(observations, frames, config.hand, w, h, passes)
        : undefined
      const armMode = config.armMode ?? '動態'
      const reviewed = scan ? frames : reviewFrames(frames, w, h, armMode, suggestions?.track)
      shots.push({
        detected: scan ? findShots(frames, config.hand, config.speed, w, h) : undefined,
        start,
        end,
        mark,
        frames: reviewed,
        armMode,
        method,
        suggestions: refreshEvents(suggestions, reviewed, config.hand, w, h),
        elapsed: (performance.now() - clock) / 1000,
        version: '0.3 / MP 0.10.35 v1',
      })
    }
    return shots
  } catch (e) {
    if (signal.aborted) throw signal.reason
    if (!task) throw new Error('模型載入失敗，請檢查本機模型檔、連線或重新整理頁面。')
    if (e instanceof Error && e.message.includes('影格')) throw e
    console.warn(e)
    throw new Error('解碼或推論失敗，請改用較短的 MP4（H.264）或 WebM 影片。')
  } finally {
    detector?.close()
    task?.close()
    input.dispose()
  }
}
export async function scanFile(
  file: File,
  video: HTMLVideoElement,
  config: Config,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const [pass] = await analyze(
    file,
    video,
    [{ start: 0, end: video.duration }],
    config,
    signal,
    (_, n) => progress(n),
    true,
  )
  return pass.detected ?? []
}
function seek(video: HTMLVideoElement, t: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      video.removeEventListener('seeked', done)
      if (signal.aborted || video.seeking || video.readyState < 2) reject(Error('無法讀取影格，請更換影片。'))
      else resolve()
    }
    const timer = setTimeout(done, 8000)
    signal.addEventListener('abort', done)
    video.addEventListener('seeked', done)
    video.currentTime = t
  })
}
