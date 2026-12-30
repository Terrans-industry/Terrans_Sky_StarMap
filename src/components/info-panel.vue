<template>
  <div v-if="selectedObject" class="info-panel">
    <div class="info-header">
      <img v-if="iconSrc" :src="iconSrc" class="info-icon" />
      <div class="info-text">
        <div class="info-name">{{ displayName }}</div>
        <div class="info-type">{{ typeName }}</div>
      </div>
    </div>
    <div class="info-coords">
      <div class="coord-row">
        <span class="coord-pill"><span class="coord-label">RA</span><span class="coord-value">{{ raStr }}</span></span>
        <span class="coord-pill"><span class="coord-label">Dec</span><span class="coord-value">{{ decStr }}</span></span>
      </div>
      <div class="coord-row">
        <span class="coord-pill"><span class="coord-label">Alt</span><span class="coord-value">{{ altStr }}</span></span>
        <span class="coord-pill"><span class="coord-label">Az</span><span class="coord-value">{{ azStr }}</span></span>
      </div>
    </div>
    <div class="info-curve">
      <canvas ref="curveCanvas" class="curve-canvas"></canvas>
    </div>
  </div>
</template>

<script>
import swh from '@/assets/sw_helpers.js'

export default {
  data () {
    return {
      curvePoints: null,
      curveStartTime: null,
      updateTimer: null,
      raStr: '',
      decStr: '',
      altStr: '',
      azStr: ''
    }
  },
  computed: {
    selectedObject () {
      return this.$store.state.selectedObject
    },
    stelSelection () {
      return this.$store.state.stel && this.$store.state.stel.selection ? this.$store.state.stel.selection : undefined
    },
    displayName () {
      if (!this.selectedObject) return ''
      const names = this.selectedObject.names
      const primary = swh.preferredSkySourceName(names)
      const english = swh.preferredSkySourceName(names, 'en')
      return primary && english && primary !== english ? `${primary} (${english})` : primary || '?'
    },
    typeName () {
      if (!this.selectedObject || !this.selectedObject.types) return ''
      return swh.nameForSkySourceType(this.selectedObject.types[0])
    },
    iconSrc () {
      if (!this.selectedObject) return null
      return swh.iconForSkySource(this.selectedObject)
    }
  },
  watch: {
    selectedObject (s) {
      if (!s) {
        this.curvePoints = null
        this.raStr = ''
        this.decStr = ''
        this.altStr = ''
        this.azStr = ''
        if (this.updateTimer) { clearInterval(this.updateTimer); this.updateTimer = null }
        return
      }
      this.updateCoords()
      this.computeVisibilityCurve()
      this.$nextTick(() => this.drawCurve())
      if (this.updateTimer) clearInterval(this.updateTimer)
      this.updateTimer = setInterval(() => { this.updateCoords(); this.drawCurve() }, 1000)
    }
  },
  methods: {
    pad (n, len) {
      return String(n).padStart(len, '0')
    },
    updateCoords () {
      const obj = this.$stel.core.selection
      if (!obj) return
      const radec = obj.getInfo('radec')
      if (!radec) {
        this.raStr = ''
        this.decStr = ''
        this.altStr = ''
        this.azStr = ''
        return
      }
      const posCIRS = this.$stel.convertFrame(this.$stel.core.observer, 'ICRF', 'JNOW', radec)
      const radecCIRS = this.$stel.c2s(posCIRS)
      const ra = this.$stel.anp(radecCIRS[0])
      const raf = this.$stel.a2tf(ra, 0)
      this.raStr = this.pad(raf.hours, 2) + 'h' + this.pad(raf.minutes, 2) + 'm' + this.pad(raf.seconds, 2) + 's'
      const dec = this.$stel.anpm(radecCIRS[1])
      const decf = this.$stel.a2af(dec, 0)
      this.decStr = decf.sign + this.pad(decf.degrees, 2) + '°' + this.pad(decf.arcminutes, 2) + '′' + this.pad(decf.arcseconds, 2) + '″'
      const azalt = this.$stel.c2s(this.$stel.convertFrame(this.$stel.core.observer, 'ICRF', 'OBSERVED', radec))
      const alt = this.$stel.anpm(azalt[1])
      const altf = this.$stel.a2af(alt, 0)
      this.altStr = altf.sign + this.pad(altf.degrees, 2) + '°' + this.pad(altf.arcminutes, 2) + '′' + this.pad(altf.arcseconds, 2) + '″'
      const az = this.$stel.anp(azalt[0])
      const azf = this.$stel.a2af(az, 0)
      this.azStr = this.pad(azf.degrees, 3) + '°' + this.pad(azf.arcminutes, 2) + '′' + this.pad(azf.arcseconds, 2) + '″'
    },
    computeVisibilityCurve () {
      const obj = this.$stel.core.selection
      if (!obj) return
      const radec = obj.getInfo('radec')
      if (!radec) return
      const posCIRS = this.$stel.convertFrame(this.$stel.core.observer, 'ICRF', 'JNOW', radec)
      const radecCIRS = this.$stel.c2s(posCIRS)
      const raDeg = this.$stel.anp(radecCIRS[0]) * 180 / Math.PI
      const decDeg = this.$stel.anpm(radecCIRS[1]) * 180 / Math.PI

      const loc = this.$store.state.currentLocation
      const latDeg = loc.lat
      const lonDeg = loc.lng

      const now = new Date()
      let midnight
      if (now.getHours() < 12) {
        midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
      } else {
        const tomorrow = new Date(now)
        tomorrow.setDate(tomorrow.getDate() + 1)
        midnight = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 0, 0, 0)
      }
      const startTime = new Date(midnight.getTime() - 12 * 3600000)
      this.curveStartTime = startTime

      const points = []
      for (let i = 0; i <= 144; i++) {
        const timeMs = startTime.getTime() + i * 10 * 60000
        const d = new Date(timeMs)
        const year = d.getUTCFullYear()
        const month = d.getUTCMonth() + 1
        const day = d.getUTCDate()
        const utHours = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600
        const lst = this.computeLST(year, month, day, utHours, lonDeg)
        const raHours = raDeg / 15.0
        const ha = (lst - raHours) * 15.0 * Math.PI / 180.0
        const latRad = latDeg * Math.PI / 180.0
        const decRad = decDeg * Math.PI / 180.0
        const sinAlt = Math.sin(latRad) * Math.sin(decRad) + Math.cos(latRad) * Math.cos(decRad) * Math.cos(ha)
        const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * 180.0 / Math.PI
        points.push({ minuteOffset: i * 10, altitude: alt })
      }
      this.curvePoints = points
    },
    computeLST (year, month, day, utHours, lonDeg) {
      const y = month <= 2 ? year - 1 : year
      const m = month <= 2 ? month + 12 : month
      const a = Math.floor(y / 100.0)
      const b = 2 - a + Math.floor(a / 4.0)
      const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + utHours / 24.0 + b - 1524.5
      const t = (jd - 2451545.0) / 36525.0
      let gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * t * t - t * t * t / 38710000.0
      gmst = ((gmst % 360.0) + 360.0) % 360.0
      const lst = ((gmst + lonDeg) % 360.0 + 360.0) % 360.0
      return lst / 15.0
    },
    drawCurve () {
      if (!this.curvePoints || !this.$refs.curveCanvas) return
      const canvas = this.$refs.curveCanvas
      const dpr = window.devicePixelRatio || 1
      const rect = canvas.getBoundingClientRect()
      if (rect.width === 0) return
      canvas.width = rect.width * dpr
      canvas.height = rect.height * dpr
      const ctx = canvas.getContext('2d')
      ctx.scale(dpr, dpr)
      const w = rect.width
      const h = rect.height

      const padLeft = 30
      const padRight = 20
      const padTop = 10
      const padBottom = 34
      const plotLeft = padLeft
      const plotRight = w - padRight
      const plotTop = padTop
      const plotBottom = h - padBottom
      const plotWidth = plotRight - plotLeft
      const plotHeight = plotBottom - plotTop

      ctx.clearRect(0, 0, w, h)

      const horizonY = plotBottom - (90.0 / 180.0) * plotHeight
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(plotLeft, horizonY)
      ctx.lineTo(plotRight, horizonY)
      ctx.stroke()
      ctx.setLineDash([])

      const points = this.curvePoints
      ctx.lineWidth = 2
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1]
        const curr = points[i]
        const x1 = plotLeft + ((i - 1) / 144.0) * plotWidth
        const y1 = plotBottom - ((prev.altitude + 90.0) / 180.0) * plotHeight
        const x2 = plotLeft + (i / 144.0) * plotWidth
        const y2 = plotBottom - ((curr.altitude + 90.0) / 180.0) * plotHeight
        let color
        if (prev.altitude >= 0 && curr.altitude >= 0) {
          color = 'rgba(58,142,230,1)'
        } else if (prev.altitude < 0 && curr.altitude < 0) {
          color = 'rgba(232,68,90,1)'
        } else if (prev.altitude >= 0 && curr.altitude < 0) {
          color = 'rgba(58,142,230,0.6)'
        } else {
          color = 'rgba(232,68,90,0.6)'
        }
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }

      const labels = ['12:00', '16:00', '20:00', '00:00', '04:00', '08:00', '12:00']
      ctx.font = '10px Roboto, "Stellarium CJK", sans-serif'
      ctx.fillStyle = '#888888'
      ctx.textAlign = 'center'
      for (let i = 0; i <= 6; i++) {
        const x = plotLeft + (i / 6.0) * plotWidth
        ctx.fillText(labels[i], x, plotBottom + 16)
      }

      ctx.fillStyle = '#888888'
      ctx.textAlign = 'right'
      ctx.font = '9px Roboto, "Stellarium CJK", sans-serif'
      ctx.fillText('+90°', plotLeft - 4, plotTop + 4)
      ctx.fillText('0°', plotLeft - 4, horizonY + 3)
      ctx.fillText('-90°', plotLeft - 4, plotBottom + 3)

      if (this.curveStartTime) {
        const nowMs = Date.now()
        const offsetMin = (nowMs - this.curveStartTime.getTime()) / 60000
        if (offsetMin >= 0 && offsetMin <= 1440) {
          const idx = Math.floor(offsetMin / 10)
          const frac = (offsetMin % 10) / 10.0
          const i = Math.min(idx, 143)
          const alt1 = points[i].altitude
          const alt2 = points[i + 1].altitude
          const altNow = alt1 + (alt2 - alt1) * frac
          const xNow = plotLeft + (offsetMin / 1440.0) * plotWidth
          const yNow = plotBottom - ((altNow + 90.0) / 180.0) * plotHeight
          ctx.beginPath()
          ctx.arc(xNow, yNow, 6, 0, Math.PI * 2)
          ctx.fillStyle = '#E8445A'
          ctx.fill()
          ctx.beginPath()
          ctx.arc(xNow, yNow, 4, 0, Math.PI * 2)
          ctx.fillStyle = '#FFFFFF'
          ctx.fill()
        }
      }
    }
  },
  mounted () {
    this._onResize = () => { if (this.curvePoints) this.drawCurve() }
    window.addEventListener('resize', this._onResize)
  },
  beforeDestroy () {
    if (this.updateTimer) clearInterval(this.updateTimer)
    window.removeEventListener('resize', this._onResize)
  }
}
</script>

<style scoped>
.info-panel {
  position: absolute;
  bottom: 16px;
  left: 16px;
  width: 320px;
  background: rgba(44, 44, 46, 0.92);
  border-radius: 12px;
  padding: 10px 12px;
  pointer-events: auto;
  backdrop-filter: blur(8px);
  z-index: 5;
  font-family: Roboto, 'Stellarium CJK', sans-serif;
}
.info-header {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
}
.info-icon {
  width: 40px;
  height: 40px;
  margin-right: 10px;
  flex-shrink: 0;
}
.info-text {
  overflow: hidden;
}
.info-name {
  font-size: 15px;
  font-weight: 700;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.info-type {
  font-size: 12px;
  color: #aaaaaa;
  margin-top: 1px;
}
.info-coords {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 8px;
}
.coord-row {
  display: flex;
  gap: 5px;
}
.coord-pill {
  flex: 1;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: rgba(255,255,255,0.08);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 12px;
  color: #dddddd;
  font-family: Consolas, 'Courier New', monospace;
  white-space: nowrap;
}
.coord-label {
  color: #aaaaaa;
  margin-right: 6px;
  font-weight: 700;
}
.coord-value {
  color: #ffffff;
  font-weight: 700;
}
.info-curve {
  width: 100%;
  height: 95px;
}
.curve-canvas {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
