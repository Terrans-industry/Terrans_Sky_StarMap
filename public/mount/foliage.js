// Procedural opacity atlas for small twigs and blades, drawn once at load.
// Neither trees nor grass turn to face the camera.
export function foliageAtlas () {
  let seed = 77
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  // Store coverage separately from luminance to avoid black fringes in mipmaps.
  ctx.fillRect(0, 0, 1024, 512)
  function line (x, y, u, v, width, value) {
    ctx.strokeStyle = 'rgb(' + value + ',255,0)'
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.stroke()
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(1, 2, 510, 508)
  ctx.clip()
  line(0, 256, 495, 244, 8, 126)
  for (let i = 0; i < 44; i++) {
    const x = i * 10.6 + 5
    const side = i % 2 ? 1 : -1
    const size = (1 - x / 535) ** 0.71
    const dx = (57 + 130 * rand()) * size
    const dy = (85 + 110 * rand()) * size * side
    line(x, 256, x + dx, 256 + dy, 5, 142)
    for (let j = 0; j < 21; j++) {
      const t = j / 21
      const sx = x + dx * t
      const sy = 256 + dy * t
      const angle = Math.atan2(dy, dx) + (j % 2 ? -1 : 1) * (0.39 + rand() * 0.81)
      const length = (0.94 - 0.73 * t) * (43 + 64 * rand()) * size + 10
      const u = Math.cos(angle) * length
      const v = Math.sin(angle) * length
      const light = 110 + Math.floor(118 * rand())
      line(sx, sy, sx + u, sy + v, 4, light)
      for (let n = 0; n < 11; n++) {
        const f = n / 11
        const a = angle + (n % 2 ? -1 : 1) * (0.52 + rand())
        const l = 5 + 9 * rand()
        const px = sx + u * f
        const py = sy + v * f
        line(px, py, px + l * Math.cos(a), py + l * Math.sin(a), 2.5, light)
      }
    }
  }
  ctx.restore()
  ctx.beginPath()
  ctx.rect(514, 2, 506, 510)
  ctx.clip()
  for (let i = 0; i < 107; i++) {
    const x = 768 + (rand() - 0.5) * 362
    const h = 100 + rand() ** 2 * 358
    const u = x + (x - 748) * 0.57 + (rand() - 0.5) * 174
    const mid = (x + u) / 2 - 20
    const value = 110 + Math.round(145 * rand())
    ctx.fillStyle = 'rgb(' + value + ',255,0)'
    ctx.beginPath()
    ctx.moveTo(x - 2.5, 512)
    ctx.quadraticCurveTo(mid - 2.5, 512 - h * 0.82, u, 512 - h)
    ctx.quadraticCurveTo(mid + 1.5, 512 - h * 0.80, x + 2.5, 512)
    ctx.fill()
    if (i % 9 === 0) line(u, 512 - h, u + 8, 494 - h, 4, 249)
  }
  return canvas
}

export const leafVertex = `
  varying vec2 leaf;
  varying float incidence;
  void shade () {
    leaf = uv;
    incidence = .26 + .74 * abs(dot(normal, lightDir));
  }`

export const leafFragment = `
  uniform sampler2D foliage;
  varying vec2 leaf;
  varying float incidence;
  void main () {
    vec4 texel = texture2D(foliage, leaf);
    if (leaf.x >= 0. && texel.g < (leaf.x > .5 ? .27 : .35)) discard;
    float light = leaf.x < 0. ? 1. : .31 + .89 * texel.r / max(.22, texel.g);
    vec3 pigment = tint * vec3(1.57, 1.58, .99);
    vec3 color = pigment * light * (skyLight + keyLight * incidence);
    gl_FragColor = vec4(mix(color, airColor, .43 * smoothstep(24.,156.,length(world))), 1.);
  }`
