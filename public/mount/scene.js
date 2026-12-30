import { makeDemoMount, hasAsset } from './demo.js'
import * as THREE from './three.module.js'
import { GLTFLoader } from './addons/loaders/GLTFLoader.js'
import { configureEquipmentRenderer } from './equipment-renderer.js'
import { HOME_MODELS, homeModelAngles } from './home-models.js'
import { bindHorizonDrag } from './walk.js'
import { createLandscape } from './landscape.js'
import { createLighting } from './lighting.js'
import { matchSkyProjection } from './projection.js'
import { createPointingLine } from './pointing.js'

const RAD = Math.PI / 180
// The pivot is on the ground. Aim above it to keep the original sky framing.
const PIVOT_DROP = 45 * RAD
const ORBIT_RADIUS = 1.6
const EYE_HEIGHT = 1.6

function groundContacts (base) {
  const points = []
  const v = new THREE.Vector3()
  base.traverse(child => {
    if (!child.isMesh) return
    const positions = child.geometry.attributes.position
    for (let i = 0; i < positions.count; i++) {
      v.fromBufferAttribute(positions, i).applyMatrix4(child.matrixWorld)
      if (v.y > 0.006) continue
      const group = points.find(p => Math.hypot(p.x / p.n - v.x, p.z / p.n - v.z) < 0.09)
      if (group) {
        group.x += v.x
        group.z += v.z
        group.n++
      } else points.push({ x: v.x, z: v.z, n: 1 })
    }
  })
  return points.length === 3
    ? points.map(p => new THREE.Vector2(p.x / p.n, p.z / p.n))
    : [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()]
}

function disposeMeshes (root) {
  const resources = new Set()
  root.traverse(child => {
    if (child.geometry) resources.add(child.geometry)
    for (const m of [child.material].flat()) {
      if (!m) continue
      resources.add(m)
      for (const v of Object.values(m)) if (v?.isTexture) resources.add(v)
    }
  })
  for (const resource of resources) resource.dispose()
}

export function createMountScene (stel, onError, getPointing) {
  const canvas = stel.canvas
  const gl = stel.GL.currentContext.GLctx
  if (!gl || gl.canvas !== canvas || !gl.getContextAttributes().depth) {
    throw new Error('Stellarium WebGL depth buffer unavailable')
  }
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl })
  const scene = new THREE.Scene()
  configureEquipmentRenderer(renderer, scene)
  renderer.autoClear = false
  restoreSkyState()
  const lighting = createLighting(stel, renderer, scene)

  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 30000)
  const ground = createLandscape(lighting.uniforms)
  const beam = createPointingLine(stel)
  scene.add(ground, beam.mesh)
  const loader = new GLTFLoader()
  const { core, observer: sky } = stel
  const right = new THREE.Vector3()
  const up = new THREE.Vector3()
  const back = new THREE.Vector3()
  const basis = new THREE.Matrix4()
  const previous = {}
  let request = 0
  let rig
  let unbind = null
  const invalidateShadow = ground.userData.invalidateShadows
  canvas.addEventListener('webglcontextrestored', invalidateShadow)
  let disposed = false
  let pose = { polar: 31.4, ra: 0, dec: 0, altitude: 35, azimuth: 0 }

  function restoreSkyState () {
    renderer.resetState()
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL)
    gl.clearColor(0, 0, 0, 1)
    gl.depthFunc(gl.LEQUAL)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  function skyAxis (axis, out) {
    // OBSERVED is [north, east, up]. The model uses +X east, +Y up, -Z north.
    const [n, e, u] = stel.convertFrame(sky, 'VIEW', 'OBSERVED', axis)
    return out.set(e, u, -n).normalize()
  }

  // Yaw and pitch move the eye on a sphere about the tripod footprint. The
  // camera uses the exact sky orientation, with the pivot below the centre.
  // Beyond ground level or overhead, allow the observer to look past the rig.
  function readSkyCamera () {
    const { yaw, pitch, roll } = sky
    const fov = core.fov
    const aspect = gl.drawingBufferWidth / gl.drawingBufferHeight
    if (fov !== previous.fov || aspect !== previous.aspect) {
      const t = Math.tan(fov / 4) / Math.min(1, aspect)
      camera.fov = 2 * Math.atan(2 * t) / RAD
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      previous.fov = fov
      previous.aspect = aspect
    }
    if (yaw === previous.yaw && pitch === previous.pitch && roll === previous.roll) return
    skyAxis([1, 0, 0], right)
    skyAxis([0, 1, 0], up)
    skyAxis([0, 0, 1], back)
    camera.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, back))
    if (rig?.model.visible) positionOnOrbit(yaw, pitch)
    else camera.position.set(0, EYE_HEIGHT, 0)
    camera.updateMatrixWorld()
    Object.assign(previous, { yaw, pitch, roll })
  }

  function positionOnOrbit (yaw, pitch) {
    // Ease into the overhead view. A fixed offset all the way down would
    // push the tube outside the frame when the eye passes above the tripod.
    const below = THREE.MathUtils.clamp(-pitch / (Math.PI / 2), 0, 1)
    const elevation = pitch > 30 * RAD
      ? (6 + 9 * Math.exp((30 - pitch / RAD) / 9)) * RAD
      : PIVOT_DROP - pitch - PIVOT_DROP * below * below
    camera.position.setFromSphericalCoords(ORBIT_RADIUS, Math.PI / 2 - elevation, -yaw)
  }

  // Called by Stellarium between _core_render and the frame swap. Reuse the
  // sky color buffer. Local geometry is at finite distance with its own depth.
  function draw () {
    if (gl.isContextLost() || !gl.drawingBufferHeight || !gl.drawingBufferWidth) return
    try {
      readSkyCamera()
      renderer.resetState()
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      renderer.clearDepth()
      ground.visible = core.landscapes.visible
      lighting.update(ground.visible ? ground.userData.skyline : null)
      if (ground.visible) {
        beam.mesh.visible = false
        if (lighting.castsShadow) ground.userData.castShadow(renderer, scene)
        ground.userData.update(camera)
      }
      if (rig?.model.visible) beam.update(camera, rig.id, rig.tube, getPointing())
      renderer.render(scene, camera)
    } catch (error) {
      stel.renderLocalScene = null
      unbind?.()
      onError(error)
    } finally {
      restoreSkyState()
    }
  }

  function setPose (next) {
    pose = next
    if (!rig?.model.visible) return
    ground.userData.invalidateRig()
    const angles = homeModelAngles(rig.id, pose.polar, pose.ra, pose.dec, pose.altitude, pose.azimuth)
    for (const { key, node, start, axis } of rig.axes) {
      node.quaternion.copy(start)
      node.rotateOnAxis(axis, angles[key] * RAD)
    }
  }

  function setVisible (visible) {
    // The sky direction and FOV are shared. Only the local eye position changes.
    previous.yaw = undefined
    ground.userData.setRigVisible(visible)
    if (rig) rig.model.visible = visible
    if (visible) {
      if (!unbind) unbind = bindHorizonDrag(stel)
      setPose(pose)
    } else {
      beam.mesh.visible = false
      // Also cancel any remaining orbit motion and give gestures back to the engine.
      unbind?.()
      unbind = null
    }
  }

  async function load (id, visible = true) {
    if (!Object.prototype.hasOwnProperty.call(HOME_MODELS, id)) throw new Error('Unknown mount')
    const serial = ++request
    // Hiding cancels pending loads. Keep the current rig for an instant return.
    if (!visible || rig?.id === id) {
      setVisible(visible)
      return true
    }
    const config = HOME_MODELS[id]
    const model = hasAsset(config.path)
      ? (await loader.loadAsync(new URL(config.path, import.meta.url).href)).scene
      : makeDemoMount(config)
    if (disposed || serial !== request) { disposeMeshes(model); return false }
    const axes = []
    for (const key of ['polar', 'ra', 'dec']) {
      if (!config[key]) continue
      const node = model.getObjectByName(config[key])
      if (!node) {
        disposeMeshes(model)
        throw new Error('Missing joint ' + config[key])
      }
      axes.push({ key, node, axis: new THREE.Vector3(...config[key + 'Axis']), start: node.quaternion.clone() })
    }
    model.traverse(obj => {
      if (obj.isMesh) {
        obj.frustumCulled = false
        for (const m of [obj.material].flat()) m.onBeforeCompile = matchSkyProjection
      }
    })
    // The fixed base is the reference, never the changing bounds of the tube.
    const base = model.getObjectByName('Base')
    const origin = base.getWorldPosition(new THREE.Vector3())
    const floor = new THREE.Box3().setFromObject(base, true).min.y
    model.position.set(-origin.x, -floor, -origin.z)
    model.updateMatrixWorld(true)
    // Use the centroid of the three ground contacts, or the ground projection
    // of the base axis for a circular rocker box.
    const contacts = groundContacts(base)
    const pivot = new THREE.Vector2()
    for (const foot of contacts) pivot.addScaledVector(foot, 1 / 3)
    model.position.x -= pivot.x
    model.position.z -= pivot.y
    ground.userData.setFeet(contacts.map(foot => foot.sub(pivot)))
    if (rig) {
      scene.remove(rig.model)
      disposeMeshes(rig.model)
    }
    rig = { id, model, axes, tube: model.getObjectByName(config.dec) }
    scene.add(model)
    setVisible(true)
    return true
  }

  stel.renderLocalScene = draw
  return {
    load,
    setPose,
    dispose () {
      disposed = true
      canvas.removeEventListener('webglcontextrestored', invalidateShadow)
      unbind?.()
      request++
      if (stel.renderLocalScene === draw) stel.renderLocalScene = null
      ground.userData.dispose()
      lighting.dispose()
      disposeMeshes(scene)
      if (scene.userData.equipmentEnvironment) scene.userData.equipmentEnvironment.dispose()
      restoreSkyState()
      renderer.dispose()
    }
  }
}
