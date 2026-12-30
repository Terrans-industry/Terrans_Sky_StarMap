const fs = require('node:fs')
const path = require('node:path')
const buildTarget = process.env.BUILD_TARGET || 'pc'
const buildScene = process.env.BUILD_SCENE || 'classic'
if (!['classic', 'orbit'].includes(buildScene)) throw new Error('BUILD_SCENE must be classic or orbit')
const orbit = buildScene === 'orbit'
if (process.env.NODE_ENV === 'production') require('./tools/check-fonts.cjs')()

const western = require('./public/skydata/skycultures/western/index.json')
const westernConstellationNames = Object.fromEntries(western.constellations.map(({ common_name: name }) => [name.english, name.native]))

module.exports = {
  runtimeCompiler: true,
  publicPath: process.env.CDN_ENV ? process.env.CDN_ENV : '/',
  outputDir: (buildTarget === 'mobile' ? 'skydata_mobile' : 'skydata_pc') + (orbit ? '_orbit' : ''),

  chainWebpack: config => {
    if (orbit) {
      config.module.rule('stellar-frame')
        .test(/stellarium-web-engine\.js$/)
        .enforce('pre')
        .use('frame-hook').loader(require.resolve('./tools/engine-frame-loader.cjs'))
    }

    // Inject BUILD_TARGET into client code
    config.plugin('define').tap(args => {
      args[0]['process.env'].BUILD_TARGET = JSON.stringify(buildTarget)
      args[0]['process.env'].BUILD_SCENE = JSON.stringify(buildScene)
      args[0]['process.env'].WESTERN_CONSTELLATION_NAMES = JSON.stringify(westernConstellationNames)
      // Use only the optional surveys installed in this checkout.
      args[0]['process.env'].OPTIONAL_SURVEYS = JSON.stringify(['dss/v1', 'surveys/sso/mercury', 'surveys/sso/venus', 'surveys/sso/mars', 'surveys/sso/jupiter', 'surveys/sso/saturn'].filter(dir => fs.existsSync(path.join(__dirname, 'public/skydata', dir))))
      return args
    })
    // workaround taken from webpack/webpack#6642
    config.output
      .globalObject('this')
    // Tell that our main wasm file needs to be loaded by file loader
    config.module
      .rule('mainwasm')
      .test(/stellarium-web-engine\.wasm$/)
      .type('javascript/auto')
      .use('file-loader')
        .loader('file-loader')
        .options({name: '[name].[hash:8].[ext]', outputPath: 'js'})
        .end()
    config.plugin('copy')
      .tap(([pathConfigs]) => {
        pathConfigs[0].force = true
        pathConfigs[0].ignore.push(orbit ? 'skydata/landscapes/guereins/**' : 'mount/**')
        return [pathConfigs]
       })
  },

  pluginOptions: {
    i18n: {
      locale: 'en',
      fallbackLocale: 'en',
      localeDir: 'locales',
      enableInSFC: true
    }
  }
}
