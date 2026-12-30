<template>
  <div class="search-wrapper">
    <div class="search-box">
      <svg class="search-icon" viewBox="0 0 24 24" width="18" height="18" fill="#888">
        <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>
      </svg>
      <input
        ref="input"
        v-model="query"
        type="text"
        :placeholder="$t('Search...')"
        class="search-input"
        @input="onInput"
        @focus="showResults = true"
        @keydown.escape="clearSearch"
      />
      <svg v-if="query" class="clear-icon" viewBox="0 0 24 24" width="16" height="16" fill="#888" @click="clearSearch">
        <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
      </svg>
    </div>
    <div v-if="showResults && results.length > 0" class="search-results">
      <div
        v-for="(item, idx) in results"
        :key="idx"
        class="result-item"
        @click="selectResult(item)"
      >
        <div class="result-left">
          <img v-if="item.icon" :src="item.icon" class="result-icon" />
          <span class="result-name">{{ item.displayName }}</span>
        </div>
        <div class="result-right">
          <svg v-if="item.visible" class="vis-icon" viewBox="0 0 24 24" width="18" height="18" fill="#4CD964">
            <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/>
          </svg>
          <svg v-else class="vis-icon" viewBox="0 0 24 24" width="18" height="18" fill="#E8445A">
            <path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 001 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/>
          </svg>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import swh from '@/assets/sw_helpers.js'

export default {
  data () {
    return {
      query: '',
      results: [],
      showResults: false,
      searchTimeout: null
    }
  },
  watch: {
    '$i18n.locale' () {
      if (this.query.trim()) this.doSearch()
    }
  },
  methods: {
    onInput () {
      if (this.searchTimeout) clearTimeout(this.searchTimeout)
      if (!this.query.trim()) {
        this.results = []
        return
      }
      this.searchTimeout = setTimeout(() => this.doSearch(), 200)
    },
    doSearch () {
      const q = this.query.trim()
      if (!q) { this.results = []; return }
      const raw = swh.queryLocalSearch(q, 5)
      this.results = raw.map(item => {
        const icon = swh.iconForSkySourceTypes(item.types)
        let visible = false
        if (item._sweObj) {
          const radec = item._sweObj.getInfo('radec')
          if (radec) {
            const azalt = this.$stel.c2s(this.$stel.convertFrame(this.$stel.core.observer, 'ICRF', 'OBSERVED', radec))
            const alt = this.$stel.anpm(azalt[1]) * 180 / Math.PI
            visible = alt > 0
          }
        }
        const names = item.model_data.norad_number ? ['NORAD ' + item.model_data.norad_number, ...item.names] : item.names
        return { displayName: item.displayName, icon, visible, names }
      })
      this.showResults = true
    },
    selectResult (item) {
      const obj = item.names.reduce((found, name) => found || this.$stel.getObj(name), null)
      if (obj) {
        this.$stel.core.selection = obj
        this.$stel.pointAndLock(obj, 0.5)
      }
      this.showResults = false
      this.query = ''
      this.results = []
    },
    clearSearch () {
      this.query = ''
      this.results = []
      this.showResults = false
    }
  },
  mounted () {
    this._onDocClick = (e) => {
      if (!this.$el.contains(e.target)) {
        this.showResults = false
      }
    }
    document.addEventListener('click', this._onDocClick)
  },
  beforeDestroy () {
    document.removeEventListener('click', this._onDocClick)
    if (this.searchTimeout) clearTimeout(this.searchTimeout)
  }
}
</script>

<style scoped>
.search-wrapper {
  position: absolute;
  top: 16px;
  left: 16px;
  z-index: 5;
  pointer-events: auto;
  width: 280px;
}
.search-box {
  display: flex;
  align-items: center;
  background: rgba(44, 44, 46, 0.92);
  border-radius: 8px;
  padding: 6px 10px;
  backdrop-filter: blur(8px);
}
.search-icon {
  flex-shrink: 0;
  margin-right: 8px;
}
.search-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  color: #ffffff;
  font-size: 14px;
  font-family: inherit;
}
.search-input::placeholder {
  color: #888888;
}
@media (max-width: 575px) {
  .search-wrapper { width: min(280px, calc(100vw - 206px)); }
  .search-results { width: min(280px, calc(100vw - 32px)); }
}
.clear-icon {
  flex-shrink: 0;
  cursor: pointer;
  margin-left: 6px;
}
.clear-icon:hover {
  fill: #ffffff;
}
.search-results {
  margin-top: 4px;
  background: rgba(44, 44, 46, 0.95);
  border-radius: 8px;
  overflow: hidden;
  backdrop-filter: blur(8px);
}
.result-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  cursor: pointer;
  transition: background 0.12s;
}
.result-item:hover {
  background: rgba(255, 255, 255, 0.1);
}
.result-left {
  display: flex;
  align-items: center;
  overflow: hidden;
}
.result-icon {
  width: 24px;
  height: 24px;
  margin-right: 10px;
  flex-shrink: 0;
}
.result-name {
  font-size: 14px;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.result-right {
  flex-shrink: 0;
  margin-left: 10px;
  display: flex;
  align-items: center;
}
.vis-icon {
  display: block;
}
</style>
