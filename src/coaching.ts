import type { Shot } from './analysis.ts'
import { describeMotion, timeScale } from './motion.ts'
import { trajectory } from './flight.ts'

// Average vector of the hands' force on the ball in the calibrated plane.
// The user confirms a stationary initial state. Gravity acts throughout.
export function ballForce(s: Shot) {
  const { rest, grams } = s.push ?? {}
  const r = s.release,
    scale = timeScale(s.speed)
  const unavailable = (reason: string) => ({ reason, newtons: null, seconds: null })
  if (r == null) return unavailable('先標記球離手的影格。')
  if (s.view !== '側面') return unavailable('需使用固定側面影片。')
  if (!scale) return unavailable('原片播放倍率未知。')
  if (rest == null || !Number.isInteger(rest) || rest < 0 || rest >= r)
    return unavailable('請確認球在開始上推前近乎靜止，再標記那一格。')
  if (grams == null || !Number.isFinite(grams) || grams <= 0)
    return unavailable('請輸入實際球重，單位為公克。')
  const dt = (s.frames[r].t - s.frames[rest].t) * scale
  if (!Number.isFinite(dt) || dt <= 0 || r - rest < 3)
    return unavailable('上推至離手間隔太短，至少需要三個影格間隔。')
  const fit = trajectory(s)
  if (!fit.calibrated) return unavailable('請至「球路分析」完成平面校準。')
  if (fit.speedMps == null || fit.releaseDeg == null || !Number.isFinite(fit.speedMps))
    return unavailable('需要離手當格到最高點前後的球心，並通過球路與比例檢查。')
  const angle = (fit.releaseDeg * Math.PI) / 180
  const vx = fit.speedMps * Math.cos(angle),
    vy = fit.speedMps * Math.sin(angle)
  const newtons = (grams / 1000) * Math.hypot(vx / dt, vy / dt + 9.81)
  if (!Number.isFinite(newtons)) return unavailable('請核對球重與標記。')
  return { newtons, seconds: dt, reason: '' }
}

export function cue(s: Shot, group: Shot[], info = describeMotion(s)) {
  const { dip, extension, peaks, dipToRelease } = info
  if (s.release == null)
    return {
      title: '先找離手瞬間',
      text: '停在球剛離開指尖的第一格，按「標記出手」。系統會往前找下蹲起點。',
      at: s.suggestions?.release ?? 0,
    }
  if (dip == null || extension == null)
    return {
      title: '確認下蹲是否拍完整',
      text: '目前無法分辨下蹲與起身。從片頭檢查髖、膝、腳踝是否入鏡，或到「動作分期」手動標記。',
      at: 0,
    }
  if (s.view !== '側面')
    return {
      title: '先看節奏',
      text: '這個角度會縮短畫面中的肢段。先看下蹲到上舉是否連貫，角度比較請使用相同機位。',
      at: dip,
    }
  if (info.bend == null || info.bend < 5)
    return {
      title: '核對下蹲與起身的兩格',
      text: '兩格間的膝角變化不明顯或缺少資料。請先對準膝蓋開始彎曲及彎曲最深的位置，暫不依這段分析出力順序。',
      at: dip,
    }
  if (dipToRelease != null) {
    const others = group
      .filter(
        (o) =>
          o !== s && o.type === s.type && o.hand === s.hand && o.distance === s.distance && o.view === s.view,
      )
      .map((o) => describeMotion(o))
      .map((m) => m.bend != null && m.bend >= 5 ? m.dipToRelease : null)
      .filter((v): v is number => v != null)
      .sort((a, b) => a - b)
    if (others.length >= 3) {
      const mid = Math.floor(others.length / 2)
      const median = (others[mid] + others[Math.floor((others.length - 1) / 2)]) / 2
      const delta = dipToRelease - median
      if (Math.abs(delta) > 0.08 && Math.abs(delta) > median * 0.15)
        return {
          title: '比較下蹲到離手的節奏',
          text:
            '這球比同組其他 ' +
            others.length +
            ' 球的中位時間' +
            (delta > 0 ? '長' : '短') +
            ' ' +
            Math.abs(delta).toFixed(2) +
            ' 秒。試著在同一位置連投三球，看看起身與舉球能否保持相同節奏。',
          at: dip,
        }
    }
  }
  const [elbow, knee] = peaks
  if (elbow && knee && elbow.relative < knee.relative - 0.08)
    return {
      title: '回看伸膝和伸肘的銜接',
      text: '這球伸肘速度比伸膝更早達到峰值。先從近距離練習，感受雙腳蹬地、起身與手臂上舉連成一個動作。',
      at: extension,
    }
  const after = s.frames.findIndex((f) => (f.t - s.frames[s.release!].t) * (info.scale ?? 0) >= 0.2)
  const elbowAtRelease = s.frames[s.release][s.hand][0]
  if (
    after >= 0 &&
    (s.frames[after].t - s.frames[s.release].t) * (info.scale ?? 0) <= 0.3 &&
    elbowAtRelease != null &&
    s.frames[after][s.hand][0] != null &&
    elbowAtRelease - s.frames[after][s.hand][0]! > 20
  )
    return {
      title: '留意離手後的跟隨動作',
      text: '離手後約 0.2 秒，畫面中的手肘已明顯彎回。試著在近距離投籃時，讓投籃手自然停留指向籃框，再放鬆。',
      at: s.release,
    }
  return {
    title: '練習從下蹲到出手的連續動作',
    text: '用慢速回看膝蓋由彎轉伸時，球是否也開始上舉。下一輪固定距離，試著重複同一個節奏。',
    at: dip,
  }
}
