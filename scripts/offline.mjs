import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = new URL('../dist/', import.meta.url)
const sw = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
const digest = createHash('sha256').update(sw)
const paths = []
for (const entry of (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) =>
  e.isFile(),
)) {
  const path = join(entry.parentPath, entry.name)
  const route = '/' + relative(fileURLToPath(root), path).replaceAll('\\', '/')
  if (
    !/^\/(?:assets\/[^/]+\.(?:js|css)|wasm\/vision_wasm_[a-z_]+\.(?:js|wasm)|models\/(?:lite\.task|full\.task|efficientdet_lite0_int8\.tflite)|index\.html|icon-(?:192|512)\.png|manifest\.webmanifest|shotlab\.svg|shot\.png)$/.test(
      route,
    )
  )
    continue
  paths.push(route)
  digest.update(route).update(await readFile(path))
}
if (
  paths.filter((x) => x.startsWith('/models/')).length !== 3 ||
  !paths.includes('/index.html') ||
  !paths.some((x) => x.endsWith('.wasm'))
)
  throw Error('Missing offline assets')
await writeFile(
  new URL('sw.js', root),
  'const cacheName="shotlab-app-' +
    digest.digest('hex').slice(0, 16) +
    '";const files=' +
    JSON.stringify(paths) +
    ';\n' +
    sw,
)
console.log('Offline assets', paths.length)
