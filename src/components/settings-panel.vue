<template>
  <div class="settings-wrapper">
    <div v-if="showPanel" class="settings-panel">
      <div class="settings-row">
        <div class="toggle-btn" :class="{ active: azGrid }" @click="toggleAzGrid">
          <span class="indicator" :class="azGrid ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '地平网格' : 'Az Grid' }}</span>
        </div>
        <div class="toggle-btn" :class="{ active: eqGrid }" @click="toggleEqGrid">
          <span class="indicator" :class="eqGrid ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '赤道网格' : 'Eq Grid' }}</span>
        </div>
      </div>
      <div class="settings-row">
        <div class="toggle-btn" @click="cycleConLines">
          <span class="indicator" :class="conLinesState"></span>
          <span class="btn-label">{{ isZh ? '星座连线' : 'Lines' }}</span>
        </div>
        <div class="toggle-btn" :class="{ active: conArt }" @click="toggleConArt">
          <span class="indicator" :class="conArt ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '星座图案' : 'Art' }}</span>
        </div>
      </div>
      <div class="settings-row">
        <div class="toggle-btn" :class="{ active: meridian }" @click="toggleMeridian">
          <span class="indicator" :class="meridian ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '子午线' : 'Meridian' }}</span>
        </div>
        <div class="toggle-btn" :class="{ active: orbitTrail }" @click="toggleOrbitTrail">
          <span class="indicator" :class="orbitTrail ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '轨迹' : 'Trail' }}</span>
        </div>
      </div>
      <div class="settings-row">
        <div class="toggle-btn" :class="{ active: landscape }" @click="toggleLandscape">
          <span class="indicator" :class="landscape ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '地景' : 'Ground' }}</span>
        </div>
        <div class="toggle-btn" :class="{ active: atmosphere }" @click="toggleAtmosphere">
          <span class="indicator" :class="atmosphere ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '大气层' : 'Atmos' }}</span>
        </div>
      </div>
      <div class="settings-row stepper-row">
        <div class="stepper-btn" @click="bortleDec">−</div>
        <div class="stepper-label">{{ isZh ? '光污染' : 'Bortle' }} <span class="stepper-value">{{ bortle }}</span></div>
        <div class="stepper-btn" @click="bortleInc">+</div>
      </div>
      <div class="settings-row">
        <button type="button" class="toggle-btn" :aria-pressed="meteorShowers" @click="$store.commit('toggleBool', 'showMeteorShowers')">
          <span class="indicator" :class="meteorShowers ? 'on' : 'off'"></span>
          <span class="btn-label">{{ isZh ? '流星雨' : 'Meteor Showers' }}</span>
        </button>
      </div>
      <div class="settings-row stepper-row">
        <div class="stepper-btn" @click="fovDec">−</div>
        <div class="stepper-label">{{ isZh ? '赤道仪FOV' : 'Mount FOV' }} <span class="stepper-value">{{ fovDisplay }}°</span></div>
        <div class="stepper-btn" @click="fovInc">+</div>
      </div>
      <div v-if="mount" class="mount-settings">
        <div class="settings-row">
          <button type="button" class="toggle-btn" :aria-pressed="String(mount.visible)" @click="getApp().setMountVisible(!mount.visible)">
            <span class="indicator" :class="mount.visible ? 'on' : 'off'"></span>
            <span class="btn-label">{{ isZh ? '显示模型' : 'Show mount' }}</span>
          </button>
          <button v-if="mount.visible" type="button" class="toggle-btn" :aria-pressed="String(mount.line)" @click="mount.line = !mount.line">
            <span class="indicator" :class="mount.line ? 'on' : 'off'"></span>
            <span class="btn-label">{{ isZh ? '目标连线' : 'Pointing line' }}{{ mount.demo ? (isZh ? ' · 模拟' : ' · Demo') : '' }}</span>
          </button>
        </div>
        <label v-if="mount.visible">
          {{ isZh ? '架台模型' : 'Mount model' }}
          <select :value="mount.id" @change="getApp().setHomeModel($event.target.value)">
            <option value="EQ5">EQ5</option>
            <option value="HARMONIC">Harmonic</option>
            <option value="ALTAZ">Alt-Az</option>
            <option value="DOB">Dobsonian</option>
          </select>
        </label>
        <label v-for="axis in mount.visible ? modelAxes : []" :key="axis.key">
          <span>{{ axis.label }}</span>
          <input v-model.number="mount.pose[axis.key]" type="range" :min="axis.min" :max="axis.max" step="0.1" :aria-label="axis.label" />
          <output>{{ mount.pose[axis.key] == null ? '—' : Number(mount.pose[axis.key].toFixed(1)) + '°' }}</output>
        </label>
      </div>
    </div>
    <div class="settings-icon" @click="showPanel = !showPanel">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="white">
        <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.61 3.61 0 018.4 12 3.61 3.61 0 0112 8.4a3.61 3.61 0 013.6 3.6 3.61 3.61 0 01-3.6 3.6z"/>
      </svg>
    </div>
  </div>
</template>

<script>
import swh from '@/assets/sw_helpers.js'

export default {
  data () {
    return {
      showPanel: false
    }
  },
  computed: {
    mount () {
      return this.getApp()?.mount
    },
    modelAxes () {
      return ['EQ5', 'HARMONIC'].includes(this.mount.id)
        ? [
          { key: 'ra', label: this.isZh ? '赤经' : 'RA', min: -180, max: 180 },
          { key: 'dec', label: this.isZh ? '赤纬' : 'DEC', min: -180, max: 180 }
        ]
        : [
          { key: 'azimuth', label: this.isZh ? '方位' : 'Az', min: 0, max: 360 },
          { key: 'altitude', label: this.isZh ? '高度' : 'Alt', min: -90, max: 90 }
        ]
    },
    isZh () {
      return swh.currentLang === 'zh'
    },
    azGrid () {
      return this.$store.state.stel && this.$store.state.stel.lines && this.$store.state.stel.lines.azimuthal ? this.$store.state.stel.lines.azimuthal.visible : false
    },
    eqGrid () {
      return this.$store.state.stel && this.$store.state.stel.lines && this.$store.state.stel.lines.equatorial_jnow ? this.$store.state.stel.lines.equatorial_jnow.visible : false
    },
    conLines () {
      return this.$store.state.stel && this.$store.state.stel.constellations ? this.$store.state.stel.constellations.lines_visible : false
    },
    conOnlyPointed () {
      return this.$store.state.stel && this.$store.state.stel.constellations ? this.$store.state.stel.constellations.show_only_pointed : true
    },
    conLinesState () {
      if (!this.conLines) return 'off'
      if (this.conOnlyPointed) return 'warn'
      return 'on'
    },
    conArt () {
      return this.$store.state.stel && this.$store.state.stel.constellations ? this.$store.state.stel.constellations.images_visible : false
    },
    meridian () {
      return this.$store.state.stel && this.$store.state.stel.lines && this.$store.state.stel.lines.meridian ? this.$store.state.stel.lines.meridian.visible : false
    },
    orbitTrail () {
      return this.$store.state.showOrbitTrail || false
    },
    meteorShowers () {
      return this.$store.state.showMeteorShowers
    },
    landscape () {
      return this.$store.state.stel && this.$store.state.stel.landscapes ? this.$store.state.stel.landscapes.visible : false
    },
    atmosphere () {
      return this.$store.state.stel && this.$store.state.stel.atmosphere ? this.$store.state.stel.atmosphere.visible : false
    },
    bortle () {
      return this.$store.state.stel ? this.$store.state.stel.bortle_index : 3
    },
    scopeFov () {
      const app = this.getApp()
      return app ? app.scopeFov : 1.0
    },
    fovDisplay () {
      return Math.round(this.scopeFov)
    }
  },
  methods: {
    getApp () {
      let p = this.$parent
      while (p) {
        if (p.scopeFov !== undefined) return p
        p = p.$parent
      }
      return null
    },
    toggleAzGrid () {
      this.$stel.core.lines.azimuthal.visible = !this.azGrid
    },
    toggleEqGrid () {
      this.$stel.core.lines.equatorial_jnow.visible = !this.eqGrid
    },
    cycleConLines () {
      if (!this.conLines) {
        this.$stel.core.constellations.lines_visible = true
        this.$stel.core.constellations.labels_visible = true
        this.$stel.core.constellations.show_only_pointed = true
      } else if (this.conOnlyPointed) {
        this.$stel.core.constellations.show_only_pointed = false
      } else {
        this.$stel.core.constellations.lines_visible = false
        this.$stel.core.constellations.labels_visible = false
      }
    },
    toggleConArt () {
      this.$stel.core.constellations.images_visible = !this.conArt
    },
    toggleMeridian () {
      this.$stel.core.lines.meridian.visible = !this.meridian
    },
    toggleOrbitTrail () {
      this.$store.commit('setValue', { varName: 'showOrbitTrail', newValue: !this.orbitTrail })
    },
    toggleLandscape () {
      this.$stel.core.landscapes.visible = !this.landscape
    },
    toggleAtmosphere () {
      this.$stel.core.atmosphere.visible = !this.atmosphere
    },
    bortleInc () {
      const v = Math.min(9, this.bortle + 1)
      this.$stel.core.bortle_index = v
    },
    bortleDec () {
      const v = Math.max(1, this.bortle - 1)
      this.$stel.core.bortle_index = v
    },
    fovInc () {
      const app = this.getApp()
      if (!app) return
      app.scopeFov = Math.min(10, Math.round(app.scopeFov) + 1)
      app.updateScopePointer()
    },
    fovDec () {
      const app = this.getApp()
      if (!app) return
      app.scopeFov = Math.max(1, Math.round(app.scopeFov) - 1)
      app.updateScopePointer()
    }
  }
}
</script>

<style scoped>
.settings-wrapper {
  position: absolute;
  bottom: 16px;
  right: 16px;
  z-index: 5;
  pointer-events: auto;
}
.settings-icon {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(44, 44, 46, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  margin-left: auto;
  backdrop-filter: blur(8px);
  transition: background 0.2s;
}
.settings-icon:hover {
  background: rgba(66, 66, 68, 0.95);
}
.settings-panel {
  background: rgba(44, 44, 46, 0.92);
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 10px;
  backdrop-filter: blur(8px);
  min-width: 290px;
  max-height: calc(100vh - 96px);
  overflow-y: auto;
}
.mount-settings { border-top: 1px solid #ffffff20; padding-top: 7px; }
.mount-settings label { display: flex; align-items: center; gap: 8px; min-height: 33px; color: #eee; }
.mount-settings select { margin-left: auto; background: #424244; color: white; padding: 4px 8px; border-radius: 6px; appearance: auto; cursor: pointer; }
.mount-settings input { flex: 1; min-width: 0; accent-color: #4cd964; cursor: pointer; }
.mount-settings output { min-width: 58px; text-align: right; font-variant-numeric: tabular-nums; }
.settings-row {
  display: flex;
  gap: 6px;
  margin-bottom: 6px;
}
.settings-row:last-child {
  margin-bottom: 0;
}
.toggle-btn {
  flex: 1;
  display: flex;
  align-items: center;
  background: rgba(255,255,255,0.06);
  border-radius: 6px;
  padding: 9px 10px;
  cursor: pointer;
  transition: background 0.15s;
  user-select: none;
}
.toggle-btn:hover {
  background: rgba(255,255,255,0.12);
}
.indicator {
  width: 3px;
  height: 16px;
  border-radius: 2px;
  margin-right: 8px;
  flex-shrink: 0;
  transition: background 0.2s;
}
.indicator.on {
  background: #4CD964;
}
.indicator.warn {
  background: #FFCC00;
}
.indicator.off {
  background: #E8445A;
}
.btn-label {
  font-size: 15px;
  color: #ffffff;
  font-weight: 500;
}
.stepper-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0;
}
.stepper-btn {
  width: 34px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255,255,255,0.1);
  border-radius: 6px;
  color: #ffffff;
  font-size: 18px;
  font-weight: 700;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s;
}
.stepper-btn:hover {
  background: rgba(255,255,255,0.2);
}
.stepper-label {
  flex: 1;
  text-align: center;
  font-size: 15px;
  color: #cccccc;
}
.stepper-value {
  color: #ffffff;
  font-weight: 700;
}
</style>
