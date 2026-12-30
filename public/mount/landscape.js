import { hasAsset } from './demo.js'
import * as THREE from './three.module.js'
import { skyProjection } from './projection.js'
import { foliageAtlas, leafVertex, leafFragment } from './foliage.js'
import { populateMeadow } from './meadow.js'

const asset = name => new URL('./alpine/' + name, import.meta.url).href

// Shaders output display colours directly, just like the existing sky buffer.
function terrainMesh (geometry, vertex, fragment, uniforms = {}) {
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 world;
      varying vec3 tint;
      uniform vec3 lightDir;
      attribute vec3 tone;
      ${vertex}
      void main () {
        world = position;
        tint = tone;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
        ${skyProjection}
        shade();
      }`,
    fragmentShader: `
      varying vec3 world;
      varying vec3 tint;
      uniform vec3 lightDir, skyLight, keyLight, peakLight, airColor;
      ${fragment}`
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  return mesh
}

// A low, translucent band of air above the ridge. The stars, Milky Way and
// all of their directions remain in the original sky render.
function horizon (uniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 plane;
      void main () {
        gl_Position = vec4(position.xy, 1., 1.);
        plane = position.xy / (2. * vec2(projectionMatrix[0][0], projectionMatrix[1][1]));
      }`,
    fragmentShader: `
      varying vec2 plane;
      uniform vec3 solarDir, airColor, glowColor;
      uniform float airOpacity;
      void main () {
        vec3 ray = normalize(vec3(2. * plane, dot(plane, plane) - 1.) * mat3(viewMatrix));
        float alt = max(0., ray.y);
        float haze = exp(-6.8 * alt) * (1. - smoothstep(.28, .62, alt));
        float glow = pow(max(0., dot(ray, solarDir)), 5.);
        gl_FragColor = vec4(airColor * 1.6 + glowColor * glow, haze * airOpacity);
      }`
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -3
  return mesh
}

// Each sector uses 16-bit indices, including on WebGL 1. There is no DEM
// decoding, web tile service or geometry rebuilding during a drag.
function mountainSectors (buffer, uniforms) {
  const data = new DataView(buffer)
  if (data.getUint32(0) !== 0x54455432) throw new Error('Invalid Teton mesh')
  const skyline = new Float32Array(buffer, 4, 1440)
  let offset = 4 + skyline.byteLength
  const meshes = []
  while (offset < buffer.byteLength) {
    const n = data.getUint32(offset, true)
    const size = data.getUint32(offset + 4, true)
    offset += 8
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Int16Array(buffer, offset, n * 3), 3))
    offset += n * 6
    geometry.setAttribute('slope', new THREE.BufferAttribute(new Uint8Array(buffer, offset, n * 4), 4, true))
    offset += n * 4
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, offset, size), 1))
    offset += size * 2
    const mesh = terrainMesh(geometry, `
      attribute vec4 slope;
      varying vec4 hill;
      void shade () { hill = slope; }`, `
      uniform sampler2D cliff;
      varying vec4 hill;
      void main () {
        vec2 uv = vec2(world.x + .51 * world.z, world.y - .33 * world.z) / 510.;
        float detail = texture2D(cliff, uv).r - .37;
        float cracks = texture2D(cliff, uv * 3.5).g - .26;
        float frost = smoothstep(555., 1390., world.y + 500.*detail + 330.*cracks);
        float snow = smoothstep(.56,.91, hill.r + .49*detail + .48*cracks) * frost;
        vec3 norm = normalize(vec3(hill.b * 2. - 1., hill.r, hill.a * 2. - 1.));
        float direct = max(0., dot(norm, lightDir));
        float high = smoothstep(20., 1580., world.y);
        vec3 rock = mix(vec3(.117,.151,.178),vec3(.332,.343,.371),high);
        rock *= (1. + .91*detail + .69*cracks);
        vec3 ridge = mix(rock, vec3(.78,.804,.837), snow) *
          (skyLight * (.48 + hill.g*.66) + peakLight * direct * (.51 + hill.g*.41));
        float air = .19 + .46 * exp(-max(0.,world.y)/370.);
        air *= min(1.,length(world)*.00009);
        gl_FragColor = vec4(mix(ridge, airColor, air), 1.);
      }`, uniforms)
    geometry.computeBoundingSphere()
    meshes.push(mesh)
  }
  return { meshes, skyline }
}

const groundShader = `
  uniform sampler2D path, meadow, bumps;
  uniform sampler2D silhouette, nature;
  uniform mat4 lightView, natureView;
  uniform vec2 feet[3];
  uniform bool rigVisible;
  varying vec3 n;
  void main () {
    float r = length(world.xz);
    vec2 uv = world.xz / vec2(1.94,-1.94);
    vec3 stone = texture2D(path,uv).rgb;
    vec3 grass = texture2D(meadow, world.xz/8.65 + .23).rgb;
    vec3 macro = texture2D(meadow, world.xz/34. + .71).rgb;
    vec2 slope = texture2D(bumps,uv).xy * 2. - 1.;
    float blend = smoothstep(.7,3.2,r + 1.87*(grass.g - .37) + .37*sin(world.x*3.8+world.z));
    vec3 norm = normalize(n + vec3(slope.x,0.,-slope.y)*(.85 - blend*.49));
    float direct = max(0.,dot(norm,lightDir));
    vec3 gravel = (stone * vec3(.857,.855,.86) + .03) * (1.17 - r*.094);
    vec3 field = vec3(.813,.814,.637) * (grass.g*.74 + macro.g*.26) + vec3(.049,.061,.037);
    field *= (.66 + macro.g) * (.72 + .57*stone.g);
    if (r < 32.) {
      vec2 t = (natureView * vec4(world,1.)).xy * .5 + .5;
      direct *= 1. - texture2D(nature,t,.6).a * (1. - smoothstep(19.,32.,r));
    }
    if (rigVisible && r < 10.) {
      vec2 p = (lightView * vec4(world,1.)).xy * .5 + .5;
      direct *= 1. - texture2D(silhouette,p,1.25).a * (1. - smoothstep(6.,10.,r));
    }
    vec3 base = mix(gravel, field, blend) * tint.r *
      (skyLight * (.83 + .17*norm.y) + keyLight * direct);
    if (rigVisible && r < 1.) {
      float contact = .26 * max(0., 1. - 2.4*r);
      for (int i = 0; i < 3; i++) {
        vec2 d = world.xz - feet[i];
        contact += .83 * exp(-dot(d,d) * 593.);
      }
      base *= 1. - min(.89, contact);
    }
    float distanceFog = smoothstep(7.,154., r);
    gl_FragColor = vec4(mix(base,airColor*.72,distanceFog), 1.);
  }`

const rockShader = `
  uniform sampler2D cliff;
  varying vec3 n;
  void main () {
    vec3 norm = normalize(n);
    vec3 p = world * 1.91;
    vec3 weight = norm*norm;
    float tex = dot(weight, vec3(texture2D(cliff,p.zy).r,
      texture2D(cliff,p.xz).r,texture2D(cliff,p.xy).r));
    vec3 light = skyLight * (.62 + .34*norm.y) + keyLight * max(0.,dot(norm,lightDir));
    vec3 stone = vec3(.91,.866,.821) * (.075 + tex) * light * tint;
    stone *= .71 + .71*texture2D(cliff, p.xz*.23 + p.y*.53).r;
    stone += skyLight * .063;
    gl_FragColor = vec4(stone,1.);
  }`

const normals = `
  varying vec3 n;
  void shade () { n = normal; }`

function solidTexture (name) {
  const rgb = name.includes('nor_gl') ? [128, 128, 255] : [132, 132, 132]
  const map = new THREE.DataTexture(new Uint8Array([...rgb, 255]), 1, 1)
  map.needsUpdate = true
  return map
}

export function createLandscape (uniforms) {
  const group = new THREE.Group()
  const loader = new THREE.TextureLoader()
  const textures = []
  let disposed = false
  const terrain = new THREE.Group()
  group.add(terrain, horizon(uniforms))
  const loadTexture = (file, filter = 2) => {
    const map = hasAsset('./alpine/' + file)
      ? loader.load(asset(file), undefined, undefined,
          () => console.warn('Missing landscape material', file))
      : solidTexture(file)
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.anisotropy = filter
    textures.push(map)
    return map
  }
  const cliff = loadTexture('rock_face_diff_1k.jpg')
  const shadowMap = (radius, size) => ({
    target: new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter
    }),
    camera: new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0.1, 130),
    matrix: new THREE.Matrix4(),
    direction: new THREE.Vector3()
  })
  const rigShadow = shadowMap(1.8, 512)
  const fieldShadow = shadowMap(34, 1024)
  const field = new THREE.Scene()
  const flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthTest: false })
  const feet = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()]
  const maps = {
    ...uniforms,
    silhouette: { value: rigShadow.target.texture },
    lightView: { value: rigShadow.matrix },
    nature: { value: fieldShadow.target.texture },
    natureView: { value: fieldShadow.matrix },
    feet: { value: feet },
    rigVisible: { value: false },
    cliff: { value: cliff },
    path: { value: loadTexture('grass_path_2_diff_2k.jpg', 8) },
    bumps: { value: loadTexture('grass_path_2_nor_gl_1k.jpg', 4) },
    meadow: { value: loadTexture('rocky_terrain_02_diff_1k.jpg', 4) }
  }
  const { ground, stones, plants } = populateMeadow()
  terrain.add(terrainMesh(ground, normals, groundShader, maps))
  terrain.add(terrainMesh(stones, normals, rockShader, maps))
  field.add(new THREE.Mesh(stones, flat))
  const foliage = new THREE.CanvasTexture(foliageAtlas())
  textures.push(foliage)
  const needles = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, depthTest: false, alphaMap: foliage, alphaTest: 0.35
  })
  const leaves = { ...uniforms, foliage: { value: foliage } }
  for (const plant of plants) {
    terrain.add(terrainMesh(plant, leafVertex, leafFragment, leaves))
    if (plant.userData.castShadow) field.add(new THREE.Mesh(plant, needles))
  }
  const file = new THREE.FileLoader()
  file.setResponseType('arraybuffer')
  if (hasAsset('./alpine/teton.bin')) file.load(asset('teton.bin'), buffer => {
    if (disposed) return
    const { meshes, skyline } = mountainSectors(buffer, maps)
    terrain.add(...meshes)
    group.userData.skyline = skyline
  }, undefined, () => console.warn('Mountain mesh unavailable'))
  const direction = new THREE.Vector3()
  const toCentre = new THREE.Vector3()
  group.userData.setRigVisible = visible => { maps.rigVisible.value = visible }
  group.userData.setFeet = contacts => {
    for (let i = 0; i < feet.length; i++) feet[i].copy(contacts[i])
  }
  // Project the equipment and the much larger field at separate resolutions.
  // A camera orbit changes neither map. Motor motion only invalidates the rig.
  group.userData.invalidateRig = () => rigShadow.direction.setScalar(0)
  group.userData.invalidateShadows = () => {
    group.userData.invalidateRig()
    fieldShadow.direction.setScalar(0)
  }
  const cast = (renderer, scene, map, tolerance) => {
    const source = uniforms.lightDir.value
    if (source.distanceToSquared(map.direction) < tolerance * tolerance) return
    const camera = map.camera
    camera.position.copy(source).multiplyScalar(65)
    camera.up.set(0, 0, -1)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    map.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    renderer.setRenderTarget(map.target)
    renderer.setClearColor(0, 0)
    renderer.clear(true, false, false)
    renderer.render(scene, camera)
    map.direction.copy(source)
  }
  group.userData.castShadow = (renderer, scene) => {
    group.visible = false
    scene.overrideMaterial = flat
    try {
      if (maps.rigVisible.value) cast(renderer, scene, rigShadow, 0.00065)
      cast(renderer, field, fieldShadow, 0.002)
    } finally {
      renderer.setRenderTarget(null)
      scene.overrideMaterial = null
      group.visible = true
    }
  }
  group.userData.update = camera => {
    // A normal perspective frustum is too narrow for the panoramic projection.
    camera.getWorldDirection(direction)
    const f = camera.projectionMatrix.elements
    const halfAngle = 2 * Math.atan(0.5 * Math.hypot(1 / f[0], 1 / f[5]))
    for (const mesh of terrain.children) {
      const { center, radius } = mesh.geometry.boundingSphere
      toCentre.subVectors(center, camera.position)
      const distance = toCentre.length()
      mesh.visible = distance <= radius || direction.dot(toCentre) >=
        distance * Math.cos(Math.min(Math.PI, halfAngle + Math.asin(radius / distance)))
    }
  }
  group.userData.dispose = () => {
    disposed = true
    rigShadow.target.dispose()
    fieldShadow.target.dispose()
    needles.dispose()
    flat.dispose()
    for (const map of textures) map.dispose()
  }
  return group
}
