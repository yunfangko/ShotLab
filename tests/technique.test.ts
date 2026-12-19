import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults,frame,type Shot} from '../src/analysis.ts'
import {findShots,parallelAtRelease,parallelAtCrouch,drawablePoint,goalKind,goalFrame} from '../src/technique.ts'
import {describeMotion} from '../src/motion.ts'
import {cue} from '../src/coaching.ts'

function setup(){
  const frames=[.6,.64,.68,.62,.58,.55,.55,.55,.55,.55].map((y,i)=>{
    const f=frame(i*.1,[],[],1280,720)
    f.points=Array.from({length:33},()=>({x:.5,y:.5,z:0,visibility:1}))
    f.points[12].y=.35
    f.points[16].y=[.46,.4,.31,.2,.13,.11,.13,.14,.28,.45][i]
    f.points[24].y=y
    f.points[26].y=.73
    f.points[28].y=.94
    f.右手=[[80,75,95,135,163,171,172,172,128,90][i],[150,125,100,125,150,165,165,165,166,166][i],70,100]
    return f
  })
  return {...defaults,frames,release:5,w:1280,h:720} as Shot
}
test('自動分球只計一次持續跟隨，兩次連續出手分開',()=>{
 const s=setup()
 const frames=[...s.frames,...s.frames.map(f=>({...f,t:f.t+1}))]
 const marks=findShots(frames,s.hand,s.speed,s.w,s.h)
 assert.equal(marks.length,2)
 assert.ok(marks[0]>=.4&&marks[0]<=.6)
 assert.ok(Math.abs(marks[1]-marks[0]-1)<1e-6)
 for(const f of frames)f.右手[1]=150
 assert.equal(findShots(frames,s.hand,s.speed,s.w,s.h).length,0)
})
test('缺膝角改看髖部下降及回升，遮擋時不虛構',()=>{
 const s=setup()
 for(const f of s.frames)f.右手[1]=null
 const m=describeMotion(s)
 assert.equal(m.dip,0)
 assert.equal(m.extension,2)
 assert.equal(m.dipSource,'髖部高度估計')
 assert.equal(m.bend,null)
 s.frames[2].points[24].visibility=0
 assert.equal(describeMotion(s).dip,null)
})
test('出手目標在原始長寬比下計算且不修改原有建議',()=>{
 const s=setup()
 const original=cue(s,[s])
 const p=s.frames[5].points[26]
 p.x+=.21*s.h/s.w
 const a=parallelAtRelease(s)
 assert.ok(a.angle!=null&&Math.abs(a.angle-45)<.001)
 assert.equal(a.met,false)
 s.goal={note:'出手時小腿跟背平行',tolerance:10}
 assert.equal(goalKind(s.goal.note),'parallel')
 assert.equal(goalKind('避免小腿和背平行'),'note')
 assert.equal(goalKind('我想提高命中率'),'note')
 assert.deepEqual(cue(s,[s]),original)
 assert.equal(parallelAtRelease({...s,view:'斜側面 45°'}).met,null)
 p.visibility=0
 assert.equal(parallelAtRelease(s).met,null)
})
test('下蹲目標取最低點，修正伸展後跟著定位，不改變離手量測', () => {
  const s = setup()
  s.goal = { note: '下蹲時，背部與小腿平行', tolerance: 10 }
  assert.equal(goalKind(s.goal.note), 'crouchParallel')
  assert.equal(goalKind('蹲下時小腿跟背平行'), 'crouchParallel')
  assert.equal(goalKind('下蹲到離手的節奏一致'), 'rhythm')
  assert.equal(goalKind('下蹲時不要讓背和小腿平行'), 'note')
  assert.equal(goalFrame(s), 2)
  s.frames[2].points[26].x += .21 * s.h / s.w
  const result = parallelAtCrouch(s)
  assert.ok(Math.abs(result.angle! - 45) < 1e-6)
  assert.equal(result.met, false)
  assert.equal(result.lines?.[1][1], s.frames[2].points[26])
  assert.equal(parallelAtRelease(s).angle, 0)
  assert.equal(goalFrame(s, '出手時小腿跟背部平行'), 5)
  s.motion = { extension: 3 }
  assert.equal(goalFrame(s), 3)
  assert.equal(parallelAtCrouch(s).met, true)
  s.frames[3].points[28].visibility = 0
  assert.equal(parallelAtCrouch(s).angle, null)
  s.motion.extension = null
  assert.equal(goalFrame(s), null)
  assert.equal(parallelAtCrouch(s).met, null)
  assert.match(parallelAtCrouch(s).reason, /動作分期/)
})
test('骨架短缺口只做顯示，長缺口及畫面邊界不外推',()=>{
 const {frames}=setup()
 frames.forEach(f=>f.t/=3)
 frames[5].points[26].visibility=0
 assert.ok(drawablePoint(frames,5,26)?.estimated)
 assert.equal(frames[5].points[26].visibility,0)
 frames[0].points[26].visibility=0
 assert.equal(drawablePoint(frames,0,26),null)
 frames.forEach(f=>f.t*=3)
 assert.equal(drawablePoint(frames,5,26),null)
})
