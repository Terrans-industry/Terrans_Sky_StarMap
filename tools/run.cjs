const { spawnSync } = require('node:child_process')
const [command, target, scene, ...args] = process.argv.slice(2)
const cli = require.resolve('@vue/cli-service/bin/vue-cli-service.js')
// Webpack 4 uses MD4 internally. Limit legacy OpenSSL support to its process.
const result = spawnSync(process.execPath, ['--openssl-legacy-provider', cli, command, ...args], {
  stdio: 'inherit',
  env: {
    VUE_APP_EXTRA_HEAD_CONTENT: '',
    VUE_APP_NOCTUASKY_API_SERVER: 'https://api.noctuasky.com',
    ...process.env,
    BUILD_TARGET: target,
    BUILD_SCENE: scene
  }
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
