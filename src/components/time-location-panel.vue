<template>
  <div class="time-loc-panel">
    <span class="tl-time">{{ timeStr }}</span>
    <span class="tl-sep"></span>
    <span class="tl-coord">{{ latDir }} {{ latD }}°{{ latM }}′</span>
    <span class="tl-sep"></span>
    <span class="tl-coord">{{ lngDir }} {{ lngD }}°{{ lngM }}′</span>
  </div>
</template>

<script>
export default {
  data () {
    return {
      timeStr: '',
      latD: '0',
      latM: '00',
      lngD: '0',
      lngM: '00',
      latDir: 'N',
      lngDir: 'E',
      timer: null
    }
  },
  methods: {
    pad (n, len) {
      return String(n).padStart(len, '0')
    },
    update () {
      if (this.$stel && this.$stel.core) {
        const mjd = this.$stel.core.observer.utc
        const d = this.mjdToDate(mjd)
        this.timeStr = this.pad(d.getHours(), 2) + ':' + this.pad(d.getMinutes(), 2) + ':' + this.pad(d.getSeconds(), 2)
      } else {
        const now = new Date()
        this.timeStr = this.pad(now.getHours(), 2) + ':' + this.pad(now.getMinutes(), 2) + ':' + this.pad(now.getSeconds(), 2)
      }
      const observer = this.$stel?.core?.observer
      if (observer) {
        // Match the actual sky and polar axis, including the initial site.
        const lat = observer.latitude * 180 / Math.PI
        const lng = observer.longitude * 180 / Math.PI
        this.latDir = lat >= 0 ? 'N' : 'S'
        this.lngDir = lng >= 0 ? 'E' : 'W'
        const absLat = Math.abs(lat) + 1e-9
        const absLng = Math.abs(lng) + 1e-9
        this.latD = Math.floor(absLat)
        this.latM = this.pad(Math.floor((absLat - Math.floor(absLat)) * 60), 2)
        this.lngD = Math.floor(absLng)
        this.lngM = this.pad(Math.floor((absLng - Math.floor(absLng)) * 60), 2)
      }
    },
    mjdToDate (mjd) {
      const jd = mjd + 2400000.5
      const unixMs = (jd - 2440587.5) * 86400000
      return new Date(unixMs)
    }
  },
  mounted () {
    this.update()
    this.timer = setInterval(() => this.update(), 1000)
  },
  beforeDestroy () {
    if (this.timer) clearInterval(this.timer)
  }
}
</script>

<style scoped>
.time-loc-panel {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 5;
  pointer-events: auto;
  background: rgba(44, 44, 46, 0.92);
  border-radius: 8px;
  padding: 6px 14px;
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  gap: 12px;
}
.tl-time {
  font-size: 16px;
  font-weight: 700;
  color: #ffffff;
  font-family: Consolas, 'Courier New', monospace;
}
.tl-sep {
  width: 1px;
  height: 14px;
  background: rgba(255,255,255,0.2);
}
.tl-coord {
  font-size: 12px;
  color: #cccccc;
  font-family: Consolas, 'Courier New', monospace;
  font-weight: 700;
}
@media (max-width: 575px) {
  .time-loc-panel { width: 164px; padding: 4px 6px; justify-content: space-between; flex-wrap: wrap; gap: 1px; }
  .tl-time { width: 100%; text-align: center; font-size: 13px; }
  .tl-sep { display: none; }
  .tl-coord { font-size: 11px; }
}
</style>
