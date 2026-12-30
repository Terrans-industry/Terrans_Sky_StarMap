const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const fonts = path.join(root, 'public/fonts')

function characterMap (file) {
  const data = fs.readFileSync(file)
  const directory = Array.from({ length: data.readUInt16BE(4) }, (_, index) => 12 + index * 16)
  const entry = directory.find(offset => data.toString('ascii', offset, offset + 4) === 'cmap')
  if (entry === undefined) throw new Error(`No cmap in ${file}`)
  const cmap = data.readUInt32BE(entry + 8)
  const characters = new Set()

  for (let i = 0; i < data.readUInt16BE(cmap + 2); i++) {
    const record = cmap + 4 + i * 8
    const platform = data.readUInt16BE(record)
    const encoding = data.readUInt16BE(record + 2)
    if (platform !== 0 && (platform !== 3 || (encoding !== 1 && encoding !== 10))) continue
    const table = cmap + data.readUInt32BE(record + 4)
    const format = data.readUInt16BE(table)
    if (format === 12 || format === 13) {
      const groups = data.readUInt32BE(table + 12)
      for (let j = 0; j < groups; j++) {
        const group = table + 16 + j * 12
        const first = data.readUInt32BE(group)
        const last = data.readUInt32BE(group + 4)
        const glyph = data.readUInt32BE(group + 8)
        for (let cp = first; cp <= last; cp++) {
          if (glyph + (format === 12 ? cp - first : 0)) characters.add(cp)
        }
      }
    } else if (format === 4) {
      const segments = data.readUInt16BE(table + 6) / 2
      const last = table + 14
      const first = last + 2 * segments + 2
      const delta = first + 2 * segments
      const range = delta + 2 * segments
      for (let j = 0; j < segments; j++) {
        const offset = j * 2
        const start = data.readUInt16BE(first + offset)
        const end = data.readUInt16BE(last + offset)
        const shift = data.readInt16BE(delta + offset)
        const glyphOffset = data.readUInt16BE(range + offset)
        for (let cp = start; cp <= end && cp < 0xffff; cp++) {
          const glyph = glyphOffset ? data.readUInt16BE(range + offset + glyphOffset + 2 * (cp - start)) : cp
          if ((!glyphOffset || glyph) && ((glyph + shift) & 0xffff)) characters.add(cp)
        }
      }
    }
  }
  return characters
}

function requireGlyphs (name, text) {
  const glyphs = characterMap(path.join(fonts, name))
  const missing = [...new Set(text)].filter(character => !glyphs.has(character.codePointAt(0)))
  if (missing.length) throw new Error(`${name} missing ${missing.length} glyphs: ${missing.join(' ')}`)
}

function cjkCharacters () {
  const files = ['src/App.vue', 'src/locales/zh.json', 'src/assets/sky-translations-zh.js', 'src/assets/sw_helpers.js', 'src/assets/meteor-showers.js', 'public/index.html']
  files.push('src/assets/mount-control.js')
  files.push(...fs.readdirSync(path.join(root, 'src/components')).filter(file => file.endsWith('.vue')).map(file => `src/components/${file}`))
  const text = files.map(file => fs.readFileSync(path.join(root, file), 'utf8')
    .replace(/<!--[^]*?-->|\/\*[^]*?\*\/|^\s*\/\/.*$/gm, '')).join('')
  const characters = text.match(/[\p{Script=Han}\u2e80-\u2fff\u3000-\u303f\uff00-\uffef]/gu) || []
  return [...new Set(characters)].sort()
}

function checkFonts () {
  const characters = cjkCharacters()
  for (const name of ['StellariumCJK-Regular.otf', 'StellariumCJK-Bold.otf']) requireGlyphs(name, characters)
  for (const name of ['Roboto-Regular.ttf', 'Roboto-Bold.ttf']) requireGlyphs(name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789αβγδεζηθικλμνξοπρστυφχψω°′″×−·')
  return characters.length
}

if (require.main === module) {
  const [option, output] = process.argv.slice(2)
  if (option === '--write-cjk-text' && output) fs.writeFileSync(output, cjkCharacters().join(''), 'utf8')
  else console.log(`Font coverage OK (${checkFonts()} distinct CJK characters and symbols).`)
}
module.exports = checkFonts
