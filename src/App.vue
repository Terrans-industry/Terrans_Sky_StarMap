// Stellarium Web - Copyright (c) 2022 - Stellarium Labs SRL
//
// This program is licensed under the terms of the GNU AGPL v3, or
// alternatively under a commercial licence.
//
// The terms of the AGPL v3 license can be found in the main directory of this
// repository.

<template>

<v-app>

  <v-main>
    <v-container class="fill-height" fluid style="padding: 0">
      <div id="stel" v-bind:class="{ right_panel: $store.state.showSidePanel }">
        <div style="position: relative; width: 100%; height: 100%">
          <component v-bind:is="guiComponent"></component>
          <canvas id="stel-canvas" ref="stelCanvas" @pointerdown="startCameraSnapGesture" @wheel.passive="cancelCameraSnap"></canvas>
          <canvas id="orbit-canvas" ref='orbitCanvas'></canvas>
          <canvas v-show="cameraOverlayVisible" id="camera-canvas" ref="cameraCanvas" aria-hidden="true"></canvas>
          <button v-if="isOrbitBuild && mount.error" type="button" class="retry-model" @click="setHomeModel(mount.id)">
            {{ language === 'zh' ? '模型未加载，请重试' : 'Model unavailable. Retry' }}
          </button>
          <div v-if="isPcBuild && $store.state.initComplete" class="view-mode-controls">
            <div class="observation-mode" role="group" :aria-label="language === 'zh' ? '观测模式' : 'Observation mode'">
              <button type="button" :aria-pressed="observationMode === 'visual'" @click="setObservationMode('visual')">{{ language === 'zh' ? '目视' : 'Visual' }}</button>
              <button type="button" :aria-pressed="observationMode === 'camera'" @click="setObservationMode('camera')">{{ language === 'zh' ? '相机' : 'Camera' }}</button>
            </div>
            <div v-if="observationMode === 'camera'" class="observation-mode camera-mount-mode" role="group" :aria-label="language === 'zh' ? '相机取景框的架台类型' : 'Camera mount type'">
              <button type="button" :aria-pressed="cameraMountMode === 'equatorial'" @click="setCameraMountMode('equatorial')">{{ language === 'zh' ? '赤道仪' : 'Equatorial' }}</button>
              <button type="button" :aria-pressed="cameraMountMode === 'altaz'" @click="setCameraMountMode('altaz')">{{ language === 'zh' ? '经纬仪' : 'Alt-Az' }}</button>
            </div>
            <div v-if="observationMode === 'camera'" class="observation-mode">
              <button type="button" :aria-pressed="String(cameraAutoSnap)" @click="setCameraAutoSnap(!cameraAutoSnap)">{{ language === 'zh' ? '自动吸附' : 'Auto-snap' }}</button>
            </div>
          </div>
        </div>
      </div>
    </v-container>
  </v-main>

  <transition v-if="isPcBuild" name="splash-fade">
    <div v-if="showSplash" class="splash-screen">
      <div class="splash-spinner"></div>
    </div>
  </transition>

</v-app>

</template>

<script>

import _ from 'lodash'
import Gui from '@/components/gui.vue'
import GuiLoader from '@/components/gui-loader.vue'
import swh from '@/assets/sw_helpers.js'
import { activeMeteorShowers } from '@/assets/meteor-showers.js'
import Moment from 'moment'
import { onAppMessage, sendToApp } from '@/plugins/bridge.js'

const CAMERA_SNAP_IDLE_MS = 550
const CAMERA_SNAP_MIN_EDGE_PX = 96
const CAMERA_SNAP_MAX_FOV = 25 * Math.PI / 180

export default {
  mixins: process.env.BUILD_SCENE === 'orbit' ? [require('@/assets/mount-control.js').default] : [],
  data (context) {
    return {
      showSplash: true,
      scopePointer: null,
      scopeLayer: null,
      scopeRa: null,
      scopeDec: null,
      scopeVisible: true,
      scopeFov: 4.0,
      cameraFrame: null,
      cameraMountMode: 'equatorial',
      cameraAutoSnap: false,
      selectedObservationMode: null,
      fontStatus: 'loading',
      starMarkers: [
        { pointer: null, ra: null, dec: null, visible: false, fov: 3.0 },
        { pointer: null, ra: null, dec: null, visible: false, fov: 3.0 },
        { pointer: null, ra: null, dec: null, visible: false, fov: 3.0 },
        { pointer: null, ra: null, dec: null, visible: false, fov: 3.0 },
        { pointer: null, ra: null, dec: null, visible: false, fov: 3.0 }
      ],
      menuItems: [],
      menuComponents: [],
      guiComponent: null,
      startTimeIsSet: false,
      initDone: false,
      dataSourceInitDone: false,
      selectionTimer: null
    }
  },
  components: { Gui, GuiLoader },
  methods: {
    getPluginsMenuItems: function () {
      let res = []
      for (const i in this.$stellariumWebPlugins()) {
        const plugin = this.$stellariumWebPlugins()[i]
        if (plugin.menuItems) {
          res = res.concat(plugin.menuItems)
        }
      }
      return res
    },
    getPluginsMenuComponents: function () {
      let res = []
      for (const i in this.$stellariumWebPlugins()) {
        const plugin = this.$stellariumWebPlugins()[i]
        if (plugin.menuComponents) {
          res = res.concat(plugin.menuComponents)
        }
      }
      return res
    },
    toggleStoreValue: function (storeVarName) {
      this.$store.commit('toggleBool', storeVarName)
    },
    getStoreValue: function (storeVarName) {
      return _.get(this.$store.state, storeVarName)
    },
    easeInOutQuad: function (t) {
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
    },
    animateTime: function (targetMjd, options) {
      options = options || {}
      if (this._timeAnimId) {
        cancelAnimationFrame(this._timeAnimId)
        this._timeAnimId = null
      }
      var startMjd = this.$stel.core.observer.utc
      var deltaMjd = targetMjd - startMjd
      if (Math.abs(deltaMjd) < 1 / 86400 || Math.abs(deltaMjd) > 1) {
        this.$stel.core.observer.utc = targetMjd
        this.$stel.core.time_speed = 1
        return
      }
      this.$stel.core.time_speed = 0
      var duration = options.duration || Math.min(2500, 1000 + Math.abs(deltaMjd) * 1500)
      var that = this
      var startTime = Date.now()
      var animate = function () {
        var elapsed = Date.now() - startTime
        var t = Math.min(elapsed / duration, 1)
        var ease = that.easeInOutQuad(t)
        that.$stel.core.observer.utc = startMjd + deltaMjd * ease
        if (t < 1) {
          that._timeAnimId = requestAnimationFrame(animate)
        } else {
          that._timeAnimId = null
          that.$stel.core.observer.utc = targetMjd
          that.$stel.core.time_speed = 1
        }
      }
      this._timeAnimId = requestAnimationFrame(animate)
    },
    animateLocation: function (targetLat, targetLng, targetAlt, options) {
      options = options || {}
      if (this._locationAnimId) {
        cancelAnimationFrame(this._locationAnimId)
        this._locationAnimId = null
      }
      var DD2R = Math.PI / 180
      var startLat = this.$stel.core.observer.latitude / DD2R
      var startLng = this.$stel.core.observer.longitude / DD2R
      var startAlt = this.$stel.core.observer.elevation
      var deltaLng = targetLng - startLng
      deltaLng = ((deltaLng + 180) % 360 + 360) % 360 - 180
      var deltaLat = targetLat - startLat
      var deltaAlt = (targetAlt !== undefined ? targetAlt : startAlt) - startAlt
      if (Math.abs(deltaLat) < 0.001 && Math.abs(deltaLng) < 0.001 && Math.abs(deltaAlt) < 1) {
        this.$stel.core.observer.latitude = targetLat * DD2R
        this.$stel.core.observer.longitude = targetLng * DD2R
        if (targetAlt !== undefined) this.$stel.core.observer.elevation = targetAlt
        return
      }
      var angularDist = Math.sqrt(deltaLat * deltaLat + deltaLng * deltaLng)
      var duration = options.duration || Math.min(2500, 1500 + angularDist * 5)
      var that = this
      var startTime = Date.now()
      var animate = function () {
        var elapsed = Date.now() - startTime
        var t = Math.min(elapsed / duration, 1)
        var ease = that.easeInOutQuad(t)
        that.$stel.core.observer.latitude = (startLat + deltaLat * ease) * DD2R
        that.$stel.core.observer.longitude = (startLng + deltaLng * ease) * DD2R
        that.$stel.core.observer.elevation = startAlt + deltaAlt * ease
        if (t < 1) {
          that._locationAnimId = requestAnimationFrame(animate)
        } else {
          that._locationAnimId = null
          that.$stel.core.observer.latitude = targetLat * DD2R
          that.$stel.core.observer.longitude = targetLng * DD2R
          if (targetAlt !== undefined) that.$stel.core.observer.elevation = targetAlt
        }
      }
      this._locationAnimId = requestAnimationFrame(animate)
    },
    initScopePointer: function () {
      this.scopeLayer = this.$stel.createLayer({ id: 'scopeLayer', z: 55, visible: true })
    },
    updateScopePointer: function (ra, dec) {
      if (!this.scopeLayer) return
      if (ra !== undefined && ra !== null) this.scopeRa = ra
      if (dec !== undefined && dec !== null) this.scopeDec = dec
      if (this.scopeRa === null || this.scopeDec === null) return
      if (!this.scopeVisible || this.observationMode !== 'visual') {
        if (this.scopePointer) {
          this.scopeLayer.remove(this.scopePointer)
          this.scopePointer = null
        }
        return
      }
      const DD2R = Math.PI / 180
      const raRad = this.scopeRa * DD2R
      const decRad = this.scopeDec * DD2R
      const pos = this.$stel.s2c(raRad, decRad)
      const circleSize = this.scopeFov * DD2R
      if (this.scopePointer) {
        this.scopePointer.pos = [pos[0], pos[1], pos[2], 0]
        this.scopePointer.size = [circleSize, circleSize]
      } else {
        const label = this.language === 'zh' && swh.fontsReady ? '赤道仪' : 'Mount'
        this.scopePointer = this.scopeLayer.add('circle', {
          pos: [pos[0], pos[1], pos[2], 0],
          frame: this.$stel.FRAME_JNOW,
          size: [circleSize, circleSize],
          color: [0, 0, 0, 0],
          border_color: [0, 1, 0, 0.9],
          label: label
        })
      }
    },
    updateStarMarker: function (index) {
      if (!this.scopeLayer) return
      const marker = this.starMarkers[index]
      if (!marker.visible || marker.ra === null || marker.dec === null) {
        if (marker.pointer) {
          this.scopeLayer.remove(marker.pointer)
          marker.pointer = null
        }
        return
      }
      const DD2R = Math.PI / 180
      const raRad = marker.ra * DD2R
      const decRad = marker.dec * DD2R
      const pos = this.$stel.s2c(raRad, decRad)
      const circleSize = marker.fov * DD2R
      if (marker.pointer) {
        marker.pointer.pos = [pos[0], pos[1], pos[2], 0]
        marker.pointer.size = [circleSize, circleSize]
      } else {
        const letter = 'ABCDE'[index]
        marker.pointer = this.scopeLayer.add('circle', {
          pos: [pos[0], pos[1], pos[2], 0],
          frame: this.$stel.FRAME_JNOW,
          size: [circleSize, circleSize],
          color: [0, 0, 0, 0],
          border_color: [1, 0, 0.2, 0.9],
          label: this.language === 'zh' && swh.fontsReady ? '校准星 ' + letter : 'Star-' + letter
        })
      }
    },
    refreshMarkerLabels: function () {
      if (!this.scopeLayer) return
      if (this.scopePointer) {
        this.scopeLayer.remove(this.scopePointer)
        this.scopePointer = null
        this.updateScopePointer()
      }
      this.starMarkers.forEach((marker, index) => {
        if (!marker.pointer) return
        this.scopeLayer.remove(marker.pointer)
        marker.pointer = null
        this.updateStarMarker(index)
      })
    },
    loadChartFonts: async function () {
      // The engine schedules its first render before onReady. That render initializes the font atlas.
      await new Promise(resolve => requestAnimationFrame(resolve))
      const load = (weight, file) => Promise.resolve().then(() => this.$stel.setFont(weight, process.env.BASE_URL + 'fonts/' + file))
      const latin = await Promise.allSettled([load('regular', 'Roboto-Regular.ttf'), load('bold', 'Roboto-Bold.ttf')])
      const chinese = await Promise.allSettled([load('regular', 'StellariumCJK-Regular.otf'), load('bold', 'StellariumCJK-Bold.otf')])
      const failures = latin.concat(chinese).filter(result => result.status === 'rejected')
      swh.fontsReady = chinese.every(result => result.status === 'fulfilled')
      this.fontStatus = failures.length ? 'degraded' : 'ready'
      if (failures.length) console.warn('[Stellarium] Font load failed', failures.map(result => result.reason))
      this.refreshMarkerLabels()
      sendToApp('fontStatus', { status: this.fontStatus, chineseSkyLabels: swh.fontsReady })
    },
    reportEngineLoadError: function (error) {
      console.error('[Stellarium] Engine initialization failed', error)
      this.$store.commit('setValue', { varName: 'wasmSupport', newValue: false })
      this.showSplash = false
      this.guiComponent = 'GuiLoader'
      sendToApp('engineLoadError', { message: String(error) })
    },
    setStateFromQueryArgs: function () {
      // Check whether the observing panel must be displayed
      this.$store.commit('setValue', { varName: 'showSidePanel', newValue: this.$route.path.startsWith('/p/') })

      if (!this.initDone) {
        this.$stel.core.time_speed = 1
        const preview = this.isOrbitBuild && this.$route.query.time
        const defaultDate = new Date(preview && Number.isFinite(Date.parse(preview)) ? preview : '2026-01-01T00:00:00Z')
        this.$stel.core.observer.utc = defaultDate.getMJD()
        this.startTimeIsSet = true

        this.$stel.core.observer.yaw = this.$route.query.az ? Number(this.$route.query.az) * Math.PI / 180 : 0
        this.$stel.core.observer.pitch = this.$route.query.alt ? Number(this.$route.query.alt) * Math.PI / 180 : 30 * Math.PI / 180
        this.$stel.core.fov = this.$route.query.fov ? Number(this.$route.query.fov) * Math.PI / 180 : 120 * Math.PI / 180

        this.initDone = true
      }

      if (this.$route.path.startsWith('/skysource/')) {
        const name = decodeURIComponent(this.$route.path.substring(11))
        console.log('Will select object: ' + name)
        return swh.lookupSkySourceByName(name).then(ss => {
          if (!ss) {
            return
          }
          let obj = swh.skySource2SweObj(ss)
          if (!obj) {
            obj = this.$stel.createObj(ss.model, ss)
            this.$selectionLayer.add(obj)
          }
          if (!obj) {
            console.warning("Can't find object in SWE: " + ss.names[0])
          }
          swh.setSweObjAsSelection(obj)
        }, err => {
          console.log(err)
          console.log("Couldn't find skysource for name: " + name)
        })
      }
    },
    sendSelectionUpdate: function () {
      const obj = this.$stel.core.selection
      if (!obj) return
      const s = this.$store.state.selectedObject
      if (!s) return

      const names = swh.namesForSkySource(s, 26)
      const type = s.types && s.types[0] ? swh.nameForSkySourceType(s.types[0]) : 'Unknown'
      const icon = s.types ? swh.iconForSkySourceTypes(s.types) : ''

      const translated = (s.names || []).map(name => swh.localNameForDesignation(name)).filter(Boolean)
      const localNames = translated.length ? [...new Set(translated)] : null

      const radec = obj.getInfo('radec')
      let ra = null
      let dec = null
      let raStr = ''
      let decStr = ''
      let az = null
      let alt = null
      let azStr = ''
      let altStr = ''

      if (radec) {
        const posCIRS = this.$stel.convertFrame(this.$stel.core.observer, 'ICRF', 'JNOW', radec)
        const radecCIRS = this.$stel.c2s(posCIRS)
        ra = this.$stel.anp(radecCIRS[0]) * 180 / Math.PI
        dec = this.$stel.anpm(radecCIRS[1]) * 180 / Math.PI

        const raf = this.$stel.a2tf(this.$stel.anp(radecCIRS[0]), 1)
        raStr = raf.hours + 'h ' + raf.minutes + 'm ' + raf.seconds + '.' + raf.fraction + 's'
        const decf = this.$stel.a2af(this.$stel.anpm(radecCIRS[1]), 1)
        decStr = decf.sign + decf.degrees + '° ' + decf.arcminutes + "' " + decf.arcseconds + '.' + decf.fraction + '"'

        const azalt = this.$stel.c2s(this.$stel.convertFrame(this.$stel.core.observer, 'ICRF', 'OBSERVED', radec))
        az = this.$stel.anp(azalt[0]) * 180 / Math.PI
        alt = this.$stel.anpm(azalt[1]) * 180 / Math.PI
        const azf = this.$stel.a2af(this.$stel.anp(azalt[0]), 1)
        azStr = azf.degrees + '° ' + azf.arcminutes + "' " + azf.arcseconds + '.' + azf.fraction + '"'
        const altf = this.$stel.a2af(this.$stel.anpm(azalt[1]), 1)
        altStr = altf.sign + altf.degrees + '° ' + altf.arcminutes + "' " + altf.arcseconds + '.' + altf.fraction + '"'
      }

      const vmag = obj.getInfo('vmag')
      const distance = obj.getInfo('distance')

      sendToApp('starSelected', {
        names: names,
        rawNames: (s.names || []).slice(),
        localNames: localNames,
        displayName: swh.preferredSkySourceName(s.names),
        type: type,
        icon: icon,
        ra: ra,
        dec: dec,
        raStr: raStr,
        decStr: decStr,
        az: az,
        alt: alt,
        azStr: azStr,
        altStr: altStr,
        magnitude: isNaN(vmag) ? null : vmag,
        distance_au: isNaN(distance) ? null : distance
      })
    },
    clearOrbitTrail: function () {
      this._orbitTrailCache = null
    },
    startCanvasLoop: function () {
      if (this._canvasLoopId) return
      const that = this
      const loop = function () {
        that.drawCanvasOverlays()
        that._canvasLoopId = requestAnimationFrame(loop)
      }
      that._canvasLoopId = requestAnimationFrame(loop)
    },
    stopCanvasLoop: function () {
      if (this._canvasLoopId) {
        cancelAnimationFrame(this._canvasLoopId)
        this._canvasLoopId = null
      }
    },
    drawCanvasOverlays: function () {
      const canvas = this.$refs.orbitCanvas
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      const width = Math.round(rect.width * dpr)
      const height = Math.round(rect.height * dpr)
      if (!width || !height) return
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      if (this.isOrbitBuild && this.$stel.renderLocalScene && this.$stel.core.landscapes.visible && this.$stel.core.cardinals.visible) {
        this.drawTerrainCardinals(canvas, ctx, dpr)
      }
      if (this.$store.state.showMeteorShowers) this.drawMeteorShowers(canvas, ctx, dpr)

      if (this.$store.state.showCalibrationZones) {
        this.drawCalibrationZones(canvas, ctx, dpr)
      }
      if (this.$store.state.showPolarAlignZone) {
        this.drawPolarAlignZone(canvas, ctx, dpr)
      }
      if (this.$store.state.showOrbitTrail && this.$stel.core.selection) {
        const now = Date.now()
        const obs = this.$stel.core.observer
        var viewChanged = !this._orbitTrailView ||
          this._orbitTrailView.yaw !== obs.yaw ||
          this._orbitTrailView.pitch !== obs.pitch ||
          this._orbitTrailView.fov !== this.$stel.core.fov
        var orbitNeedsRecalc = viewChanged || !this._lastOrbitTrailTime || now - this._lastOrbitTrailTime > 500
        this.drawOrbitTrailContent(canvas, ctx, dpr, orbitNeedsRecalc)
        if (orbitNeedsRecalc) {
          this._lastOrbitTrailTime = now
          this._orbitTrailView = { yaw: obs.yaw, pitch: obs.pitch, fov: this.$stel.core.fov }
        }
      }

      this.drawCameraOverlay(width, height, dpr)
      this.sendViewDirection()
    },
    drawCameraOverlay: function (width, height, dpr) {
      if (!this.cameraOverlayVisible) {
        this._cameraPreviewHidden = false
        return
      }
      const canvas = this.$refs.cameraCanvas
      const buffer = this._cameraBuffer || (this._cameraBuffer = document.createElement('canvas'))
      if (buffer.width !== width) buffer.width = width
      if (buffer.height !== height) buffer.height = height
      const drawing = buffer.getContext('2d')
      const display = canvas.getContext('2d')
      if (!drawing || !display) return

      drawing.clearRect(0, 0, width, height)
      this.drawCameraFrames(buffer, drawing, dpr)

      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      // Replace the visible layer in one draw after the new frame is complete.
      display.globalCompositeOperation = 'copy'
      display.drawImage(buffer, 0, 0)
      this.updateCameraSnap(canvas, dpr)
    },
    drawMeteorShowers: function (canvas, ctx, dpr) {
      const { core } = this.$stel
      const observer = core.observer
      const day = Math.floor(observer.utc)
      if (!Number.isFinite(day)) return
      if (this._meteorShowerDay !== day) {
        this._meteorShowerDay = day
        this._activeMeteorShowers = activeMeteorShowers(this.$stel.MJD2date(day))
      }
      if (!this._activeMeteorShowers.length) return

      const project = this.createOverlayProjection(canvas)
      const degToRad = Math.PI / 180
      ctx.save()
      ctx.fillStyle = '#ffb75c'
      ctx.strokeStyle = ctx.fillStyle
      ctx.lineWidth = 1.5 * dpr
      ctx.lineCap = 'round'
      ctx.font = `${12 * dpr}px Roboto, "Stellarium CJK", sans-serif`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'

      for (const shower of this._activeMeteorShowers) {
        const ray = this.$stel.s2c(shower.ra * degToRad, shower.dec * degToRad)
        if (core.landscapes.visible && this.$stel.convertFrame(observer, 'ICRF', 'OBSERVED', ray)[2] < 0) continue
        const point = project(this.$stel.convertFrame(observer, 'ICRF', 'VIEW', ray))
        if (!point || point.x < 0 || point.x > canvas.width || point.y < 0 || point.y > canvas.height) continue

        const { x, y } = point
        ctx.beginPath()
        ctx.arc(x, y, 2.2 * dpr, 0, 2 * Math.PI)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(x - 2 * dpr, y + 2 * dpr)
        ctx.lineTo(x - 9 * dpr, y + 9 * dpr)
        ctx.moveTo(x - 5 * dpr, y + 2 * dpr)
        ctx.lineTo(x - 9 * dpr, y + 6 * dpr)
        ctx.stroke()

        const name = this.language === 'zh' ? shower.zh : shower.name
        ctx.save()
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'
        ctx.lineWidth = 3 * dpr
        ctx.strokeText(name, x + 7 * dpr, y)
        ctx.fillText(name, x + 7 * dpr, y)
        ctx.restore()
      }
      ctx.restore()
    },
    setCameraFrame: function (data) {
      const previous = this.cameraFrame || {}
      const {
        sensorWidthMm = previous.sensorWidthMm,
        sensorHeightMm = previous.sensorHeightMm,
        focalLengthMm = previous.focalLengthMm,
        rotationDeg = previous.rotationDeg || 0,
        visible = true
      } = data
      if (![sensorWidthMm, sensorHeightMm, focalLengthMm].every(v => Number.isFinite(v) && v > 0) ||
          !Number.isFinite(rotationDeg) || typeof visible !== 'boolean') return

      const angularSize = size => 2 * Math.atan((size / focalLengthMm) / 2) * 180 / Math.PI
      this.cameraFrame = {
        sensorWidthMm,
        sensorHeightMm,
        focalLengthMm,
        rotationDeg,
        visible,
        horizontalFovDeg: angularSize(sensorWidthMm),
        verticalFovDeg: angularSize(sensorHeightMm)
      }
    },
    setObservationMode: function (mode) {
      if (mode === 'visual' || mode === 'camera') this.selectedObservationMode = mode
    },
    setCameraMountMode: function (mode) {
      if (mode === 'equatorial' || mode === 'altaz') this.cameraMountMode = mode
    },
    setCameraAutoSnap: function (enabled) {
      if (typeof enabled !== 'boolean') return
      this.cameraAutoSnap = enabled
      if (!enabled) this.cancelCameraSnap()
    },
    startCameraSnapGesture: function (event) {
      this.cancelCameraSnap()
      if (!this.cameraAutoSnap || !this.cameraOverlayVisible || !event.isPrimary || event.button !== 0) return
      this._cameraSnapGesture = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false }
    },
    trackCameraSnapGesture: function (event) {
      const gesture = this._cameraSnapGesture
      if (!gesture || gesture.id !== event.pointerId) return
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 5) gesture.dragged = true
    },
    finishCameraSnapGesture: function (event) {
      if (this._cameraSnapGesture?.id !== event.pointerId) return
      this.trackCameraSnapGesture(event)
      const dragged = this._cameraSnapGesture.dragged
      this.cancelCameraSnap()
      if (!dragged || !this.canSnapCamera()) return
      const { fov, observer } = this.$stel.core
      this._cameraSnapPending = { yaw: observer.yaw, pitch: observer.pitch, fov, stillSince: performance.now() }
    },
    cancelCameraSnap: function () {
      clearTimeout(this._cameraSnapTimer)
      this._cameraSnapTimer = null
      this._cameraSnapGesture = null
      this._cameraSnapPending = null
    },
    canSnapCamera: function () {
      return this.cameraAutoSnap && this.cameraOverlayVisible && this._cameraSnapFrameFits &&
        this.$stel.core.fov <= CAMERA_SNAP_MAX_FOV
    },
    updateCameraSnap: function (canvas, dpr) {
      const pending = this._cameraSnapPending
      if (!pending) return
      if (!this.canSnapCamera()) {
        this.cancelCameraSnap()
        return
      }
      const { fov, observer } = this.$stel.core
      const { yaw, pitch } = observer
      const now = performance.now()
      const yawChange = this.$stel.anpm(yaw - pending.yaw) * Math.cos(pitch)
      const tolerance = fov * 0.5 * dpr / Math.min(canvas.width, canvas.height)
      if (Math.hypot(yawChange, pitch - pending.pitch, fov - pending.fov) > tolerance) {
        this._cameraSnapPending = { yaw, pitch, fov, stillSince: now }
      } else if (now - pending.stillSince >= CAMERA_SNAP_IDLE_MS) {
        this._cameraSnapPending = null
        this._cameraSnapTimer = setTimeout(() => {
          this._cameraSnapTimer = null
          if (this.canSnapCamera()) this.snapCameraToNearbyTarget()
        }, 0)
      }
    },
    snapCameraToNearbyTarget: function () {
      const stel = this.$stel
      const { core } = stel
      const { observer } = core
      const canvas = this.$refs.cameraCanvas
      const [x, y, z] = stel.convertFrame(observer, 'VIEW', 'ICRF', [0, 0, -1])
      const centerLength = Math.hypot(x, y, z)
      let nearest = null
      let nearestCosine = 0
      const consider = position => {
        const [px, py, pz] = position
        const cosine = (x * px + y * py + z * pz) / (centerLength * Math.hypot(px, py, pz))
        if (!(cosine > nearestCosine)) return
        if (core.landscapes.visible && stel.convertFrame(observer, 'ICRF', 'OBSERVED', position)[2] < 0) return
        nearest = position
        nearestCosine = cosine
      }

      if (core.stars.visible !== false) {
        const magnitude = Number.isFinite(core.display_limit_mag) ? Math.min(7, core.display_limit_mag) : 7
        swh.forEachSkySourcePosition(stel, core.stars, observer, magnitude, consider)
      }
      if (core.dsos.visible) swh.forEachSkySourcePosition(stel, core.dsos, observer, 99, consider)
      if (!nearest) return

      const project = this.createOverlayProjection(canvas)
      const point = project(stel.convertFrame(observer, 'ICRF', 'VIEW', nearest))
      const radius = 28 * (window.devicePixelRatio || 1)
      if (point && Math.hypot(point.x - canvas.width / 2, point.y - canvas.height / 2) <= radius) {
        stel.lookAt(stel.convertFrame(observer, 'ICRF', 'OBSERVED', nearest), 0.2)
      }
    },
    drawCameraFrames: function (canvas, ctx, dpr) {
      const observer = this.$stel.core.observer
      const project = this.createOverlayProjection(canvas)
      const frame = this.cameraMountMode === 'altaz' ? 'OBSERVED' : 'JNOW'
      // CIRS shares the JNOW pole and supports an accurate round trip from VIEW.
      const previewFrame = frame === 'JNOW' ? 'CIRS' : frame
      const center = this.$stel.convertFrame(observer, 'VIEW', previewFrame, [0, 0, -1])
      const [longitude, latitude] = this.$stel.c2s(center)
      const preview = this.projectCameraFrame(longitude, latitude, previewFrame, project)
      const previewShortSide = this.cameraFrameShortSide(preview.corners)
      this._cameraSnapFrameFits = previewShortSide >= CAMERA_SNAP_MIN_EDGE_PX * dpr

      let actual = null
      if (this.scopeVisible && Number.isFinite(this.scopeRa) && Number.isFinite(this.scopeDec)) {
        const rad = Math.PI / 180
        let angles = [this.scopeRa * rad, this.scopeDec * rad]
        if (frame === 'OBSERVED') {
          const pointing = this.$stel.s2c(...angles)
          angles = this.$stel.c2s(this.$stel.convertFrame(observer, 'JNOW', frame, pointing))
        }
        actual = this.projectCameraFrame(angles[0], angles[1], frame, project)
      }
      this._cameraPreviewHidden = Boolean(actual && this.cameraFramesOverlap(actual.corners, preview.corners, previewShortSide, dpr))
      if (!this._cameraPreviewHidden) {
        this.strokeCameraFrame(ctx, preview, 'rgba(0, 255, 87, 0.45)', dpr)
      }
      if (actual) {
        this.strokeCameraFrame(ctx, actual, '#00ff57', dpr)
        this.drawCameraFov(ctx, actual.corners, dpr)
      }
    },
    projectCameraFrame: function (longitude, latitude, frame, project) {
      const { sensorWidthMm, sensorHeightMm, focalLengthMm, rotationDeg } = this.cameraFrame
      const rotation = (rotationDeg % 360) * Math.PI / 180
      const center = this.$stel.s2c(longitude, latitude)
      const increasingLongitude = [-Math.sin(longitude), Math.cos(longitude), 0]
      const increasingLatitude = [-Math.sin(latitude) * Math.cos(longitude), -Math.sin(latitude) * Math.sin(longitude), Math.cos(latitude)]
      const right = increasingLongitude.map((v, i) => v * Math.cos(rotation) - increasingLatitude[i] * Math.sin(rotation))
      const up = increasingLatitude.map((v, i) => v * Math.cos(rotation) + increasingLongitude[i] * Math.sin(rotation))
      const w = sensorWidthMm / 2
      const h = sensorHeightMm / 2
      const sensorCorners = [[-w, h], [w, h], [w, -h], [-w, -h]]
      const scale = Math.max(w, h, focalLengthMm)
      const observer = this.$stel.core.observer
      const points = []
      const corners = []

      // Sample each sensor edge in the focal plane before projecting onto the sky.
      for (let edge = 0; edge < 4; edge++) {
        const [x0, y0] = sensorCorners[edge]
        const [x1, y1] = sensorCorners[(edge + 1) % 4]
        const edgeFov = edge % 2 ? this.cameraFrame.verticalFovDeg : this.cameraFrame.horizontalFovDeg
        const steps = Math.max(2, Math.ceil(edgeFov / 3))
        for (let i = edge === 0 ? 0 : 1; i <= steps; i++) {
          const x = (x0 + (x1 - x0) * i / steps) / scale
          const y = (y0 + (y1 - y0) * i / steps) / scale
          const ray = center.map((v, axis) => v * (focalLengthMm / scale) + right[axis] * x + up[axis] * y)
          const point = project(this.$stel.convertFrame(observer, frame, 'VIEW', ray))
          points.push(point)
          if (i === steps) corners.push(point)
        }
      }
      return { points, corners, center: project(this.$stel.convertFrame(observer, frame, 'VIEW', center)) }
    },
    cameraFrameShortSide: function (corners) {
      if (!corners.every(Boolean)) return 0
      const [first, second, third] = corners
      return Math.min(Math.hypot(first.x - second.x, first.y - second.y), Math.hypot(second.x - third.x, second.y - third.y))
    },
    cameraFramesOverlap: function (actual, preview, shortSide, dpr) {
      if (!shortSide || !actual.every(Boolean)) return false
      const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
      // Once hidden, require a little more separation before showing the preview again.
      const hysteresis = this._cameraPreviewHidden ? 3 * dpr : 0
      const tolerance = Math.min(24 * dpr, Math.max(6 * dpr, shortSide * 0.08)) + hysteresis
      return actual.some((_, offset) => preview.every((point, i) => distance(point, actual[(i + offset) % 4]) <= tolerance))
    },
    strokeCameraFrame: function (ctx, { points, corners, center }, color, dpr) {
      ctx.beginPath()
      // The last sample repeats the first. Start after a gap when part of the outline is clipped.
      const count = points.length - 1
      const gap = points.findIndex(point => !point)
      let previous = null
      for (let i = 0; i < count; i++) {
        const point = points[(gap + 1 + i) % count]
        if (point) {
          if (previous) ctx.lineTo(point.x, point.y)
          else ctx.moveTo(point.x, point.y)
        }
        previous = point
      }
      if (gap === -1 && previous) ctx.closePath()
      if (center) {
        const sideLengths = corners.map((point, i) => {
          const next = corners[(i + 1) % corners.length]
          return point && next ? Math.hypot(point.x - next.x, point.y - next.y) : Infinity
        })
        const size = Math.min(4 * dpr, Math.min(...sideLengths) / 4)
        ctx.moveTo(center.x - size, center.y)
        ctx.lineTo(center.x + size, center.y)
        ctx.moveTo(center.x, center.y - size)
        ctx.lineTo(center.x, center.y + size)
      }
      ctx.strokeStyle = color
      ctx.lineWidth = 2 * dpr
      ctx.stroke()
    },
    drawCameraFov: function (ctx, corners, dpr) {
      if (!corners.every(Boolean)) return
      const right = Math.max(...corners.map(point => point.x))
      const top = Math.min(...corners.map(point => point.y))
      const distance = point => Math.hypot(right - point.x, top - point.y)
      const anchor = corners.reduce((best, point) => distance(point) < distance(best) ? point : best)
      const index = corners.indexOf(anchor)
      const before = corners[(index + 3) % 4]
      const after = corners[(index + 1) % 4]
      const beforeDx = before.x - anchor.x
      const beforeDy = before.y - anchor.y
      const afterDx = after.x - anchor.x
      const afterDy = after.y - anchor.y
      // Keep the label parallel to the sensor's width edge through all rotations.
      const useBefore = index % 2 === 0
      const [dx, dy] = useBefore ? [beforeDx, beforeDy] : [afterDx, afterDy]
      const edgeLength = Math.hypot(dx, dy)
      const { horizontalFovDeg, verticalFovDeg } = this.cameraFrame
      const label = `FOV ${horizontalFovDeg.toFixed(2)}° × ${verticalFovDeg.toFixed(2)}°`

      ctx.save()
      ctx.font = `${13 * dpr}px Roboto, "Stellarium CJK", sans-serif`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const width = ctx.measureText(label).width + 12 * dpr
      if (width <= edgeLength) {
        const direction = dx < 0 ? -1 : 1
        const angle = Math.atan2(dy * direction, dx * direction)
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const other = useBefore ? after : before
        const interiorBelow = cos * (other.y - anchor.y) - sin * (other.x - anchor.x) > 0
        const x = direction < 0 ? -width : 0
        const height = 20 * dpr
        const gap = 6 * dpr
        const outside = interiorBelow ? -height - gap : gap
        const inside = interiorBelow ? gap : -height - gap
        const fitsCanvas = y => [x, x + width].every(u => [y, y + height].every(v => {
          const px = anchor.x + u * cos - v * sin
          const py = anchor.y + u * sin + v * cos
          return px >= 0 && px <= ctx.canvas.width && py >= 0 && py <= ctx.canvas.height
        }))
        const y = !fitsCanvas(outside) && fitsCanvas(inside) ? inside : outside
        ctx.translate(anchor.x, anchor.y)
        ctx.rotate(angle)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'
        ctx.fillRect(x, y, width, height)
        ctx.fillStyle = '#00ff57'
        ctx.fillText(label, x + gap, y + height / 2)
      }
      ctx.restore()
    },
    sendViewDirection: function () {
      const now = Date.now()
      if (this._lastViewSendTime && now - this._lastViewSendTime < 50) return
      const obs = this.$stel.core.observer
      const yaw = obs.yaw
      const pitch = obs.pitch
      if (isNaN(yaw) || isNaN(pitch)) return
      const az = yaw * 180 / Math.PI
      const alt = pitch * 180 / Math.PI
      const fov = this.$stel.core.fov * 180 / Math.PI
      if (isNaN(fov)) return
      if (this._lastViewAz === az && this._lastViewAlt === alt && this._lastViewFov === fov) return
      this._lastViewAz = az
      this._lastViewAlt = alt
      this._lastViewFov = fov
      this._lastViewSendTime = now
      sendToApp('viewDirection', { azimuth: Math.round(az * 100) / 100, altitude: Math.round(alt * 100) / 100, fov: Math.round(fov * 100) / 100 })
    },
    createOverlayProjection: function (canvas) {
      const fov = this.$stel.core.fov
      const aspect = canvas.width / canvas.height
      let fovy
      if (aspect < 1) {
        fovy = 4 * Math.atan(Math.tan(fov / 4) / aspect)
      } else {
        fovy = fov
      }
      const fovy2 = 2 * Math.atan(2 * Math.tan(fovy / 4))
      const projScale = 1.0 / Math.tan(fovy2 / 2)

      return (view) => {
        const d = Math.sqrt(view[0] * view[0] + view[1] * view[1] + view[2] * view[2])
        if (d === 0) return null
        const vx = view[0] / d
        const vy = view[1] / d
        const vz = view[2] / d
        const halfH = 0.5 * (1.0 - vz)
        if (halfH < 0.001) return null
        const sx = vx / halfH
        const sy = vy / halfH
        const px = (sx * projScale / aspect + 1) / 2 * canvas.width
        const py = (-sy * projScale + 1) / 2 * canvas.height
        return { x: px, y: py }
      }
    },
    drawCalibrationZones: function (canvas, ctx, dpr) {
      const obs = this.$stel.core.observer
      const projectToScreen = this.createOverlayProjection(canvas)

      const DD2R = Math.PI / 180
      const zones = [
        { azMin: 150, azMax: 210, altMin: 30, altMax: 60, label: 'A' },
        { azMin: 60, azMax: 130, altMin: 30, altMax: 60, label: 'B' },
        { azMin: 230, azMax: 300, altMin: 30, altMax: 60, label: 'C' }
      ]

      const azAltToScreen = (az, alt) => {
        const azRad = az * DD2R
        const altRad = alt * DD2R
        const vec = [
          Math.cos(altRad) * Math.cos(azRad),
          Math.cos(altRad) * Math.sin(azRad),
          Math.sin(altRad)
        ]
        const view = this.$stel.convertFrame(obs, 'OBSERVED', 'VIEW', vec)
        return projectToScreen(view)
      }

      for (const zone of zones) {
        const steps = 12
        const pts = []
        for (let i = 0; i <= steps; i++) {
          const az = zone.azMin + (i / steps) * (zone.azMax - zone.azMin)
          const p = azAltToScreen(az, zone.altMax)
          if (p) pts.push(p)
        }
        for (let i = 0; i <= steps; i++) {
          const alt = zone.altMax - (i / steps) * (zone.altMax - zone.altMin)
          const p = azAltToScreen(zone.azMax, alt)
          if (p) pts.push(p)
        }
        for (let i = 0; i <= steps; i++) {
          const az = zone.azMax - (i / steps) * (zone.azMax - zone.azMin)
          const p = azAltToScreen(az, zone.altMin)
          if (p) pts.push(p)
        }
        for (let i = 0; i <= steps; i++) {
          const alt = zone.altMin + (i / steps) * (zone.altMax - zone.altMin)
          const p = azAltToScreen(zone.azMin, alt)
          if (p) pts.push(p)
        }

        if (pts.length < 4) continue

        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y)
        }
        ctx.closePath()
        ctx.strokeStyle = 'rgba(80, 255, 130, 0.7)'
        ctx.lineWidth = 1.5 * dpr
        ctx.setLineDash([6 * dpr, 4 * dpr])
        ctx.stroke()
        ctx.setLineDash([])
      }
    },
    drawPolarAlignZone: function (canvas, ctx, dpr) {
      const obs = this.$stel.core.observer
      const fov = this.$stel.core.fov
      const aspect = canvas.width / canvas.height
      let fovy
      if (aspect < 1) {
        fovy = 4 * Math.atan(Math.tan(fov / 4) / aspect)
      } else {
        fovy = fov
      }
      const fovy2 = 2 * Math.atan(2 * Math.tan(fovy / 4))
      const projScale = 1.0 / Math.tan(fovy2 / 2)

      const projectToScreen = (view) => {
        const d = Math.sqrt(view[0] * view[0] + view[1] * view[1] + view[2] * view[2])
        if (d === 0) return null
        const vx = view[0] / d
        const vy = view[1] / d
        const vz = view[2] / d
        const halfH = 0.5 * (1.0 - vz)
        if (halfH < 0.001) return null
        const sx = vx / halfH
        const sy = vy / halfH
        const px = (sx * projScale / aspect + 1) / 2 * canvas.width
        const py = (-sy * projScale + 1) / 2 * canvas.height
        return { x: px, y: py }
      }

      const DD2R = Math.PI / 180
      const decMin = -20 * DD2R
      const decMax = 20 * DD2R

      const raHoursAbove = []
      for (let h = 0; h < 24; h++) {
        const ra = h * 15 * DD2R
        const vec = this.$stel.s2c(ra, 0)
        const observed = this.$stel.convertFrame(obs, 'ICRF', 'OBSERVED', vec)
        const od = Math.sqrt(observed[0] * observed[0] + observed[1] * observed[1] + observed[2] * observed[2])
        const alt = od > 0 ? observed[2] / od : 0
        if (alt > 0.05) {
          raHoursAbove.push(h)
        }
      }

      if (raHoursAbove.length < 2) return

      const raMin = raHoursAbove[0] * 15 * DD2R
      const raMax = raHoursAbove[raHoursAbove.length - 1] * 15 * DD2R

      const steps = 24
      const pts = []
      for (let i = 0; i <= steps; i++) {
        const ra = raMin + (i / steps) * (raMax - raMin)
        const vec = this.$stel.s2c(ra, decMax)
        const view = this.$stel.convertFrame(obs, 'ICRF', 'VIEW', vec)
        const p = projectToScreen(view)
        if (p) pts.push(p)
      }
      for (let i = 0; i <= steps; i++) {
        const dec = decMax - (i / steps) * (decMax - decMin)
        const vec = this.$stel.s2c(raMax, dec)
        const view = this.$stel.convertFrame(obs, 'ICRF', 'VIEW', vec)
        const p = projectToScreen(view)
        if (p) pts.push(p)
      }
      for (let i = 0; i <= steps; i++) {
        const ra = raMax - (i / steps) * (raMax - raMin)
        const vec = this.$stel.s2c(ra, decMin)
        const view = this.$stel.convertFrame(obs, 'ICRF', 'VIEW', vec)
        const p = projectToScreen(view)
        if (p) pts.push(p)
      }
      for (let i = 0; i <= steps; i++) {
        const dec = decMin + (i / steps) * (decMax - decMin)
        const vec = this.$stel.s2c(raMin, dec)
        const view = this.$stel.convertFrame(obs, 'ICRF', 'VIEW', vec)
        const p = projectToScreen(view)
        if (p) pts.push(p)
      }

      if (pts.length < 4) return

      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y)
      }
      ctx.closePath()
      ctx.strokeStyle = 'rgba(80, 255, 130, 0.7)'
      ctx.lineWidth = 1.5 * dpr
      ctx.setLineDash([6 * dpr, 4 * dpr])
      ctx.stroke()
      ctx.setLineDash([])
    },
    startOrbitTrail: function () {
      this._orbitTrailCache = null
      this._lastOrbitTrailTime = null
      this._orbitTrailView = null
      this.startCanvasLoop()
    },
    drawOrbitTrailContent: function (canvas, ctx, dpr, recalc) {
      const obj = this.$stel.core.selection
      if (!obj) return

      const ss = this.$store.state.selectedObject
      if (!ss) return
      const objType = ss.types && ss.types[0]
      const isSatellite = objType === 'Asa'

      const obs = this.$stel.core.observer
      const currentUtc = obs.utc
      if (isNaN(currentUtc) || !isFinite(currentUtc)) return
      const fov = this.$stel.core.fov
      const aspect = canvas.width / canvas.height

      let fovy
      if (aspect < 1) {
        fovy = 4 * Math.atan(Math.tan(fov / 4) / aspect)
      } else {
        fovy = fov
      }
      const fovy2 = 2 * Math.atan(2 * Math.tan(fovy / 4))
      const projScale = 1.0 / Math.tan(fovy2 / 2)

      const now = new Date()
      now.setMJD(currentUtc)
      const currentHourFrac = now.getHours() + now.getMinutes() / 60.0

      const todayStart = new Date(now)
      todayStart.setHours(0, 0, 0, 0)
      const startMjd = todayStart.getMJD()

      let tStart = currentHourFrac - 12
      let tEnd = currentHourFrac + 12

      // 所有天体类型：当前在地平线下则不显示轨迹
      try {
        const radecNow = obj.getInfo('radec')
        if (radecNow) {
          const obsNow = this.$stel.convertFrame(obs, 'ICRF', 'OBSERVED', radecNow)
          const odNow = Math.sqrt(obsNow[0] * obsNow[0] + obsNow[1] * obsNow[1] + obsNow[2] * obsNow[2])
          if (odNow > 0 && obsNow[2] / odNow < 0) {
            return
          }
        }
      } catch (e) { /* ignore */ }

      if (isSatellite) {
        tStart = currentHourFrac - 0.25
        tEnd = currentHourFrac + 0.25
      }

      const projectToScreen = (view) => {
        const d = Math.sqrt(view[0] * view[0] + view[1] * view[1] + view[2] * view[2])
        if (d === 0) return null
        const vx = view[0] / d
        const vy = view[1] / d
        const vz = view[2] / d
        const halfH = 0.5 * (1.0 - vz)
        if (halfH < 0.001) return null
        const sx = vx / halfH
        const sy = vy / halfH
        const px = (sx * projScale / aspect + 1) / 2 * canvas.width
        const py = (-sy * projScale + 1) / 2 * canvas.height
        return { x: px, y: py }
      }

      var rawPoints
      var circumpolar = false
      if (recalc || !this._orbitTrailCache) {
        const steps = 192
        rawPoints = []
        const lat = obs.latitude
        const isSolarSystemObj = isSatellite || objType === 'Pla' || objType === 'DPl' || objType === 'Moo' || objType === 'Com' || objType === 'MPl' || objType === 'SSO'
        if (!isSolarSystemObj) {
          try {
            const radec0 = obj.getInfo('radec')
            if (radec0) {
              const dec = Math.asin(radec0[2] / Math.sqrt(radec0[0] * radec0[0] + radec0[1] * radec0[1] + radec0[2] * radec0[2]))
              if (lat >= 0 && dec > Math.PI / 2 - lat) circumpolar = true
              if (lat < 0 && dec < -Math.PI / 2 - lat) circumpolar = true
              const poleDistance = Math.PI / 2 - Math.abs(dec)
              if (poleDistance < Math.abs(lat) + 5 * Math.PI / 180) return
            }
          } catch (e) { /* ignore */ }
        }
        swh._suppressValueChanged = true
        for (let i = 0; i <= steps; i++) {
          const t = tStart + (i / steps) * (tEnd - tStart)
          const mjd = startMjd + t / 24.0
          obs.utc = mjd
          try {
            const radec = obj.getInfo('radec')
            if (!radec) continue
            let alt = 1
            if (!circumpolar) {
              const observed = this.$stel.convertFrame(obs, 'ICRF', 'OBSERVED', radec)
              const od = Math.sqrt(observed[0] * observed[0] + observed[1] * observed[1] + observed[2] * observed[2])
              alt = od > 0 ? observed[2] / od : 0
              if (alt < -0.01) continue
            }
            const view = this.$stel.convertFrame(obs, 'ICRF', 'VIEW', radec)
            const pt = projectToScreen(view)
            if (!pt) continue
            rawPoints.push({ x: pt.x, y: pt.y, t: t, alt: alt })
          } catch (e) { continue }
        }
        obs.utc = currentUtc
        swh._suppressValueChanged = false
        // 计算 segments 拆分并一起缓存
        const cachedSegments = []
        let cseg = [rawPoints[0]]
        for (let i = 1; i < rawPoints.length; i++) {
          const dx = Math.abs(rawPoints[i].x - rawPoints[i - 1].x)
          const dy = Math.abs(rawPoints[i].y - rawPoints[i - 1].y)
          if (dx > canvas.width * 0.3 || dy > canvas.height * 0.3) {
            if (cseg.length >= 2) cachedSegments.push(cseg)
            cseg = [rawPoints[i]]
          } else {
            cseg.push(rawPoints[i])
          }
        }
        if (cseg.length >= 2) cachedSegments.push(cseg)
        this._orbitTrailCache = { points: rawPoints, circumpolar: circumpolar, segments: cachedSegments }
      } else {
        rawPoints = this._orbitTrailCache.points
        circumpolar = this._orbitTrailCache.circumpolar
      }

      if (rawPoints.length < 2) return

      const segments = this._orbitTrailCache.segments

      const baseFov = 1.2
      const fovScale = Math.max(0.6, Math.min(2.5, baseFov / fov))
      const ribbonWidth = 14 * dpr * fovScale
      const fontSize = Math.round(10 * dpr * fovScale)
      ctx.font = 'bold ' + fontSize + 'px Roboto, "Stellarium CJK", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const gapRatio = 0.03
      const cellDuration = isSatellite ? 1.0 / 60.0 : 1.0

      for (const segment of segments) {
        if (isSatellite) {
          ctx.strokeStyle = 'rgba(100, 255, 130, 0.8)'
          ctx.lineWidth = 2 * dpr * fovScale
          ctx.setLineDash([])
          ctx.beginPath()
          ctx.moveTo(segment[0].x, segment[0].y)
          for (let i = 1; i < segment.length; i++) {
            ctx.lineTo(segment[i].x, segment[i].y)
          }
          ctx.stroke()
          continue
        }

        const normals = []
        for (let i = 0; i < segment.length; i++) {
          let tx, ty
          if (i === 0) {
            tx = segment[1].x - segment[0].x
            ty = segment[1].y - segment[0].y
          } else if (i === segment.length - 1) {
            tx = segment[i].x - segment[i - 1].x
            ty = segment[i].y - segment[i - 1].y
          } else {
            tx = segment[i + 1].x - segment[i - 1].x
            ty = segment[i + 1].y - segment[i - 1].y
          }
          const len = Math.sqrt(tx * tx + ty * ty)
          if (len < 0.001) {
            normals.push({ nx: 0, ny: -1, angle: 0 })
          } else {
            normals.push({ nx: -ty / len, ny: tx / len, angle: Math.atan2(ty, tx) })
          }
        }

        const tMin = segment[0].t
        const tMax = segment[segment.length - 1].t

        const interpAt = (t) => {
          for (let i = 0; i < segment.length - 1; i++) {
            if (t >= segment[i].t && t <= segment[i + 1].t) {
              const f = (t - segment[i].t) / (segment[i + 1].t - segment[i].t)
              return {
                x: segment[i].x + f * (segment[i + 1].x - segment[i].x),
                y: segment[i].y + f * (segment[i + 1].y - segment[i].y),
                nx: normals[i].nx + f * (normals[i + 1].nx - normals[i].nx),
                ny: normals[i].ny + f * (normals[i + 1].ny - normals[i].ny),
                angle: normals[i].angle + f * (normals[i + 1].angle - normals[i].angle),
                alt: segment[i].alt + f * (segment[i + 1].alt - segment[i].alt)
              }
            }
          }
          return null
        }

        const firstCell = Math.ceil(tMin / cellDuration)
        const lastCell = Math.floor(tMax / cellDuration)
        const cellStart = circumpolar ? firstCell : firstCell - 1
        const cellEnd = circumpolar ? lastCell : lastCell + 1

        for (let c = cellStart; c <= cellEnd; c++) {
          const tCellStart = c * cellDuration + gapRatio * cellDuration / 2
          const tCellEnd = (c + 1) * cellDuration - gapRatio * cellDuration / 2

          if (tCellStart < tMin - 0.5 * cellDuration || tCellEnd > tMax + 0.5 * cellDuration) continue
          const clampedStart = Math.max(tCellStart, tMin)
          const clampedEnd = Math.min(tCellEnd, tMax)
          if (clampedEnd - clampedStart < 0.1 * cellDuration) continue

          const midT = (clampedStart + clampedEnd) / 2
          const isPast = midT <= currentHourFrac
          const isCurrent = c * cellDuration <= currentHourFrac && currentHourFrac < (c + 1) * cellDuration
          const isEdgeFade = !circumpolar && (c < firstCell || c >= lastCell)

          const pMidCheck = interpAt(midT)
          if (!pMidCheck) continue
          const midAlt = pMidCheck.alt

          // 非拱极星：中点在地平线下则跳过该单元格（防止错误着色）
          if (!circumpolar && midAlt < 0) continue

          let alpha = 0.4
          if (isEdgeFade) {
            alpha = Math.max(0, 0.4 * Math.min(1, (midAlt + 0.01) / 0.02))
            if (alpha < 0.02) continue
          }
          const isFirstCell = (c === cellStart)
          const isLastCell = (c === cellEnd)
          const isSecondCell = (c === cellStart + 1)
          const isSecondLastCell = (c === cellEnd - 1)
          if (isFirstCell) {
            alpha *= 0.25
          } else if (isLastCell) {
            alpha *= 0.25
          } else if (isSecondCell) {
            alpha *= 0.6
          } else if (isSecondLastCell) {
            alpha *= 0.6
          }

          if (isCurrent) {
            ctx.fillStyle = 'rgba(255, 230, 100, ' + (alpha + 0.1) + ')'
          } else if (isPast) {
            ctx.fillStyle = 'rgba(255, 100, 100, ' + alpha + ')'
          } else {
            ctx.fillStyle = 'rgba(100, 255, 130, ' + alpha + ')'
          }

          const subSteps = 8
          const hw = ribbonWidth / 2
          const topPts = []
          const botPts = []
          for (let s = 0; s <= subSteps; s++) {
            const t = clampedStart + (s / subSteps) * (clampedEnd - clampedStart)
            const p = interpAt(t)
            if (!p) continue
            topPts.push({ x: p.x + p.nx * hw, y: p.y + p.ny * hw })
            botPts.push({ x: p.x - p.nx * hw, y: p.y - p.ny * hw })
          }
          if (topPts.length < 2) continue

          ctx.beginPath()
          ctx.moveTo(topPts[0].x, topPts[0].y)
          for (let s = 1; s < topPts.length; s++) {
            ctx.lineTo(topPts[s].x, topPts[s].y)
          }
          for (let s = botPts.length - 1; s >= 0; s--) {
            ctx.lineTo(botPts[s].x, botPts[s].y)
          }
          ctx.closePath()
          ctx.fill()

          if (pMidCheck.x < -20 * dpr || pMidCheck.x > canvas.width + 20 * dpr) continue
          if (pMidCheck.y < -20 * dpr || pMidCheck.y > canvas.height + 20 * dpr) continue

          const textAlpha = (isEdgeFade || isFirstCell || isLastCell || isSecondCell || isSecondLastCell) ? Math.min(0.95, alpha * 2.5) : 0.95
          if (isCurrent) {
            ctx.fillStyle = 'rgba(255, 245, 200, ' + textAlpha + ')'
          } else if (isPast) {
            ctx.fillStyle = 'rgba(255, 220, 220, ' + textAlpha + ')'
          } else {
            ctx.fillStyle = 'rgba(220, 255, 230, ' + textAlpha + ')'
          }

          ctx.save()
          ctx.translate(pMidCheck.x, pMidCheck.y)
          let angle = pMidCheck.angle
          if (angle > Math.PI / 2) angle -= Math.PI
          if (angle < -Math.PI / 2) angle += Math.PI
          ctx.rotate(angle)
          let label
          if (isSatellite) {
            const totalMin = Math.round(c * cellDuration * 60)
            if (totalMin % 5 !== 0) { ctx.restore(); continue }
            const hh = ((Math.floor(totalMin / 60) % 24) + 24) % 24
            const mm = ((totalMin % 60) + 60) % 60
            label = hh + ':' + (mm < 10 ? '0' : '') + mm
          } else {
            const displayH = ((c % 24) + 24) % 24
            label = String(displayH)
          }
          ctx.fillText(label, 0, 0)
          ctx.restore()
        }
      }
    }
  },
  computed: {
    language: function () {
      return swh.currentLang
    },
    isOrbitBuild: function () {
      return process.env.BUILD_SCENE === 'orbit'
    },
    isPcBuild: function () {
      return process.env.BUILD_TARGET !== 'mobile'
    },
    observationMode: function () {
      return this.selectedObservationMode || (this.cameraFrame ? 'camera' : 'visual')
    },
    cameraOverlayVisible: function () {
      return this.observationMode === 'camera' && Boolean(this.cameraFrame?.visible)
    },
    storeCurrentLocation: function () {
      return this.$store.state.currentLocation
    },
    selectedObject: function () {
      return this.$store.state.selectedObject
    },
    stelSelectionId: function () {
      return this.$store.state.stel && this.$store.state.stel.selection ? this.$store.state.stel.selection : undefined
    },
    storeFov: function () {
      return this.$store.state.stel ? this.$store.state.stel.fov : 0
    }
  },
  watch: {
    language: function () {
      this.refreshMarkerLabels()
    },
    observationMode: function () {
      this.updateScopePointer()
    },
    cameraOverlayVisible: function (visible) {
      if (!visible) this.cancelCameraSnap()
    },
    '$store.state.initComplete': function (v) {
      if (v) {
        var that = this
        setTimeout(function () { that.showSplash = false }, 1500)
      }
    },
    storeCurrentLocation: function (loc) {
      if (this._locationAnimSource === 'bridge') return
      this.animateLocation(loc.lat, loc.lng, loc.alt)
    },
    $route: function () {
      // react to route changes...
      this.setStateFromQueryArgs()
    },
    storeFov: function () {
    },
    selectedObject: function (s) {
      var that = this
      if (this.selectionTimer) {
        clearInterval(this.selectionTimer)
        this.selectionTimer = null
      }
      if (!s) {
        sendToApp('starUnselected', {})
        this.clearOrbitTrail()
        if (this._constellationArtWasOff) {
          this.$stel.core.constellations.images_visible = false
          this._constellationArtWasOff = false
        }
        return
      }
      const isConstellation = s.types && s.types[0] === 'Con'
      if (isConstellation) {
        if (!this.$stel.core.constellations.images_visible) {
          this._constellationArtWasOff = true
          this.$stel.core.constellations.images_visible = true
        }
        this.$stel.zoomTo(60 * Math.PI / 180, 1.0)
        const self = this
        let retries = 0
        const pointToConstellation = function () {
          const obj = self.$stel.core.selection
          if (!obj) return
          const radec = obj.getInfo('radec')
          if (radec) {
            const obs = self.$stel.core.observer
            const azalt = self.$stel.c2s(self.$stel.convertFrame(obs, 'ICRF', 'OBSERVED', radec))
            const az = self.$stel.anp(azalt[0])
            const alt = self.$stel.anpm(azalt[1])
            self.$stel.core.observer.yaw = az
            self.$stel.core.observer.pitch = alt
          } else if (retries < 20) {
            retries++
            setTimeout(pointToConstellation, 100)
          }
        }
        setTimeout(pointToConstellation, 50)
      } else {
        if (this._constellationArtWasOff) {
          this.$stel.core.constellations.images_visible = false
          this._constellationArtWasOff = false
        }
      }
      this.sendSelectionUpdate()
      this.selectionTimer = setInterval(function () { that.sendSelectionUpdate() }, 1000)
      this.startOrbitTrail()
    },
    stelSelectionId: function (s) {
      if (!this.$stel.core.selection) {
        this.$store.commit('setSelectedObject', 0)
        return
      }
      const obj = this.$stel.core.selection
      const ss = obj.jsonData
      if (!ss.model_data) ss.model_data = {}
      ss.culturalNames = obj.culturalDesignations()
      let i
      for (i in ss.names) {
        if (ss.names[i].startsWith('GAIA')) {
          ss.names[i] = ss.names[i].replace(/^GAIA /, 'Gaia DR2 ')
        }
      }
      this.$store.commit('setSelectedObject', ss)
    }
  },
  beforeDestroy: function () {
    if (this._detachAppMessage) this._detachAppMessage()
    this.cancelCameraSnap()
    window.removeEventListener('pointermove', this.trackCameraSnapGesture)
    window.removeEventListener('pointerup', this.finishCameraSnapGesture)
    window.removeEventListener('pointercancel', this.cancelCameraSnap)
    window.removeEventListener('blur', this.cancelCameraSnap)
    // 停止主渲染循环
    this.stopCanvasLoop()
    // 取消所有动画 rAF
    if (this._timeAnimId) { cancelAnimationFrame(this._timeAnimId); this._timeAnimId = null }
    if (this._locationAnimId) { cancelAnimationFrame(this._locationAnimId); this._locationAnimId = null }
    if (this._calibAnimId) { cancelAnimationFrame(this._calibAnimId); this._calibAnimId = null }
    if (this._polarAnimId) { cancelAnimationFrame(this._polarAnimId); this._polarAnimId = null }
    // 清除选中天体推送定时器
    if (this.selectionTimer) { clearInterval(this.selectionTimer); this.selectionTimer = null }
    // 释放缓存
    this._orbitTrailCache = null
    this._lastOrbitTime = null
    this._orbitTrailView = null
    // 清理望远镜指针和星体标记图层对象
    if (this.scopePointer && this.scopeLayer) {
      try { this.scopeLayer.remove(this.scopePointer) } catch (e) { /* ignore */ }
      this.scopePointer = null
    }
    if (this.starMarkers) {
      for (var i = 0; i < this.starMarkers.length; i++) {
        if (this.starMarkers[i].pointer && this.scopeLayer) {
          try { this.scopeLayer.remove(this.starMarkers[i].pointer) } catch (e) { /* ignore */ }
          this.starMarkers[i].pointer = null
        }
      }
    }
  },
  mounted: function () {
    var that = this
    window.addEventListener('pointermove', this.trackCameraSnapGesture, { passive: true })
    window.addEventListener('pointerup', this.finishCameraSnapGesture)
    window.addEventListener('pointercancel', this.cancelCameraSnap)
    window.addEventListener('blur', this.cancelCameraSnap)
    this._timeAnimId = null
    this._locationAnimId = null
    this._locationAnimSource = null
    this._pendingScopeRa = null
    this._pendingScopeDec = null
    this._scopeUpdateScheduled = false

    for (const i in this.$stellariumWebPlugins()) {
      const plugin = this.$stellariumWebPlugins()[i]
      if (plugin.onAppMounted) {
        plugin.onAppMounted(that)
      }
    }

    import('@/assets/js/stellarium-web-engine.wasm').then(f => {
      // Initialize the StelWebEngine viewer singleton
      // After this call, the StelWebEngine state will always be available in vuex store
      // in the $store.stel object in a reactive way (useful for vue components).
      // To modify the state of the StelWebEngine, it's enough to call/set values directly on the $stel object
      try {
        return swh.initStelWebEngine(that.$store, f.default, that.$refs.stelCanvas, !that.$route.query.sc, function () {
          swh.fontsReady = false
          that.loadChartFonts()
          that.$stel.core.constellations.show_only_pointed = true
          that.$stel.core.constellations.lines_visible = true
          that.$stel.core.constellations.labels_visible = true
          that.$stel.core.atmosphere.visible = that.isOrbitBuild && that.$route.query.atmosphere !== '0'
          that.$stel.core.lines.meridian.visible = true

          that.setStateFromQueryArgs()
          that.guiComponent = 'Gui'
          that.$store.commit('setValue', { varName: 'initComplete', newValue: true })

          setTimeout(() => { swh.loadOfflineNames() }, 1000)
          setTimeout(() => { swh.buildLocalSearchIndex() }, 5000)

          if (that.isOrbitBuild) that.initMount()
          that.initScopePointer()
          that.startCanvasLoop()
          // --- Bridge 命令处理 ---
          that._detachAppMessage = onAppMessage(function (msg) {
            if (that.isOrbitBuild && that.handleMountCommand(msg.data)) return
            if (msg.data.command === 'setScopePosition') {
              if (that.isOrbitBuild) that.mount.demo = false
              if (msg.data.visible !== undefined) {
                that.scopeVisible = msg.data.visible
                that.updateScopePointer()
              }
              if (Number.isFinite(msg.data.ra) && Number.isFinite(msg.data.dec)) {
                that._pendingScopeRa = msg.data.ra
                that._pendingScopeDec = msg.data.dec
                if (!that._scopeUpdateScheduled) {
                  that._scopeUpdateScheduled = true
                  requestAnimationFrame(function () {
                    that._scopeUpdateScheduled = false
                    if (that._pendingScopeRa !== null) {
                      that.updateScopePointer(that._pendingScopeRa, that._pendingScopeDec)
                      that._pendingScopeRa = null
                      that._pendingScopeDec = null
                    }
                  })
                }
              }
            } else if (msg.data && msg.data.command === 'setLocation') {
              that._locationAnimSource = 'bridge'
              that.$store.commit('setCurrentLocation', {
                short_name: 'Custom',
                country: '',
                street_address: '',
                lat: msg.data.lat,
                lng: msg.data.lng,
                alt: msg.data.alt || 0,
                accuracy: 1
              })
              if (msg.data.animate === false) {
                const DD2R = Math.PI / 180
                that.$stel.core.observer.latitude = msg.data.lat * DD2R
                that.$stel.core.observer.longitude = msg.data.lng * DD2R
                if (msg.data.alt !== undefined) that.$stel.core.observer.elevation = msg.data.alt
              } else {
                that.animateLocation(msg.data.lat, msg.data.lng, msg.data.alt, { duration: msg.data.duration })
              }
              that.$nextTick(function () { that._locationAnimSource = null })
            } else if (msg.data && msg.data.command === 'setTime') {
              const d = new Date(msg.data.timestamp)
              const targetMjd = d.getMJD()
              if (msg.data.animate === false) {
                that.$stel.core.observer.utc = targetMjd
                that.$stel.core.time_speed = 1
              } else {
                that.animateTime(targetMjd, { duration: msg.data.duration })
              }
            } else if (msg.data && msg.data.command === 'setTimeSpeed') {
              that.$stel.core.time_speed = msg.data.speed
            } else if (msg.data && msg.data.command === 'setFov') {
              var duration = msg.data.duration !== undefined ? msg.data.duration : 1.0
              that.$stel.zoomTo(msg.data.fov * Math.PI / 180, duration)
            } else if (msg.data && msg.data.command === 'setViewDirection') {
              const DD2R = Math.PI / 180
              that.$stel.core.observer.yaw = msg.data.az * DD2R
              that.$stel.core.observer.pitch = msg.data.alt * DD2R
            } else if (msg.data && msg.data.command === 'setDisplaySettings') {
              const s = msg.data
              if (typeof s.meteorShowers === 'boolean') that.$store.commit('setValue', { varName: 'showMeteorShowers', newValue: s.meteorShowers })
              if (s.atmosphere !== undefined) that.$stel.core.atmosphere.visible = s.atmosphere
              if (s.landscape !== undefined) that.$stel.core.landscapes.visible = s.landscape
              if (that.isOrbitBuild && typeof s.mountVisible === 'boolean') that.setMountVisible(s.mountVisible)
              if (s.constellationLines !== undefined) {
                that.$stel.core.constellations.lines_visible = s.constellationLines
                that.$stel.core.constellations.labels_visible = s.constellationLines
              }
              if (s.constellationArt !== undefined) that.$stel.core.constellations.images_visible = s.constellationArt
              if (s.constellationOnlyPointed !== undefined) that.$stel.core.constellations.show_only_pointed = s.constellationOnlyPointed
              if (s.azimuthalGrid !== undefined) that.$stel.core.lines.azimuthal.visible = s.azimuthalGrid
              if (s.equatorialGrid !== undefined) that.$stel.core.lines.equatorial_jnow.visible = s.equatorialGrid
              if (s.equatorialJ2000Grid !== undefined) that.$stel.core.lines.equatorial.visible = s.equatorialJ2000Grid
              if (s.dsos !== undefined) that.$stel.core.dsos.visible = s.dsos
              if (s.orbitTrail !== undefined) that.$store.commit('setValue', { varName: 'showOrbitTrail', newValue: s.orbitTrail })
              if (s.calibrationZones !== undefined) {
                that.$store.commit('setValue', { varName: 'showCalibrationZones', newValue: s.calibrationZones })
                if (s.calibrationZones) {
                  if (that._calibAnimId) { cancelAnimationFrame(that._calibAnimId); that._calibAnimId = null }
                  that.$stel.zoomTo(90 * Math.PI / 180, 1.5)
                  const targetYaw = Math.PI
                  const targetPitch = 45 * Math.PI / 180
                  const startYaw = targetYaw + ((that.$stel.core.observer.yaw - targetYaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI
                  const startPitch = that.$stel.core.observer.pitch
                  const duration = 1500
                  const startTime = Date.now()
                  const animate = function () {
                    const elapsed = Date.now() - startTime
                    const t = Math.min(elapsed / duration, 1)
                    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
                    that.$stel.core.observer.yaw = startYaw + (targetYaw - startYaw) * ease
                    that.$stel.core.observer.pitch = startPitch + (targetPitch - startPitch) * ease
                    if (t < 1) { that._calibAnimId = requestAnimationFrame(animate) } else { that._calibAnimId = null }
                  }
                  that._calibAnimId = requestAnimationFrame(animate)
                }
              }
              if (s.milkyway !== undefined) that.$stel.core.milkyway.visible = s.milkyway
              if (s.polarAlignZone !== undefined) {
                that.$store.commit('setValue', { varName: 'showPolarAlignZone', newValue: s.polarAlignZone })
                if (s.polarAlignZone) {
                  if (that._polarAnimId) { cancelAnimationFrame(that._polarAnimId); that._polarAnimId = null }
                  that.$stel.zoomTo(90 * Math.PI / 180, 1.5)
                  const targetYaw = Math.PI
                  const targetPitch = 45 * Math.PI / 180
                  const startYaw = targetYaw + ((that.$stel.core.observer.yaw - targetYaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI
                  const startPitch = that.$stel.core.observer.pitch
                  const duration = 1500
                  const startTime = Date.now()
                  const animate = function () {
                    const elapsed = Date.now() - startTime
                    const t = Math.min(elapsed / duration, 1)
                    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
                    that.$stel.core.observer.yaw = startYaw + (targetYaw - startYaw) * ease
                    that.$stel.core.observer.pitch = startPitch + (targetPitch - startPitch) * ease
                    if (t < 1) { that._polarAnimId = requestAnimationFrame(animate) } else { that._polarAnimId = null }
                  }
                  that._polarAnimId = requestAnimationFrame(animate)
                }
              }
              if (s.meridian !== undefined) that.$stel.core.lines.meridian.visible = s.meridian
              if (s.ecliptic !== undefined) that.$stel.core.lines.ecliptic.visible = s.ecliptic
              if (s.bortle !== undefined) that.$stel.core.bortle_index = s.bortle
              if (s.starScale !== undefined) that.$stel.core.star_linear_scale = s.starScale
              if (s.starRelativeScale !== undefined) that.$stel.core.star_relative_scale = s.starRelativeScale
              if (s.limitMag !== undefined) that.$stel.core.display_limit_mag = s.limitMag
              if (s.scopePointer !== undefined) {
                that.scopeVisible = s.scopePointer
                that.updateScopePointer()
              }
            } else if (msg.data && msg.data.command === 'searchAndGoto') {
              const name = msg.data.name
              const tryNames = [name]
              if (!name.startsWith('NAME ')) tryNames.push('NAME ' + name)
              if (/^M\d+$/i.test(name)) tryNames.push('M ' + name.slice(1))
              if (/^NGC\d+$/i.test(name)) tryNames.push('NGC ' + name.slice(3))
              if (/^IC\d+$/i.test(name)) tryNames.push('IC ' + name.slice(2))
              if (/^HIP\d+$/i.test(name)) tryNames.push('HIP ' + name.slice(3))
              if (/^NORAD\s*\d+$/i.test(name)) tryNames.push('NORAD ' + name.replace(/^NORAD\s*/i, ''))
              let obj = null
              for (let i = 0; i < tryNames.length; i++) {
                obj = that.$stel.getObj(tryNames[i])
                if (obj) break
              }
              if (!obj) {
                const results = swh.queryLocalSearch(name, 1)
                if (results.length > 0) {
                  if (results[0]._sweObj) {
                    obj = results[0]._sweObj
                  } else if (results[0].model === 'tle_satellite') {
                    const norad = results[0].norad || (results[0].model_data && results[0].model_data.norad_number)
                    if (norad) obj = that.$stel.getObj('NORAD ' + norad)
                  }
                }
              }
              if (obj) {
                swh.setSweObjAsSelection(obj)
              }
            } else if (msg.data && msg.data.command === 'dumpNames') {
              const obs = that.$stel.core.observer
              const allNames = []
              const modules = ['planets', 'stars', 'dsos', 'minor_planets', 'comets', 'constellations']
              for (const mod of modules) {
                const m = that.$stel.core[mod]
                if (!m || !m.listObjs) continue
                try {
                  const maxMag = (mod === 'stars') ? 7.0 : 99
                  const objs = m.listObjs(obs, maxMag, () => true)
                  for (const obj of objs) {
                    const names = obj.designations()
                    if (names && names.length > 0) {
                      allNames.push({ module: mod, names: names })
                    }
                  }
                } catch (e) { /* skip */ }
              }
              sendToApp('nameDump', allNames)
            } else if (msg.data && msg.data.command === 'search') {
              const query = msg.data.query || ''
              const limit = msg.data.limit || 10
              const results = swh.queryLocalSearch(query, limit)
              sendToApp('searchResults', results.map(function (r) {
                return {
                  names: r.names,
                  localNames: r.localNames || null,
                  displayName: r.displayName,
                  match: r.match,
                  types: r.types,
                  typeName: swh.nameForSkySourceType(r.types[0]),
                  icon: swh.iconForSkySource(r)
                }
              }))
            } else if (msg.data && msg.data.command === 'getVisibleObjects') {
              const stel = that.$stel
              const obs = stel.core.observer
              const results = []

              const planetNames = ['NAME Mercury', 'NAME Venus', 'NAME Mars', 'NAME Jupiter', 'NAME Saturn', 'NAME Moon']
              for (let i = 0; i < planetNames.length; i++) {
                const obj = stel.getObj(planetNames[i])
                if (!obj) continue
                const radec = obj.getInfo('radec')
                if (!radec) continue
                const azalt = stel.c2s(stel.convertFrame(obs, 'ICRF', 'OBSERVED', radec))
                const alt = stel.anpm(azalt[1]) * 180 / Math.PI
                if (alt > 0) {
                  const az = stel.anp(azalt[0]) * 180 / Math.PI
                  const vmag = obj.getInfo('vmag')
                  const posCIRS = stel.convertFrame(obs, 'ICRF', 'JNOW', radec)
                  const radecCIRS = stel.c2s(posCIRS)
                  const ra = stel.anp(radecCIRS[0]) * 180 / Math.PI
                  const dec = stel.anpm(radecCIRS[1]) * 180 / Math.PI
                  results.push({
                    name: swh.cleanupOneSkySourceName(obj.designations()[0]),
                    names: obj.designations(),
                    type: 'Planet',
                    icon: swh.iconForSkySourceTypes(['Pla']),
                    ra: ra,
                    dec: dec,
                    az: az,
                    alt: alt,
                    magnitude: isNaN(vmag) ? null : vmag
                  })
                }
              }

              for (let m = 1; m <= 110; m++) {
                const obj = stel.getObj('M ' + m)
                if (!obj) continue
                const radec = obj.getInfo('radec')
                if (!radec) continue
                const azalt = stel.c2s(stel.convertFrame(obs, 'ICRF', 'OBSERVED', radec))
                const alt = stel.anpm(azalt[1]) * 180 / Math.PI
                if (alt > 0) {
                  const az = stel.anp(azalt[0]) * 180 / Math.PI
                  const vmag = obj.getInfo('vmag')
                  const posCIRS = stel.convertFrame(obs, 'ICRF', 'JNOW', radec)
                  const radecCIRS = stel.c2s(posCIRS)
                  const ra = stel.anp(radecCIRS[0]) * 180 / Math.PI
                  const dec = stel.anpm(radecCIRS[1]) * 180 / Math.PI
                  const names = obj.designations()
                  const otype = obj.getInfo('type') || 'dso'
                  results.push({
                    name: 'M ' + m,
                    names: names,
                    type: swh.nameForSkySourceType(otype),
                    icon: swh.iconForSkySourceTypes([otype]),
                    ra: ra,
                    dec: dec,
                    az: az,
                    alt: alt,
                    magnitude: isNaN(vmag) ? null : vmag
                  })
                }
              }

              results.sort(function (a, b) { return b.alt - a.alt })
              sendToApp('visibleObjects', results)
            } else if (msg.data && msg.data.command === 'getPlanetsVisibility') {
              const stel = that.$stel
              const names = ['NAME Sun', 'NAME Moon', 'NAME Mercury', 'NAME Venus', 'NAME Mars', 'NAME Jupiter', 'NAME Saturn']
              const sun = stel.getObj('NAME Sun')

              let u = that.$store.state.stel.observer.utc
              if (u < sun.rise) u = u - 1
              const startD = new Date()
              startD.setMJD(u)
              const startMoment = Moment.utc(startD).local()
              startMoment.hours(12).minutes(0).seconds(0)
              const endMoment = new Moment(startMoment).add(1, 'd')

              const mjdToISO = function (mjd) {
                const d = new Date()
                d.setMJD(mjd)
                return d.toISOString()
              }

              const planets = []
              for (let i = 0; i < names.length; i++) {
                const obj = stel.getObj(names[i])
                if (!obj) continue
                const vis = obj.computeVisibility()
                const entry = { name: swh.cleanupOneSkySourceName(obj.designations()[0]) }
                if (vis && vis.length > 0 && vis[0].rise != null) {
                  entry.rise = vis[0].rise
                  entry.set = vis[0].set
                  entry.riseTime = mjdToISO(vis[0].rise)
                  entry.setTime = mjdToISO(vis[0].set)
                } else {
                  entry.rise = null
                  entry.set = null
                  entry.riseTime = null
                  entry.setTime = null
                }
                planets.push(entry)
              }

              const sunAltitudes = []
              const obs = stel.core.observer.clone()
              const sampleMoment = new Moment(startMoment)
              for (let i = 0; i < 25; i++) {
                obs.utc = sampleMoment.toDate().getMJD()
                const azalt = stel.convertFrame(obs, 'ICRF', 'OBSERVED', sun.getInfo('radec', obs))
                const alt = stel.anpm(stel.c2s(azalt)[1]) * 180.0 / Math.PI
                sunAltitudes.push({ hour: i, altitude: alt })
                sampleMoment.add(1, 'hours')
              }
              obs.destroy()

              sendToApp('planetsVisibility', {
                startDate: startMoment.toISOString(),
                endDate: endMoment.toISOString(),
                planets: planets,
                sunAltitudes: sunAltitudes
              })
            } else if (msg.data && msg.data.command === 'setLanguage') {
              swh.setLanguage(msg.data.lang)
            } else if (msg.data && msg.data.command === 'setScopeSize') {
              const fov = msg.data.fov
              if (fov !== undefined && fov > 0) {
                that.scopeFov = fov
                if (that.scopeRa !== null && that.scopeVisible) {
                  that.updateScopePointer()
                }
              }
            } else if (msg.data && msg.data.command === 'setCameraFrame') {
              that.setCameraFrame(msg.data)
            } else if (msg.data && msg.data.command === 'setObservationMode') {
              that.setObservationMode(msg.data.mode)
            } else if (msg.data && msg.data.command === 'setCameraMountMode') {
              that.setCameraMountMode(msg.data.mode)
            } else if (msg.data && msg.data.command === 'setCameraAutoSnap') {
              that.setCameraAutoSnap(msg.data.enabled)
            } else if (msg.data && msg.data.command === 'setStarMarker') {
              const id = msg.data.id
              if (id < 1 || id > 5) return
              const marker = that.starMarkers[id - 1]
              if (msg.data.visible !== undefined) {
                marker.visible = msg.data.visible
              }
              if (msg.data.ra !== undefined && msg.data.dec !== undefined) {
                marker.ra = msg.data.ra
                marker.dec = msg.data.dec
                if (marker.visible === false) marker.visible = true
              }
              if (msg.data.fov !== undefined && msg.data.fov > 0) {
                marker.fov = msg.data.fov
              }
              that.updateStarMarker(id - 1)
            } else if (msg.data && msg.data.command === 'getState') {
              var R2DD = 180 / Math.PI
              var d = new Date()
              d.setMJD(that.$stel.core.observer.utc)
              sendToApp('state', {
                time: {
                  utc: d.toISOString(),
                  mjd: that.$stel.core.observer.utc,
                  speed: that.$stel.core.time_speed
                },
                location: {
                  lat: that.$stel.core.observer.latitude * R2DD,
                  lng: that.$stel.core.observer.longitude * R2DD,
                  alt: that.$stel.core.observer.elevation
                },
                view: {
                  az: that.$stel.core.observer.yaw * R2DD,
                  alt: that.$stel.core.observer.pitch * R2DD,
                  fov: that.$stel.core.fov * R2DD
                },
                observationMode: that.observationMode,
                cameraMountMode: that.cameraMountMode,
                cameraAutoSnap: that.cameraAutoSnap,
                cameraFrame: that.cameraFrame,
                display: {
                  meteorShowers: that.$store.state.showMeteorShowers,
                  atmosphere: that.$stel.core.atmosphere.visible,
                  landscape: that.$stel.core.landscapes.visible,
                  mountVisible: that.isOrbitBuild && that.mount.visible,
                  constellationLines: that.$stel.core.constellations.lines_visible,
                  constellationArt: that.$stel.core.constellations.images_visible,
                  constellationOnlyPointed: that.$stel.core.constellations.show_only_pointed,
                  azimuthalGrid: that.$stel.core.lines.azimuthal.visible,
                  equatorialGrid: that.$stel.core.lines.equatorial_jnow.visible,
                  equatorialJ2000Grid: that.$stel.core.lines.equatorial.visible,
                  dsos: that.$stel.core.dsos.visible,
                  milkyway: that.$stel.core.milkyway.visible,
                  meridian: that.$stel.core.lines.meridian.visible,
                  ecliptic: that.$stel.core.lines.ecliptic.visible,
                  orbitTrail: that.$store.state.showOrbitTrail,
                  calibrationZones: that.$store.state.showCalibrationZones,
                  polarAlignZone: that.$store.state.showPolarAlignZone,
                  scopePointer: that.scopeVisible || false
                },
                stars: {
                  bortle: that.$stel.core.bortle_index,
                  starScale: that.$stel.core.star_linear_scale,
                  starRelativeScale: that.$stel.core.star_relative_scale,
                  limitMag: that.$stel.core.display_limit_mag
                },
                language: that.language,
                fontStatus: that.fontStatus,
                chineseSkyLabels: swh.fontsReady
              })
            }
          })

          for (const i in that.$stellariumWebPlugins()) {
            const plugin = that.$stellariumWebPlugins()[i]
            if (plugin.onEngineReady) {
              plugin.onEngineReady(that)
            }
          }

          if (!that.dataSourceInitDone) {
            // Set all default data sources
            const core = that.$stel.core
            core.stars.addDataSource({ url: process.env.BASE_URL + 'skydata/stars' })

            // Allow to specify a custom path for sky culture data
            if (that.$route.query.sc) {
              const key = that.$route.query.sc.substring(that.$route.query.sc.lastIndexOf('/') + 1)
              core.skycultures.addDataSource({ url: that.$route.query.sc, key: key })
              core.skycultures.current_id = key
            } else {
              core.skycultures.addDataSource({ url: process.env.BASE_URL + 'skydata/skycultures/western', key: 'western' })
            }

            core.dsos.addDataSource({ url: process.env.BASE_URL + 'skydata/dso' })
            if (process.env.OPTIONAL_SURVEYS.includes('dss/v1')) core.dss.addDataSource({ url: process.env.BASE_URL + 'skydata/dss/v1' })
            if (that.isOrbitBuild) core.landscapes.visible = true
            else core.landscapes.addDataSource({ url: process.env.BASE_URL + 'skydata/landscapes/guereins', key: 'guereins' })
            core.milkyway.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/milkyway' })
            core.minor_planets.addDataSource({ url: process.env.BASE_URL + 'skydata/mpcorb.dat', key: 'mpc_asteroids' })
            core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/moon', key: 'moon' })
            core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/sun', key: 'sun' })
            if (process.env.OPTIONAL_SURVEYS.includes('surveys/sso/mercury')) core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/mercury', key: 'mercury' })
            if (process.env.OPTIONAL_SURVEYS.includes('surveys/sso/venus')) core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/venus', key: 'venus' })
            if (process.env.OPTIONAL_SURVEYS.includes('surveys/sso/mars')) core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/mars', key: 'mars' })
            if (process.env.OPTIONAL_SURVEYS.includes('surveys/sso/jupiter')) core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/jupiter', key: 'jupiter' })
            if (process.env.OPTIONAL_SURVEYS.includes('surveys/sso/saturn')) core.planets.addDataSource({ url: process.env.BASE_URL + 'skydata/surveys/sso/saturn', key: 'saturn' })
            core.comets.addDataSource({ url: process.env.BASE_URL + 'skydata/CometEls.txt', key: 'mpc_comets' })
            core.satellites.addDataSource({ url: process.env.BASE_URL + 'skydata/tle_satellite.jsonl.gz', key: 'jsonl/sat' })
          }
          sendToApp('engineReady', { language: that.language, fontStatus: that.fontStatus })
        })
      } catch (e) {
        this.reportEngineLoadError(e)
      }
    }).catch(this.reportEngineLoadError)
  }
}
</script>

<style>

a {
  color: #82b1ff;
}

a:link {
  text-decoration-line: none;
}

.divider_menu {
  margin-top: 8px;
  margin-bottom: 8px;
}

html {
  overflow-y: visible;
}

html, body, #app {
  overflow-y: visible!important;
  overflow-x: visible;
  position: fixed!important;
  width: 100%;
  height: 100%;
  padding: 0!important;
  font-size: 14px;
}

.fullscreen {
  overflow-y: hidden;
  position: fixed;
  width: 100%;
  height: 100%;
  padding: 0!important;
}

.click-through {
  pointer-events: none;
}

.get-click {
  pointer-events: all;
}

.dialog {
  background: transparent;
}

.menu__content {
  background-color: transparent!important;
}

#stel {height: 100%; width: 100%; position: absolute;}
#stel-canvas {z-index: -10; width: 100%; height: 100%; touch-action: none;}
#orbit-canvas, #camera-canvas {position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 1;}

.retry-model {
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(44, 44, 46, 0.92);
  color: white;
  padding: 7px 12px;
  border-radius: 6px;
  z-index: 4;
}

.view-mode-controls {
  position: absolute;
  top: 64px;
  left: 16px;
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  max-width: calc(100% - 32px);
  gap: 8px;
}

.observation-mode {
  display: flex;
  border-radius: 6px;
  overflow: hidden;
  background: rgba(44, 44, 46, 0.92);
  font-size: 13px;
}

.observation-mode button { padding: 5px 10px; color: #ccc; }
.observation-mode button[aria-pressed="true"] { background: #185539; color: #fff; }
.observation-mode button:focus-visible { outline: 2px solid #00ff57; outline-offset: -2px; }

.right_panel {
  padding-right: 400px;
}

.v-btn {
  margin-left: 8px;
  margin-right: 8px;
  margin-top: 6px;
  margin-bottom: 6px;
}

.v-application--wrap {
  min-height: 100%!important;
}

.splash-screen {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: #1E1E1E;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}

.splash-spinner {
  width: 40px;
  height: 40px;
  border: 3px solid rgba(255,255,255,0.15);
  border-top-color: rgba(255,255,255,0.8);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.splash-fade-leave-active {
  transition: opacity 0.8s ease;
}

.splash-fade-leave-to {
  opacity: 0;
}

</style>
