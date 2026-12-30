import * as THREE from './three.module.js'

const TAU = 2 * Math.PI
const { sin, cos, hypot } = Math
function ramp (low, high, value) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)))
  return t * t * (3 - 2 * t)
}

// Level the observation pad and gradually transition to uneven ground.
function height (x, z) {
  const r = hypot(x, z)
  const hummock = 0.056 * sin(x * 1.53 + 0.63 * z) * cos(2 * z) + 0.021 * sin(3.1 * x - 3.7 * z)
  const slope = sin(0.31 * x + z * 0.18) * cos(z * 0.48) + 0.32 * sin(0.86 * x - 0.2 * z)
  const hill = sin(0.072 * x + 0.049 * z) * cos(0.106 * z)
  return ramp(0.5, 3.7, r) * hummock + ramp(1.8, 7, r) * (0.089 + 0.15 * slope) +
    ramp(5, 34, r) * (0.45 + 0.6 * hill) + r * ramp(18, 128, r) * 0.016
}

class Batch {
  constructor () {
    this.positions = []
    this.tones = []
    this.indices = []
    this.uv = []
  }

  point (x, y, z, red, green = red, blue = red) {
    this.tones.push(red, green, blue)
    return this.positions.push(x, y, z) / 3 - 1
  }

  triangle (a, b, c) { this.indices.push(a, b, c) }

  quad (k, left, right) {
    this.uv.push(left, 0.005, right, 0.005, right, 0.995, left, 0.995)
    this.indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }

  finish (normals = false) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('tone', new THREE.Float32BufferAttribute(this.tones, 3))
    if (this.uv.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geometry.setIndex(this.indices)
    if (normals) geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
}

function clearing (shadows) {
  const batch = new Batch()
  const segments = 200
  batch.point(0, 0, 0, 1)
  // Close rings put most of the vertices in the first few metres of the orbit.
  let r = 0
  for (let row = 0; row < 105; row++) {
    r += row < 52 ? 0.054 : r * 0.091
    for (let i = 0; i < segments; i++) {
      const theta = TAU * i / segments
      const x = r * sin(theta)
      const z = -r * cos(theta)
      let shade = 1
      for (const rock of shadows) {
        if (Math.abs(x - rock.x) > rock.width * 2.6) continue
        // Ambient contact only. Directional shadows are cast by the meshes.
        const dx = x - rock.x
        const dz = z - rock.z
        const d = (dx * dx + dz * dz) / (rock.width * rock.width)
        if (d < 3) shade *= 0.49 + 0.51 * ramp(0.32, 3, d)
      }
      const k = batch.point(x, height(x, z), z, Math.max(0.27, shade))
      const next = i === segments - 1 ? k - i : k + 1
      if (row === 0) batch.triangle(0, next, k)
      else {
        batch.triangle(k - segments, next, k)
        batch.triangle(k - segments, next - segments, next)
      }
    }
  }
  return batch.finish(true)
}

function outcrops (rand, shadows) {
  const batch = new Batch()
  const shapes = [0, 1, 3].map(level => new THREE.DodecahedronGeometry(1, level))
  function boulder (x, z, w) {
    const base = height(x, z)
    const a = rand() * TAU
    const h = w * (0.37 + 0.48 * rand())
    const seed = rand() * 32
    const grey = 0.63 + 0.42 * rand()
    if (w > 0.095) shadows.push({ x, z, width: w })
    const source = shapes[w > 0.32 ? 2 : w > 0.09 ? 1 : 0].attributes.position
    const vertices = new Map()
    const face = []
    // Irregular, partly buried boulders with a steeper broken face on one side.
    for (let j = 0; j < source.count; j++) {
      const u = source.getX(j)
      const v = source.getY(j)
      const t = source.getZ(j)
      const irregular = 1 + 0.18 * sin(3.7 * u + seed + 1.42 * t) * cos(4.5 * t + seed - v) +
        0.096 * sin(8 * v + 2.3 * u + seed) * cos(4 * u - 6 * t)
      const dx = w * (u * irregular + 0.16 * v)
      const dz = w * 0.78 * t * irregular
      const dy = h * (v * irregular + 0.17 * u - 0.19)
      const key = Math.round((u + 1) * 1000) * 1e8 + Math.round((v + 1) * 1000) * 1e4 + Math.round((t + 1) * 1000)
      if (!vertices.has(key)) {
        vertices.set(key, batch.point(x + dx * cos(a) - dz * sin(a), base + dy,
          z + dx * sin(a) + dz * cos(a), grey * (0.45 + 0.57 * ramp(-0.04, 0.61, v))))
      }
      face[j % 3] = vertices.get(key)
      if (j % 3 === 2) batch.triangle(...face)
    }
  }
  for (const [x, z, width] of [[-3.8, -1.72, 0.58], [2.88, -3.1, 0.44], [2.52, 1.41, 0.31],
    [-1.55, 4.7, 0.74], [5.6, 3.2, 0.72], [-6.8, -5.3, 1.04], [-7.4, 1.5, 0.63], [6.9, -2.6, 0.93]]) {
    boulder(x, z, width)
    for (let i = 0; i < 8; i++) {
      const a = rand() * TAU
      const d = width * (0.72 + 1.46 * rand())
      boulder(x + cos(a) * d, z + sin(a) * d, width * (0.06 + 0.41 * rand() ** 2))
    }
  }
  for (let i = 0; i < 145; i++) {
    const theta = TAU * rand()
    const r = 0.55 + rand() * 3.5
    boulder(r * sin(theta), r * cos(theta), (0.008 + 0.061 * rand() ** 3) * Math.min(1, r * 0.67))
  }
  shapes.forEach(shape => shape.dispose())
  return batch.finish(true)
}

// Use individual blades in the orbit area, where a steep look down would
// expose the intersection of textured planes. Farther out, use leaf sprays.
function tufts (batch, rand, x, z, size) {
  const hue = rand()
  const light = (0.75 + rand() * 0.53) * (0.92 + 0.12 * sin(x * 3.52 + z))
  const a = rand() * TAU
  const y = height(x, z) - 0.005 - size * 0.13
  const h = size * 1.19
  const colour = [(0.206 + 0.11 * hue) * light, (0.254 + 0.084 * hue) * light, (0.248 + 0.046 * hue) * light]
  if (hypot(x, z) < 2.72) {
    for (let i = 0; i < 19; i++) {
      const angle = a + i * 2.4
      const u = sin(angle)
      const v = cos(angle)
      const px = x + u * h * (i / 48)
      const pz = z + v * h * (i / 48)
      const py = height(px, pz) - 0.007
      const w = h * 0.022
      const k = batch.point(px + v * w, py, pz - u * w, 0.072, 0.09, 0.10)
      batch.point(px - v * w, py, pz + u * w, 0.072, 0.09, 0.10)
      batch.point(px + (u * 0.29 + 0.15) * h, py + (0.63 + 0.3 * sin(7 * angle)) * h, pz + v * 0.3 * h, ...colour)
      batch.uv.push(-1, -1, -1, -1, -1, -1)
      batch.triangle(k, k + 1, k + 2)
    }
    return
  }
  for (let i = 0; i < 3; i++) {
    const angle = a + i * Math.PI / 3
    const dx = h * 0.86 * sin(angle)
    const dz = h * 0.86 * cos(angle)
    const leanX = h * (0.16 + 0.39 * cos(angle))
    const leanZ = -h * 0.39 * sin(angle)
    const k = batch.point(x - dx, y, z - dz, 0.086, 0.115, 0.13)
    batch.point(x + dx, y, z + dz, 0.082, 0.11, 0.12)
    batch.point(x + dx + leanX, y + h, z + dz + leanZ, ...colour)
    batch.point(x - dx + leanX, y + h, z - dz + leanZ, ...colour)
    batch.quad(k, 0.505, 0.995)
  }
}

function fir (batch, rand, x, z, h, near) {
  const y = height(x, z) - h * 0.065
  const lean = (rand() - 0.5) * 0.073 * h
  const spread = 0.084 + rand() * 0.097
  const mist = ramp(14, 126, hypot(x, z))
  const tone = 0.49 + 0.65 * rand()
  const col = (u, v, w, l) => batch.point(u, v, w,
    0.017 + 0.031 * l + mist * 0.059, 0.027 + 0.058 * l + mist * 0.079, 0.041 + 0.077 * l + mist * 0.115)
  const sides = 5
  const top = col(x + lean, y + h, z, 0.68)
  for (let i = 0; i < sides; i++) {
    const a = i * TAU / sides
    const k = col(x + h * 0.008 * cos(a), y, z + h * 0.008 * sin(a), 0.23)
    batch.triangle(top, k, i === sides - 1 ? top + 1 : k + 1)
  }
  batch.uv.push(...Array(2 * (sides + 1)).fill(-1))
  const count = near ? 203 : 57
  const bare = 0.145 + rand() ** 2 * 0.21
  const phase = rand() * TAU
  for (let i = 0; i < count; i++) {
    const t = (i + rand()) / count
    const level = bare + t * (1 - bare)
    const radius = ((1 - t) ** 0.71 + 0.018) * h * spread *
      (0.44 + rand() * 0.72) * (0.94 + 0.18 * sin(t * 56 + phase))
    const a = i * 2.4 + rand() * 0.73 + phase
    const u = x + lean * level
    const v = y + h * level
    const px = cos(a)
    const pz = sin(a)
    const down = radius * (0.11 + 0.59 * rand() - 0.48 * t)
    const width = radius * (near ? 0.39 : 0.59) + 0.013 * h
    const shade = tone * (0.59 + t * 0.28 + rand() * 0.24)
    const roll = rand() * Math.PI
    const dx = -pz * width * cos(roll)
    const dz = px * width * cos(roll)
    const dy = width * sin(roll)
    const k = col(u - dx, v - dy, z - dz, shade * 0.4)
    col(u + radius * px - dx, v - down - dy, z + radius * pz - dz, shade * 0.81)
    col(u + radius * px + dx, v - down + dy, z + radius * pz + dz, shade * 1.47)
    col(u + dx, v + dy, z + dz, shade * 0.84)
    batch.quad(k, 0.005, 0.495)
  }
}

export function populateMeadow () {
  let seed = 3182
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const shadows = []
  const stones = outcrops(rand, shadows)
  const plants = []
  // Keep the central sky open. Break the edge into groups rather than a wall.
  for (let sector = 0; sector < 8; sector++) {
    let batch = new Batch()
    const flush = (cast = false) => {
      if (!batch.positions.length) return
      const geometry = batch.finish(true)
      geometry.userData.castShadow = cast
      plants.push(geometry)
      batch = new Batch()
    }
    for (let i = 0; i < 1210; i++) {
      const a = (sector + rand()) * TAU / 8
      const r = 0.93 + 15.3 * rand() ** 1.85
      const x = sin(a) * r
      const z = -cos(a) * r
      const density = 0.51 + 0.29 * sin(3 * x + z) + 0.25 * sin(4.7 * z - 6.7 * x)
      if (rand() > density * ramp(0.9, 2.46, r)) continue
      tufts(batch, rand, x, z, (0.098 + 0.173 * rand() ** 2) * ramp(0.8, 2.7, r))
    }
    for (let i = 0; i < 143; i++) {
      const a = (sector + rand()) * TAU / 8
      const r = 51 + rand() * 73
      if (0.67 + 0.36 * sin(8 * a + 2) < rand()) continue
      if (batch.tones.length > 3 * 61000) flush()
      fir(batch, rand, sin(a) * r, -cos(a) * r, 2.9 + 5.9 * rand(), false)
    }
    flush()
    const groups = [[0.97, 20, 5.5], [1.93, 26, 7], [2.48, 13, 4.8], [3.05, 31, 7],
      [3.89, 22, 7.6], [4.6, 17, 5.9], [5.43, 18, 6.1], [5.84, 36, 4.2]]
    for (const [az, dist, size] of groups) {
      if (Math.floor(az / TAU * 8) !== sector) continue
      for (let j = 0; j < 7; j++) {
        if (batch.tones.length > 3 * 61000) flush()
        const angle = az + (j ? (rand() - 0.5) * 0.39 : 0)
        const r = dist + rand() * 9
        shadows.push({ x: r * sin(angle), z: -r * cos(angle), width: 1.65 })
        fir(batch, rand, sin(angle) * r, -cos(angle) * r, size * (j ? 0.44 + 0.49 * rand() : 1), true)
      }
    }
    flush(true)
  }
  return { ground: clearing(shadows), stones, plants }
}
