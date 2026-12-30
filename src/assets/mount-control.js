import swh from '@/assets/sw_helpers.js'

// Keep the local equipment independent of sky selection and observation mode.
const models = ['EQ5', 'HARMONIC', 'ALTAZ', 'DOB']
const wrap = a => ((a + 180) % 360 + 360) % 360 - 180

export default {
  data () {
    return {
      mount: {
        id: 'EQ5',
        error: false,
        visible: true,
        line: true,
        demo: false,
        // Start oblique to the north view so the optical tube is visible.
        pose: { polar: 0, ra: -25, dec: -48, altitude: 35, azimuth: 0 }
      }
    }
  },
  watch: {
    '$store.state.stel.observer.latitude' (latitude) {
      if (!this._hasMountPolar && Number.isFinite(latitude)) this.mount.pose.polar = latitude * 180 / Math.PI
    },
    'mount.pose': {
      deep: true,
      handler (pose) { if (this._mountScene) this._mountScene.setPose(pose) }
    }
  },
  beforeDestroy () {
    this._mountClosed = true
    if (this._mountScene) this._mountScene.dispose()
    if (window.setMountAngles === this.setMountAngles) delete window.setMountAngles
    if (window.setHomeModel === this.setHomeModel) delete window.setHomeModel
    if (window.setMountVisible === this.setMountVisible) delete window.setMountVisible
  },
  methods: {
    // Solid terrain covers the engine's horizon lettering. Restore it at
    // altitude zero, independently of the apparent height of the ridgeline.
    drawTerrainCardinals: function (canvas, ctx, dpr) {
      const project = this.createOverlayProjection(canvas)
      const names = this.language === 'zh' && swh.fontsReady ? '北东南西' : 'NESW'
      ctx.save()
      ctx.font = `bold ${15 * dpr}px Roboto, "Stellarium CJK", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillStyle = '#dc9292'
      ctx.shadowColor = '#000'
      ctx.shadowBlur = 4 * dpr
      for (let i = 0; i < 4; i++) {
        const direction = this.$stel.s2c(i * Math.PI / 2, 0)
        const p = project(this.$stel.convertFrame(this.$stel.observer, 'OBSERVED', 'VIEW', direction))
        if (!p || p.x < 0 || p.y < 0 || p.x > canvas.width || p.y > canvas.height) continue
        ctx.beginPath()
        ctx.arc(p.x, p.y, 1.9 * dpr, 0, 2 * Math.PI)
        ctx.fill()
        ctx.fillText(names[i], p.x, p.y + 6 * dpr)
      }
      ctx.restore()
    },
    handleMountCommand ({ command, polar, ra, dec, altitude, azimuth, model, visible }) {
      if (command === 'setMountAngles') this.setMountAngles(polar, ra, dec, altitude, azimuth)
      else if (command === 'setHomeModel') this.setHomeModel(model)
      else if (command === 'setMountVisible') this.setMountVisible(visible)
      else if (command === 'setMountLine') {
        if (typeof visible === 'boolean') this.mount.line = visible
      } else return false
      return true
    },
    initMount () {
      this.mount.demo = this.isPcBuild && !window.chrome?.webview && !window.AndroidBridge && !window.webkit?.messageHandlers?.bridge
      window.setMountAngles = this.setMountAngles
      window.setHomeModel = this.setHomeModel
      window.setMountVisible = this.setMountVisible
      this.mount.visible = !['0', 'false'].includes(this.$route.query.mountVisible)
      this.mount.pose.polar = this.$stel.core.observer.latitude * 180 / Math.PI
      // Use the same home position and per-model idle altitude as the device page.
      if (!this.mount.demo) Object.assign(this.mount.pose, { ra: 0, dec: 0, altitude: null, azimuth: null })
      const id = this.$route.query.model
      this.setHomeModel(models.includes(id) ? id : 'EQ5')
    },
    mountFailed (error) {
      console.error('[Stellarium mount]', error)
      this.mount.error = true
    },
    getMountPointing () {
      return {
        visible: this.scopeVisible && this.mount.line,
        ra: this.scopeRa,
        dec: this.scopeDec,
        demo: this.mount.demo
      }
    },
    setMountVisible (visible) {
      if (typeof visible !== 'boolean') return Promise.resolve(false)
      if (this.mount.visible !== visible) {
        this.mount.visible = visible
        this._modelLoad = null
      }
      return this.setHomeModel(this.mount.id)
    },
    setHomeModel (id) {
      if (!models.includes(id)) return Promise.resolve(false)
      // The host repeats its saved selection at engineReady, often during the first GLB request.
      if (this.mount.id === id && this._modelLoad && !this.mount.error) return this._modelLoad
      this.mount.id = id
      this.mount.error = false
      this._modelLoad = this.loadMountModel(id, this.mount.visible)
      return this._modelLoad
    },
    async loadMountModel (id, visible) {
      try {
        if (this._mountScene && !this.$stel.renderLocalScene) {
          this._mountScene.dispose()
          this._mountScene = null
        }
        if (!this._mountScene) {
          const url = process.env.BASE_URL + 'mount/scene.js'
          const { createMountScene } = await import(/* webpackIgnore: true */ url)
          if (this._mountClosed || this.mount.id !== id || this.mount.visible !== visible) return false
          if (!this._mountScene) {
            this._mountScene = createMountScene(this.$stel, this.mountFailed, this.getMountPointing)
            this._mountScene.setPose(this.mount.pose)
          }
        }
        return await this._mountScene.load(id, visible)
      } catch (error) {
        if (!this._mountClosed && this.mount.id === id && this.mount.visible === visible) this.mountFailed(error)
        return false
      }
    },
    // App inputs are already converted mechanical angles, in degrees.
    setMountAngles (polar, ra, dec, altitude, azimuth) {
      const pose = this.mount.pose
      if (Number.isFinite(polar) && Math.abs(polar) <= 90) {
        this._hasMountPolar = true
        pose.polar = polar
      }
      if (Number.isFinite(ra)) pose.ra = wrap(ra)
      if (Number.isFinite(dec)) pose.dec = wrap(dec)
      if (Number.isFinite(altitude) && Math.abs(altitude) <= 90) pose.altitude = altitude
      if (Number.isFinite(azimuth)) pose.azimuth = (azimuth % 360 + 360) % 360
    }
  }
}
