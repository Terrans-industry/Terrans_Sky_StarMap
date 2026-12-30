import assert from 'node:assert/strict'
import { HOME_MODELS } from '../public/mount/home-models.js'
import { makeDemoMount } from '../public/mount/demo.js'
import { Box3, Vector3 } from '../public/mount/three.module.js'
for (const config of Object.values(HOME_MODELS)) {
  const model = makeDemoMount(config)
  const base = model.getObjectByName('Base')
  assert.ok(Math.abs(new Box3().setFromObject(base).min.y) < 1e-6)
  for (const key of ['polar', 'ra', 'dec']) {
    if (!config[key]) continue
    const joint = model.getObjectByName(config[key])
    assert.ok(joint)
    joint.rotateOnAxis(new Vector3(...config[key + 'Axis']), 0.6)
  }
  const tube = model.getObjectByName(config.dec)
  const origin = tube.localToWorld(tube.userData.demoAperture.clone())
  const rim = model.getObjectByName('Rim').getWorldPosition(new Vector3())
  assert.ok(origin.distanceTo(rim) < 1e-6)
}
console.log('Public demo joints and pointing origins OK.')
