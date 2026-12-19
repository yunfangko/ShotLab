import { openDB } from 'idb'
import { csv, type Shot } from './analysis'
import { describeMotion } from './motion'
import { trajectory } from './flight'
import { ballForce } from './coaching'
import { stability } from './stability'
import { oblique, parallelAtCrouch, parallelAtRelease, parallelTrace } from './technique'
import { handSamples } from './hand'
const db = () =>
  openDB('shotlab', 1, {
    upgrade(db) {
      db.createObjectStore('shots')
      db.createObjectStore('videos')
    },
  })
export async function list() {
  const records: Shot[] = await (await db()).getAll('shots')
  return records.sort((a, b) => b.date - a.date)
}
export async function videoFile(id: string): Promise<File | undefined> {
  return (await db()).get('videos', id)
}
export async function persist(s: Shot, file?: File, remove = false) {
  const tx = (await db()).transaction(['shots', 'videos'], 'readwrite')
  const shots = tx.objectStore('shots'),
    videos = tx.objectStore('videos')
  await Promise.all([
    remove ? shots.delete(s.id) : shots.put(s, s.id),
    remove || !s.keep ? videos.delete(s.id) : file ? videos.put(file, s.id) : undefined,
    tx.done,
  ])
}
export function download(shots: Shot[], detail = false) {
  saveFile(
    new Blob([csv(shots, detail)], { type: 'text/csv;charset=utf-8' }),
    'ShotLab-' + (detail ? 'frames' : 'shots') + '.csv',
  )
}
export function downloadJson(shots: Shot[]) {
  const data = shots.map((s) => ({
    ...s,
    releaseTime: s.release == null ? null : s.frames[s.release].t,
    releaseSource: s.release == null ? 'unknown' : (s.releaseSource ?? 'manual'),
    events: describeMotion(s),
    trajectory: trajectory(s),
    ballForce: ballForce(s),
    shinTrunkAngle: parallelAtRelease(s).angle,
    crouchShinTrunkAngle: parallelAtCrouch(s).angle,
    shinTrunkMethod: {
      trunk: 'hipMidpoint-shoulderMidpoint',
      shin: 'shootingSideAnkle-knee',
      space: s.view === oblique ? 'world3D' : s.view === '側面' ? 'image2D' : null,
    },
    shinTrunkTrace: parallelTrace(s),
    handProjection: handSamples(s),
  }))
  saveFile(
    new Blob(
      [
        JSON.stringify({
          schema: 4,
          stability:
            shots.length > 1 && shots[0].sessionId && shots.every((s) => s.sessionId === shots[0].sessionId)
              ? stability(shots)
              : undefined,
          units: {
            time: 'source seconds',
            duration: 'real seconds',
            angles: 'degrees',
            rates: 'degrees/real second',
            flightPoints: 'display-oriented px',
            frameIndices: 'zero-based',
          },
          shots: data,
        }),
      ],
      { type: 'application/json' },
    ),
    'ShotLab.json',
  )
}
export function saveFile(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
export async function saveSession(shots: Shot[]) {
  const tx = (await db()).transaction('shots', 'readwrite')
  await Promise.all([...shots.map((s) => tx.store.put(s, s.id)), tx.done])
}
