// Import the upstream example only. No downloads or production data are needed.
const fs = require('node:fs')
const path = require('node:path')
const [checkout, engineDir] = process.argv.slice(2)
if (!checkout) throw Error('Usage: node tools/prepare.cjs <stellarium-web-engine checkout> [engine build directory]')
const root = path.resolve(__dirname, '..')
const samples = path.resolve(checkout, 'apps/test-skydata')
const engine = path.resolve(engineDir || path.join(checkout, 'build'))
const js = path.join(root, 'src/assets/js')
const sky = path.join(root, 'public/skydata')
const pair = ['stellarium-web-engine.js', 'stellarium-web-engine.wasm']
const entries = [
  'stars', 'dso', 'landscapes/guereins', 'skycultures/index.json',
  'skycultures/western', 'surveys/milkyway', 'surveys/sso/moon', 'surveys/sso/sun',
  'CometEls.txt', 'mpcorb.dat', 'tle_satellite.jsonl.gz'
]
for (const name of pair) fs.accessSync(path.join(engine, name))
for (const name of entries) fs.accessSync(path.join(samples, name))
fs.mkdirSync(js, { recursive: true })
for (const name of pair) fs.copyFileSync(path.join(engine, name), path.join(js, name))
for (const name of entries) {
  const dst = path.join(sky, name)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.cpSync(path.join(samples, name), dst, { recursive: true, force: false })
}
const satellites = path.join(sky, 'satellite-names.json')
if (!fs.existsSync(satellites)) fs.writeFileSync(satellites, '[]\n')
console.log('Engine and sample sky ready. Run python -X utf8 extract-names.py next.')
