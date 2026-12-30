// Node 22+. Test the actual light controller and renderer directions without a GPU.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import * as THREE from '../public/mount/three.module.js'
import { createLighting } from '../public/mount/lighting.js'

const rig = new THREE.Scene()
const renderer = {}
const observer = { utc: 61041, longitude: 0, latitude: 0, elevation: 0 }
const data = { 'NAME Sun': [0, 1, 1], 'NAME Moon': [-1, 0, 1] }
let phase = 1
let samples = 0
let releases = 0
const sky = {
  observer,
  core: { atmosphere: { visible: true } },
  getObj (id) {
    return {
      getInfo (name) { return name === 'phase' ? phase : data[id] },
      destroy () { releases++ }
    }
  },
  convertFrame (obs, from, to, v) {
    assert.equal(obs, observer)
    assert.equal(from, 'ICRF')
    assert.equal(to, 'OBSERVED')
    samples++
    return v
  }
}
const light = createLighting(sky, renderer, rig)
const source = rig.children.find(child => child.isDirectionalLight)
const { keyLight, lightDir } = light.uniforms
light.update()
assert.ok(light.castsShadow && keyLight.value.length() > 0)
assert.equal(source.position, lightDir.value)
assert.ok(source.position.x > 0 && source.position.y > 0 && source.position.z === 0)
const daylight = renderer.toneMappingExposure
observer.yaw = 1
light.update()
assert.equal(samples, 2, 'orbiting a paused chart does not resample the ephemeris')

observer.longitude += 1
data['NAME Sun'] = [0, -1, 0.12]
light.update()
assert.ok(source.position.x < 0 && source.position.y > 0)
const profile = new Float32Array(1440)
profile[1080] = 0.2 // a ridge due west
light.update(profile)
assert.ok(!light.castsShadow && keyLight.value.length() === 0)
light.update(null)
assert.ok(light.castsShadow)

observer.utc += 0.5
data['NAME Sun'] = [1, 0, -1]
light.update()
assert.ok(source.position.z > 0 && light.castsShadow)
assert.ok(renderer.toneMappingExposure < daylight)
const fullMoon = keyLight.value.length()
observer.utc -= 1
phase = 0.5
light.update()
assert.ok(keyLight.value.length() > 0 && keyLight.value.length() < fullMoon)
observer.utc += 2
phase = 0
light.update()
assert.ok(!light.castsShadow && keyLight.value.length() === 0)
observer.latitude = 0.6
phase = 1
data['NAME Moon'] = [1, 1, -1]
light.update()
assert.ok(!light.castsShadow && keyLight.value.length() === 0)
light.dispose()
assert.equal(releases, 2)
const terrain = new URL('../public/mount/alpine/teton.bin', import.meta.url)
if (existsSync(terrain)) {
  const mesh = readFileSync(terrain)
  assert.equal(mesh.toString('ascii', 0, 4), 'TET2')
  for (let i = 0; i < 1440; i++) {
    const height = mesh.readFloatLE(4 + 4 * i)
    assert.ok(height >= 0 && height < Math.PI / 2)
  }
} else console.log('Optional Teton mesh absent, skipping mesh format check.')
console.log('Lighting, ephemeris cache, phase, horizon and disposal OK.')
