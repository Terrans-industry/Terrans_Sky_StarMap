import * as THREE from './three.module.js'

// List optional files here only if you supply them locally. Paths are relative
// to this directory, matching home-models.js and landscape.js.
const assets = new Set([])
export const hasAsset = name => assets.has(name)

// Schematic joints for the public demo. No geometry is read from an actual mount.
export function makeDemoMount (config) {
  const root = new THREE.Group()
  const body = new THREE.MeshStandardMaterial({ color: 0xbfc4cc, roughness: 0.7 })
  const accent = new THREE.MeshStandardMaterial({ color: 0xb03442, roughness: 0.6 })
  function part (parent, name, geometry, material, height) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    mesh.position.y = height
    parent.add(mesh)
    return mesh
  }
  const base = part(root, 'Base', new THREE.CylinderGeometry(0.08, 0.20, 0.68, 16), body, 0.34)
  let joint = base
  if (config.polar) {
    joint = part(base, config.polar, new THREE.BoxGeometry(0.16, 0.09, 0.16), accent, 0.38)
  }
  const ra = part(joint, config.ra, new THREE.SphereGeometry(0.09, 16, 12), body, config.polar ? 0.11 : 0.40)
  const dec = part(ra, config.dec, new THREE.BoxGeometry(0.12, 0.12, 0.12), accent, 0.16)
  const barrel = part(dec, 'Tube', new THREE.CylinderGeometry(0.06, 0.06, 0.54, 20), body, 0)
  const lens = part(barrel, 'Rim', new THREE.CylinderGeometry(0.066, 0.066, 0.03, 20), accent, 0.27)
  const direction = config.decAxis[2] ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1)
  barrel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
  dec.userData.demoAperture = lens.position.clone().applyQuaternion(barrel.quaternion)
  return root
}
