import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

// The fixture is a still pose. First verify the real scan rejects it.
// In a second pass supply deterministic movement only to the scan stage.
const server=await createServer({
 server:{host:'127.0.0.1',port:5198,hmr:false},logLevel:'error',
 plugins:[{name:'synthetic-shot-motion',enforce:'pre',transform(src,id){
   if(id.endsWith('/src/infer.ts'))return src.replace('latest.raw = []',`
    if(window.syntheticMotion){
      const k=(frames.length-1)%8
      latest.points=Array.from({length:33},()=>({x:.5,y:.5,z:0,visibility:1}))
      latest.points[12].y=.35
      latest.points[24].y=.65
      latest.points[16].y=[.46,.46,.34,.22,.12,.12,.22,.48][k]
      latest.右手=[[70,75,85,115,157,170,160,85][k],[165,130,110,125,145,158,165,168][k],80,90]
    }
    latest.raw = []`)
 }}]
})
let browser
try{
 await server.listen()
 browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true})
 const page=await browser.newPage()
 page.setDefaultTimeout(90000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(server.resolvedUrls.local[0])
 await page.locator('main > input[type=file]').setInputFiles('tmp/ShotLab-synthetic-test.webm')
 const go=()=>page.getByRole('button',{name:'自動數球並分析'}).click()
 await go()
 assert.match(await page.getByRole('alert').innerText(),/沒有辨識到可信的出手/)
 await page.evaluate(()=>window.syntheticMotion=true)
 await go()
 await page.locator('.autoNotice').or(page.getByRole('alert')).waitFor()
 assert.equal(await page.locator('.shotNumbers button').count(),2)
 assert.match(await page.locator('.orange').innerText(),/自動估計/)
 assert.match(await page.locator('.sessionBar').innerText(),/未知 2/)
 assert.deepEqual(errors,[])
 console.log('PASS static rejection, two scripted raises, automatic segmentation and unknown outcomes')
}finally{await browser?.close();await server.close()}
