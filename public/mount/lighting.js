import * as THREE from './three.module.js'

const RAD = Math.PI / 180
const smooth = (lo, hi, x) => THREE.MathUtils.smoothstep(x, lo, hi)

// Both the observer and the terrain use the same north. OBSERVED is [N,E,U].
function direction (stel, body, out) {
  const position = body?.getInfo('radec', stel.observer)
  if (position) {
    const [n, e, u] = stel.convertFrame(stel.observer, 'ICRF', 'OBSERVED', position)
    if (Number.isFinite(n + e + u) && Math.hypot(n, e, u) > 0) return out.set(e, u, -n).normalize()
  }
  return out.set(0, -1, 0)
}

function ridgeAltitude (profile, v) {
  if (!profile) return 0
  const a = (Math.atan2(v.x, -v.z) / (2 * Math.PI) + 1) * profile.length
  const i = Math.floor(a)
  return THREE.MathUtils.lerp(profile[i % profile.length], profile[(i + 1) % profile.length], a - i) / RAD
}

// Colour and exposure are for an adapted eye. The ephemerides, moon phase,
// local horizon and shadow projection stay independent of camera orientation.
export function createLighting (stel, renderer, scene) {
  const diffuse = new THREE.HemisphereLight()
  const key = new THREE.DirectionalLight()
  scene.add(diffuse, key)
  const sun = new THREE.Vector3()
  const moon = new THREE.Vector3()
  const daylight = new THREE.Vector3(0.59, 0.68, 0.82)
  const haze = new THREE.Vector3(0.69, 0.79, 0.92)
  const uniforms = {
    lightDir: { value: key.position },
    solarDir: { value: sun },
    skyLight: { value: new THREE.Vector3() },
    keyLight: { value: new THREE.Vector3() },
    peakLight: { value: new THREE.Vector3() },
    airColor: { value: new THREE.Vector3() },
    glowColor: { value: new THREE.Vector3() },
    airOpacity: { value: 0 }
  }
  let solarBody, lunarBody, previous
  function update (profile) {
    const { utc, longitude, latitude, elevation } = stel.observer
    const atmosphere = stel.core.atmosphere.visible
    // Use simulated time. Pausing, reversing and jumping in time all work.
    if (previous && Math.abs(utc - previous.utc) < 1 / 86400 &&
        longitude === previous.longitude && latitude === previous.latitude &&
        elevation === previous.elevation && atmosphere === previous.atmosphere &&
        profile === previous.profile) return
    previous = { utc, longitude, latitude, elevation, atmosphere, profile }
    if (!solarBody) solarBody = stel.getObj('NAME Sun')
    if (!lunarBody) lunarBody = stel.getObj('NAME Moon')
    direction(stel, solarBody, sun)
    direction(stel, lunarBody, moon)
    const phase = lunarBody?.getInfo('phase', stel.observer)
    const fraction = THREE.MathUtils.clamp(Number.isFinite(phase) ? phase : (1 - sun.dot(moon)) / 2, 0, 1)
    const solarAlt = Math.asin(THREE.MathUtils.clamp(sun.y, -1, 1)) / RAD
    const lunarAlt = Math.asin(THREE.MathUtils.clamp(moon.y, -1, 1)) / RAD
    const day = smooth(-10, 12, solarAlt)
    const twilight = smooth(-14, -2, solarAlt) * (1 - smooth(0, 18, solarAlt))
    const solar = solarAlt > 0
    const source = solar ? sun : moon
    const alt = solar ? solarAlt : lunarAlt
    const warm = 1 - smooth(0, 25, solarAlt)
    const moonlight = fraction ** 1.65 * (1 - smooth(-9, 0, solarAlt)) * smooth(0, 16, lunarAlt)
    const beam = solar ? smooth(0, 4, solarAlt) : moonlight
    const visible = smooth(-0.32, 0.32, alt - ridgeAltitude(profile, source))
    const local = beam * visible
    // Suppress the directional light at new moon and below the horizon. A
    // faint diffuse component keeps the legs and contact points readable.
    key.position.copy(source)
    if (solar) key.color.setRGB(1, 0.94 - 0.55 * warm, 0.82 - 0.69 * warm)
    else key.color.setRGB(0.56, 0.74, 1)
    key.intensity = local * (solar ? 3.3 : 2.35)
    diffuse.color.setRGB(0.46 + 0.29 * day, 0.64 + 0.22 * day, 1)
    diffuse.groundColor.setRGB(0.17 + 0.29 * day, 0.2 + 0.22 * day, 0.25 + 0.09 * day)
    diffuse.intensity = 0.83 + 0.58 * day + 0.31 * moonlight
    renderer.toneMappingExposure = 0.155 + 0.115 * moonlight + 0.49 * day + 0.072 * twilight

    // Terrain shaders write display RGB into the existing sky buffer.
    uniforms.skyLight.value.set(0.212, 0.276, 0.41)
      .addScalar(0.085 * moonlight)
      .lerp(daylight, day)
    const direct = uniforms.peakLight.value
    if (solar) direct.set(1.01, 0.91 - 0.48 * warm, 0.76 - 0.57 * warm)
    else direct.set(0.31, 0.39, 0.55)
    direct.multiplyScalar(beam)
    uniforms.keyLight.value.copy(direct).multiplyScalar(visible)
    uniforms.airColor.value.set(0.105, 0.16, 0.255)
      .addScalar(0.07 * moonlight)
      .lerp(haze, day)
    uniforms.glowColor.value.set(0.72, 0.265, 0.065).multiplyScalar(twilight)
    // The engine already supplies daytime sky scattering when enabled.
    uniforms.airOpacity.value = (1 - day) * (atmosphere ? 0.57 : 0.85)
  }
  return {
    uniforms,
    update,
    get castsShadow () { return key.intensity > 0.001 },
    dispose () {
      if (solarBody) solarBody.destroy()
      if (lunarBody) lunarBody.destroy()
    }
  }
}
