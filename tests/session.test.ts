import test from 'node:test'
import assert from 'node:assert/strict'
import type { Shot } from '../src/analysis.ts'
import { windows, summary, arc, sameView } from '../src/session.ts'

test('多球時間排序、裁切及相鄰片段邊界', () => {
  assert.deepEqual(windows([9, 1, 3], 10, '正常速度'), [
    { start: 0, end: 2, mark: 1 },
    { start: 2, end: 5, mark: 3 },
    { start: 7.5, end: 10, mark: 9 },
  ])
  assert.throws(() => windows([1, 1], 2, '正常速度'))
  assert.throws(() => windows([2], 2, '正常速度'))
  assert.deepEqual(windows([16], 40, '慢動作 1/8'), [{ start: 4, end: 32, mark: 16 }])
})
test('命中率排除未知，尚未確認不顯示零命中率', () => {
  const list = (...results: string[]) => results.map((outcome) => ({ outcome }) as Shot)
  assert.deepEqual(summary(list('未知', '命中', '未中')), { made: 1, missed: 1, unknown: 1, rate: 50 })
  assert.equal(summary(list('未知')).rate, null)
})
test('弧線沒有補造缺幀，手動標記優先並排除碰撞後球心', () => {
  const s = {
    release: 1,
    frames: [0, 1, 2, 3].map((t) => ({ t })),
    suggestions: { track: [0, 1, 3].map((index) => ({ index, x: index, y: 1 })) },
  } as Shot
  const preview = arc(s)
  assert.equal(preview.preview, true)
  assert.deepEqual([...preview.byFrame.keys()], [1, 3])
  assert.equal(preview.fit.samples, 0)
  s.flight = { contact: 3, points: { 0: { x: 0, y: 0 }, 2: { x: 22, y: 21 }, 3: { x: 3, y: 4 } } }
  const result = arc(s)
  assert.equal(result.preview, false)
  assert.deepEqual([...result.byFrame.keys()], [2])
  assert.equal(result.fit.samples, 1)
  assert.equal(sameView(s, { ...s, view: '背面' }), false)
})
