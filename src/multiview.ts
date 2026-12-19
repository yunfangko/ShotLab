import type { Shot } from './analysis.ts'
import { crouch, timeScale } from './motion.ts'

export function twoViews(group: Shot[]) {
  if (group.length !== 2) return false
  const [a, b] = group
  return (
    a.id !== b.id &&
    (!a.sessionId || a.sessionId !== b.sessionId) &&
    a.view !== b.view &&
    a.hand === b.hand &&
    a.type === b.type &&
    (!a.distance || !b.distance || Number(a.distance) === Number(b.distance))
  )
}

// Check a second event after alignment. Do not use it to automatically warp time.
export function timingCheck(a: Shot, b: Shot, anchorB: number) {
  const x = crouch(a).extension,
    y = crouch(b).extension
  const sa = timeScale(a.speed),
    sb = timeScale(b.speed)
  if (!sa || !sb || a.release == null || x == null || y == null || !b.frames[anchorB] || anchorB <= y)
    return null
  const elapsedA = (a.frames[a.release].t - a.frames[x].t) * sa
  const elapsedB = (b.frames[anchorB].t - b.frames[y].t) * sb
  return Math.abs(elapsedA - elapsedB) * 1000
}
