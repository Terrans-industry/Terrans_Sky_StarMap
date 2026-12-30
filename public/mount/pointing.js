import * as THREE from './three.module.js'
import { radialDepth } from './projection.js'

// Centre of the front rim measured in the moving DEC / Altitude node's
// own coordinates. EQ5 uses centimetres, the other GLBs use metres.
const aperture = {
  EQ5: new THREE.Vector3(24.604, 9.9815, 0.0659),
  HARMONIC: new THREE.Vector3(0, 0.121, -0.2615),
  ALTAZ: new THREE.Vector3(0.132, 0, -0.2615),
  DOB: new THREE.Vector3(0, 0, -0.568)
}

function project (camera, point, x, y, z) {
  const distance = Math.hypot(x, y, z)
  const w = (distance - z) / 2
  // Match the existing overlay guard at the stereographic antipode.
  if (!(w > 0 && w >= distance * 0.001)) return false
  const scale = camera.projectionMatrix.elements[5] / w
  point.set(x * scale / camera.aspect, y * scale)
  return true
}

export function createPointingLine (stel) {
  const from = new THREE.Vector2()
  const to = new THREE.Vector2()
  const lens = new THREE.Vector3()
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    uniforms: {
      start: { value: from },
      end: { value: to },
      apertureDistance: { value: 0 },
      viewport: { value: new THREE.Vector2() }
    },
    vertexShader: `
      uniform vec2 start, end, viewport;
      uniform float apertureDistance;
      varying float edge;
      void main () {
        vec2 d = normalize((end - start) * viewport);
        edge = position.y * 2.;
        float t = position.x + .5;
        vec2 point = mix(start, end, t);
        point += vec2(-d.y, d.x) * edge * 8. / viewport;
        // Keep the screen-space centreline straight. Interpolate reciprocal
        // distance from the front rim to the sky, then use the rig's depth.
        float radial = apertureDistance / max(.0001, 1. - t);
        gl_Position = vec4(point, ${radialDepth}, 1.);
      }`,
    fragmentShader: `
      varying float edge;
      void main () {
        float x = abs(edge);
        float core = 1. - smoothstep(.06, .24, x);
        float halo = .23 * (1. - smoothstep(.0, 1., x));
        gl_FragColor = vec4(.04, 1., .34, .66 * core + halo);
      }`
  })
  // Sample the nonlinear depth along the strip, including its soft edges.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 32, 1), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 100
  mesh.visible = false
  let vega

  function update (camera, id, tube, target) {
    mesh.visible = false
    if (!target || !target.visible) return
    const { ra, dec } = target
    let view
    if (Number.isFinite(ra) && Number.isFinite(dec)) {
      // Identical JNOW pointing to the scope circle and the actual camera frame.
      const pos = stel.s2c(ra * Math.PI / 180, dec * Math.PI / 180)
      view = stel.convertFrame(stel.observer, 'JNOW', 'VIEW', pos)
    } else if (target.demo) {
      // A standalone test page can demonstrate the line without hardware.
      const selected = stel.core.selection
      if (!selected && !vega) vega = stel.getObj('HIP 91262')
      const pos = (selected || vega)?.getInfo('radec')
      if (!pos) return
      if (stel.core.landscapes.visible && stel.convertFrame(stel.observer, 'ICRF', 'OBSERVED', pos)[2] < 0) return
      view = stel.convertFrame(stel.observer, 'ICRF', 'VIEW', pos)
    } else return

    // Project the lens from its GLB transform, never extrapolate its direction.
    tube.localToWorld(lens.copy(tube.userData.demoAperture || aperture[id])).applyMatrix4(camera.matrixWorldInverse)
    if (!project(camera, from, lens.x, lens.y, lens.z) || Math.abs(from.x) > 1 || Math.abs(from.y) > 1) return
    if (!project(camera, to, view[0], view[1], view[2]) || from.distanceToSquared(to) < 1e-12) return
    material.uniforms.apertureDistance.value = lens.length()
    material.uniforms.viewport.value.set(stel.canvas.clientWidth, stel.canvas.clientHeight)
    mesh.visible = true
  }
  return { mesh, update }
}
