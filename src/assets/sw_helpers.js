// Stellarium Web - Copyright (c) 2022 - Stellarium Labs SRL
//
// This program is licensed under the terms of the GNU AGPL v3, or
// alternatively under a commercial licence.
//
// The terms of the AGPL v3 license can be found in the main directory of this
// repository.

import Vue from 'vue'
import _ from 'lodash'
import StelWebEngine from '@/assets/js/stellarium-web-engine.js'
import Moment from 'moment'
import skyTranslations from '@/assets/sky-translations-zh.js'
import { language, normalizeLanguage } from '@/language'

var DDDate = Date
DDDate.prototype.getJD = function () {
  return (this.getTime() / 86400000) + 2440587.5
}

DDDate.prototype.setJD = function (jd) {
  this.setTime((jd - 2440587.5) * 86400000)
}

DDDate.prototype.getMJD = function () {
  return this.getJD() - 2400000.5
}

DDDate.prototype.setMJD = function (mjd) {
  this.setJD(mjd + 2400000.5)
}

const swh = {
  get currentLang () { return language.current },
  fontsReady: false,

  // WASM引擎初始化，translateFn回调在每帧渲染标签时被C层调用
  initStelWebEngine: function (store, wasmFile, canvasElem, useBundledSkyCulture, callBackOnDone) {
    const that = this
    return StelWebEngine({
      wasmFile: wasmFile,
      canvas: canvasElem,
      onReady: function (lstel) {
        // Register through the exported ABI, without the generated wrapper's heap scan.
        const westernNames = process.env.WESTERN_CONSTELLATION_NAMES
        lstel.translateFn = (domain, str) => {
          const lang = that.fontsReady ? that.currentLang : 'en'
          // The bundled culture sends English names through this callback for both languages.
          if (useBundledSkyCulture && domain === 'skyculture' && Object.prototype.hasOwnProperty.call(westernNames, str)) {
            return skyTranslations.translate(lang, domain, westernNames[str])
          }
          return skyTranslations.translate(lang, domain, str)
        }
        const translated = new Map()
        const translationCallback = lstel.addFunction((user, domainPtr, inputPtr) => {
          const input = lstel.UTF8ToString(inputPtr)
          const output = lstel.translateFn(lstel.UTF8ToString(domainPtr), input)
          if (output === input) return inputPtr
          if (!translated.has(output)) {
            const size = lstel.lengthBytesUTF8(output) + 1
            const ptr = lstel._malloc(size)
            lstel.stringToUTF8(output, ptr, size)
            translated.set(output, ptr)
          }
          return translated.get(output)
        }, 'iiii')
        lstel._sys_set_translate_function(translationCallback)
        store.commit('replaceStelWebEngine', lstel.getTree())
        that._suppressValueChanged = false
        that._lastGoodUtc = null
        lstel.onValueChanged(function (path, value) {
          if (that._suppressValueChanged) return
          if (path === 'observer.utc') {
            if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) {
              if (that._lastGoodUtc !== null) {
                lstel.core.observer.utc = that._lastGoodUtc
              }
              return
            }
            that._lastGoodUtc = value
          }
          const tree = store.state.stel
          _.set(tree, path, value)
          store.commit('replaceStelWebEngine', tree)
        })
        Vue.prototype.$stel = lstel
        Vue.prototype.$selectionLayer = lstel.createLayer({ id: 'slayer', z: 50, visible: true })
        Vue.prototype.$observingLayer = lstel.createLayer({ id: 'obslayer', z: 40, visible: true })
        Vue.prototype.$skyHintsLayer = lstel.createLayer({ id: 'skyhintslayer', z: 38, visible: true })
        callBackOnDone()
      }
    })
  },

  monthNames: ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ],

  astroConstants: {
    // Light time for 1 au in s
    ERFA_AULT: 499.004782,
    // Seconds per day
    ERFA_DAYSEC: 86400.0,
    // Days per Julian year
    ERFA_DJY: 365.25,
    // Astronomical unit in m
    ERFA_DAU: 149597870000
  },

  iconForSkySourceTypes: function (skySourceTypes) {
    // Array sorted by specificity, i.e. the most generic names at the end
    const iconForType = {
      // Stars
      'Pec?': 'star',
      '**?': 'double_star',
      '**': 'double_star',
      'V*': 'variable_star',
      'V*?': 'variable_star',
      '*': 'star',

      // Candidates
      'As?': 'group_of_stars',
      'SC?': 'group_of_galaxies',
      'Gr?': 'group_of_galaxies',
      'C?G': 'group_of_galaxies',
      'G?': 'galaxy',

      // Multiple objects
      reg: 'region_defined_in_the_sky',
      SCG: 'group_of_galaxies',
      ClG: 'group_of_galaxies',
      GrG: 'group_of_galaxies',
      IG: 'interacting_galaxy',
      PaG: 'pair_of_galaxies',
      'C?*': 'open_galactic_cluster',
      'Gl?': 'globular_cluster',
      GlC: 'globular_cluster',
      OpC: 'open_galactic_cluster',
      'Cl*': 'open_galactic_cluster',
      'As*': 'group_of_stars',
      mul: 'multiple_objects',

      // Interstellar matter
      'PN?': 'planetary_nebula',
      PN: 'planetary_nebula',
      SNR: 'planetary_nebula',
      'SR?': 'planetary_nebula',
      ISM: 'interstellar_matter',

      // Galaxies
      PoG: 'part_of_galaxy',
      QSO: 'quasar',
      G: 'galaxy',

      dso: 'deep_sky',

      // Solar System
      Asa: 'artificial_satellite',
      Moo: 'moon',
      Sun: 'sun',
      Pla: 'planet',
      DPl: 'planet',
      Com: 'comet',
      MPl: 'minor_planet',
      SSO: 'minor_planet',

      Con: 'constellation'
    }
    for (const i in skySourceTypes) {
      if (skySourceTypes[i] in iconForType) {
        return process.env.BASE_URL + 'images/svg/target_types/' + iconForType[skySourceTypes[i]] + '.svg'
      }
    }
    return process.env.BASE_URL + 'images/svg/target_types/unknown.svg'
  },

  iconForSkySource: function (skySource) {
    return swh.iconForSkySourceTypes(skySource.types)
  },

  iconForObservation: function (obs) {
    if (obs && obs.target) {
      return this.iconForSkySource(obs.target)
    } else {
      return this.iconForSkySourceTypes(['reg'])
    }
  },

  cleanupOneSkySourceName: function (name, flags) {
    flags = flags || 4
    return Vue.prototype.$stel.designationCleanup(name, flags)
  },

  nameForSkySource: function (skySource) {
    if (!skySource || !skySource.names) {
      return '?'
    }
    return this.cleanupOneSkySourceName(skySource.names[0])
  },

  preferredSkySourceName: function (names, lang = this.currentLang) {
    if (!names || !names.length) return ''
    for (const name of names) {
      const translated = this.localNameForDesignation(name, lang)
      if (translated) return translated
    }
    const commonName = names.find(name => /^NAME\s+/i.test(name))
    if (commonName) return commonName.replace(/^NAME\s+/i, '')
    return this.cleanupOneSkySourceName(names[0], 26)
  },

  forEachSkySourcePosition: function (stel, module, observer, maxMagnitude, visit) {
    const getInfo = stel.cwrap('obj_get_info_json', 'number', ['number', 'number', 'string'])
    // Read each position while its catalog object is still valid in the native callback.
    const callback = stel.addFunction((user, object) => {
      if (!object) return 0
      const text = getInfo(object, observer.v, 'radec')
      if (!text) return 0
      try {
        const position = JSON.parse(stel.UTF8ToString(text))
        if (Array.isArray(position?.v)) visit(position.v)
      } finally {
        stel._free(text)
      }
      return 0
    }, 'iii')
    try {
      stel._module_list_objs2(module.v, observer.v, maxMagnitude, 0, callback)
    } finally {
      stel.removeFunction(callback)
    }
  },

  localNameForDesignation: function (name, lang = this.currentLang) {
    const bare = name.replace(/^(?:NAME|\*)\s+/i, '')
    for (const domain of ['sky', 'skyculture']) {
      const translated = skyTranslations.translate(lang, domain, bare)
      if (translated !== bare) return translated
    }
    return null
  },

  culturalNameToList: function (cn) {
    const res = []

    const formatNative = function (_cn) {
      if (cn.name_native && cn.name_pronounce) {
        return cn.name_native + ', <i>' + cn.name_pronounce + '</i>'
      }
      if (cn.name_native) {
        return cn.name_native
      }
      if (cn.name_pronounce) {
        return cn.name_pronounce
      }
    }

    const nativeName = formatNative(cn)
    if (cn.user_prefer_native && nativeName) {
      res.push(nativeName)
    }
    if (cn.name_translated) {
      res.push(cn.name_translated)
    }
    if (!cn.user_prefer_native && nativeName) {
      res.push(nativeName)
    }
    return res
  },

  namesForSkySource: function (ss, flags) {
    // Return a list of cleaned up names
    if (!ss || !ss.names) {
      return []
    }
    if (!flags) flags = 10
    let res = []
    if (ss.culturalNames) {
      for (const i in ss.culturalNames) {
        res = res.concat(this.culturalNameToList(ss.culturalNames[i]))
      }
    }
    res = res.concat(ss.names.map(n => Vue.prototype.$stel.designationCleanup(n, flags)))
    // Remove duplicates, this can happen between * and V* catalogs
    res = res.filter(function (v, i) { return res.indexOf(v) === i })
    res = res.filter(function (v, i) { return !v.startsWith('CON ') })
    return res
  },

  nameForSkySourceType: function (otype) {
    const $stel = Vue.prototype.$stel
    const res = $stel.otypeToStr(otype)
    if (this.currentLang === 'zh') {
      const zhTypes = {
        // 恒星大类
        '*': '恒星',
        '**': '双星',
        '**?': '双星候选',
        'V*': '变星',
        'V*?': '变星候选',
        'Pec?': '特殊星',
        mul: '多天体',

        // 变星细分类型（统称变星）
        'dS*': '变星',
        'RR*': '变星',
        'Ce*': '变星',
        'cC*': '变星',
        'gD*': '变星',
        'SX*': '变星',
        'LP*': '变星',
        'Mi*': '变星',
        'SR*': '变星',
        'Pu*': '变星',
        'RV*': '变星',
        'WV*': '变星',
        'bC*': '变星',
        'Ir*': '变星',
        'Or*': '变星',
        'RI*': '变星',
        'Er*': '变星',
        'Fl*': '变星',
        'FU*': '变星',
        'RC*': '变星',
        'RC?': '变星候选',
        'Ro*': '变星',
        'a2*': '变星',
        Ell: '变星',
        'El*': '变星',
        'EP*': '变星',
        'BY*': '变星',
        'RS*': '变星',
        'Pu?': '变星候选',
        'BL*': '变星',
        'AM*': '变星',
        'CV*': '变星',
        'NL*': '变星',
        'No*': '新星',
        'No?': '新星候选',
        'DN*': '矮新星',
        'XB*': 'X射线双星',
        LXB: 'X射线双星',
        HXB: 'X射线双星',

        // 恒星演化阶段
        'pr*': '原恒星',
        'TT*': '金牛T型星',
        'Ae*': '赫比格星',
        'WR*': '沃尔夫-拉叶星',
        'PM*': '高自行星',
        'HV*': '高速星',
        'S*r': '红超巨星',
        'S*y': '黄超巨星',
        'S*b': '蓝超巨星',
        'sg*': '超巨星',
        'gB*': '亮巨星',
        'RG*': '红巨星',
        'AB*': '渐近巨星支星',
        'HB*': '水平支星',
        'BS*': '蓝离散星',
        'MS*': '主序星',
        'WD*': '白矮星',
        'WD?': '白矮星候选',
        'NS*': '中子星',
        Psr: '脉冲星',
        'BH*': '黑洞',
        'BH?': '黑洞候选',
        'SN*': '超新星',
        'SN?': '超新星候选',
        'sy*': '共生星',
        'Ce?': '造父变星候选',

        // 星团/星群
        'As?': '星群候选',
        'As*': '星群',
        'C?*': '疏散星团候选',
        'Gl?': '球状星团候选',
        GlC: '球状星团',
        OpC: '疏散星团',
        'Cl*': '疏散星团',

        // 星云/星际物质
        'PN?': '行星状星云候选',
        PN: '行星状星云',
        SNR: '超新星遗迹',
        'SR?': '超新星遗迹候选',
        ISM: '星际物质',
        HII: '电离氢区',
        MoC: '分子云',
        DNe: '暗星云',
        RNe: '反射星云',
        EmO: '发射天体',
        Cld: '星云',
        GNe: '星际气体星云',
        BNe: '亮星云',
        SFR: '恒星形成区',

        // 星系大类
        'SC?': '超星系团候选',
        'Gr?': '星系群候选',
        'C?G': '星系团候选',
        'G?': '星系候选',
        reg: '天区',
        SCG: '超星系团',
        ClG: '星系团',
        GrG: '星系群',
        IG: '相互作用星系',
        PaG: '星系对',
        PoG: '星系部分',
        QSO: '类星体',
        'Q?': '类星体候选',
        G: '星系',
        AGN: '活动星系核',
        'AG?': '活动星系核候选',
        SyG: '赛弗特星系',
        Sy1: '赛弗特星系',
        Sy2: '赛弗特星系',
        BiC: '亮致密星系',
        BLL: '蝎虎BL型天体',
        LIN: '低电离核发射线区星系',
        LSB: '低面亮度星系',
        SBG: '星暴星系',
        bCG: '蓝致密星系',
        EmG: '发射线星系',
        HzG: '高红移星系',
        rG: '射电星系',
        LeG: '透镜状星系',
        LeI: '透镜状星系',
        SmG: '亚毫米星系',

        // 深空/其他
        dso: '深空天体',

        // 太阳系
        Asa: '人造卫星',
        Moo: '卫星',
        Sun: '恒星',
        Pla: '行星',
        DPl: '矮行星',
        Com: '彗星',
        MPl: '小行星',
        SSO: '太阳系天体',
        Con: '星座',

        // 射电/红外/X射线源
        Rad: '射电源',
        mR: '米波射电源',
        cm: '厘米波射电源',
        mm: '毫米波射电源',
        smm: '亚毫米波源',
        HI: '中性氢源',
        rB: '射电气泡',
        IR: '红外源',
        FIR: '远红外源',
        MIR: '中红外源',
        NIR: '近红外源',
        X: 'X射线源',
        'UX?': '超亮X射线源候选',
        ULX: '超亮X射线源',
        gam: '伽马射线源',
        gB: '伽马暴',

        // 引力透镜
        grv: '引力源',
        Lev: '引力透镜事件',
        gLe: '引力透镜',
        GWE: '引力波事件'
      }
      if (zhTypes[otype]) return zhTypes[otype]
    }
    return res || 'Unknown Type'
  },

  nameForGalaxyMorpho: function (morpho) {
    const galTab = {
      E: 'Elliptical',
      SB: 'Barred Spiral',
      SAB: 'Intermediate Spiral',
      SA: 'Spiral',
      S0: 'Lenticular',
      S: 'Spiral',
      Im: 'Irregular',
      dSph: 'Dwarf Spheroidal',
      dE: 'Dwarf Elliptical'
    }
    for (const morp in galTab) {
      if (morpho.startsWith(morp)) {
        return galTab[morp]
      }
    }
    return ''
  },

  getShareLink: function (context) {
    let link = 'https://stellarium-web.org/'
    if (context.$store.state.selectedObject) {
      link += 'skysource/' + this.cleanupOneSkySourceName(context.$store.state.selectedObject.names[0], 5).replace(/\s+/g, '')
    }
    link += '?'
    link += 'fov=' + (context.$store.state.stel.fov * 180 / Math.PI).toPrecision(5)
    const d = new Date()
    d.setMJD(context.$stel.core.observer.utc)
    link += '&date=' + new Moment(d).utc().format()
    link += '&lat=' + (context.$stel.core.observer.latitude * 180 / Math.PI).toFixed(2)
    link += '&lng=' + (context.$stel.core.observer.longitude * 180 / Math.PI).toFixed(2)
    link += '&elev=' + context.$stel.core.observer.elevation
    if (!context.$store.state.selectedObject) {
      link += '&az=' + (context.$stel.core.observer.yaw * 180 / Math.PI).toPrecision(5)
      link += '&alt=' + (context.$stel.core.observer.pitch * 180 / Math.PI).toPrecision(5)
    }
    return link
  },

  // Return a SweObj matching a passed sky source JSON object if it's already instanciated in SWE
  skySource2SweObj: function (ss) {
    if (!ss) return undefined
    if (ss._sweObj) return ss._sweObj
    if (!ss.model) {
      return undefined
    }
    const $stel = Vue.prototype.$stel
    let obj
    if (ss.model === 'tle_satellite') {
      const id = 'NORAD ' + ss.model_data.norad_number
      obj = $stel.getObj(id)
    } else if (ss.model === 'constellation' && ss.model_data.iau_abbreviation) {
      const id = 'CON western ' + ss.model_data.iau_abbreviation
      obj = $stel.getObj(id)
    }
    if (!obj) {
      obj = $stel.getObj(ss.names[0])
    }
    if (!obj && ss.names[0].startsWith('Gaia DR2 ')) {
      const gname = ss.names[0].replace(/^Gaia DR2 /, 'GAIA ')
      obj = $stel.getObj(gname)
    }
    if (obj === null) return undefined
    return obj
  },

  lookupSkySourceByName: function (name) {
    return fetch(process.env.VUE_APP_NOCTUASKY_API_SERVER + '/api/v1/skysources/name/' + name)
      .then(function (response) {
        if (!response.ok) {
          throw response.body
        }
        return response.json()
      }, err => {
        throw err.response.body
      })
  },

  localSearchIndex: null,
  localSearchIndexBuilding: false,
  localSearchLastBuild: 0,
  offlineNamesDB: null,
  offlineNamesLoading: false,
  satelliteNamesDB: null,
  satelliteNamesLoading: false,

  loadSatelliteNames: function () {
    if (this.satelliteNamesDB || this.satelliteNamesLoading) return
    this.satelliteNamesLoading = true
    const that = this
    fetch(process.env.BASE_URL + 'skydata/satellite-names.json')
      .then(r => {
        if (!r.ok) throw new Error('Satellite name catalog HTTP ' + r.status)
        return r.json()
      })
      .then(data => {
        if (!Array.isArray(data)) throw new Error('Invalid satellite name catalog')
        that.satelliteNamesDB = data
        that.satelliteNamesLoading = false
        that.localSearchIndex = null
        that.buildLocalSearchIndex()
        console.log('[Search] Loaded ' + data.length + ' satellite names')
      })
      .catch(() => { that.satelliteNamesLoading = false })
  },

  loadOfflineNames: function () {
    if (this.offlineNamesDB || this.offlineNamesLoading) return
    this.offlineNamesLoading = true
    const that = this
    console.log('[Search] Loading stellarium-names.json...')
    fetch(process.env.BASE_URL + 'stellarium-names.json')
      .then(r => {
        if (!r.ok) throw new Error('Star name catalog HTTP ' + r.status)
        return r.json()
      })
      .then(data => {
        if (!Array.isArray(data)) throw new Error('Invalid star name catalog')
        that.offlineNamesDB = data
        that.offlineNamesLoading = false
        console.log('[Search] Loaded ' + data.length + ' objects, rebuilding index...')
        that.localSearchIndex = null
        that.buildLocalSearchIndex()
        console.log('[Search] Index ready: ' + (that.localSearchIndex ? that.localSearchIndex.length : 0) + ' entries')
      })
      .catch((e) => {
        console.error('[Search] Failed to load stellarium-names.json:', e)
        that.offlineNamesLoading = false
      })
  },

  // 构建本地搜索索引，合并离线名称数据库+引擎实时对象+中文名映射
  buildLocalSearchIndex: function () {
    if (this.localSearchIndexBuilding) return
    this.localSearchIndexBuilding = true
    try {
      this.rebuildLocalSearchIndex()
    } finally {
      this.localSearchIndexBuilding = false
    }
  },

  rebuildLocalSearchIndex: function () {
    // 释放旧索引中持有的 WASM 对象引用
    this.releaseSearchIndex()
    const $stel = Vue.prototype.$stel
    if (!$stel) return
    const index = []

    const localNames = skyTranslations.getSearchNames('zh')
    const localNameMap = {}
    if (localNames) {
      for (const item of localNames) {
        localNameMap[item.en.toUpperCase()] = item.local
      }
    }

    if (this.offlineNamesDB) {
      for (const entry of this.offlineNamesDB) {
        if (!entry || !Array.isArray(entry.names) || !entry.names.length || !entry.names.every(name => typeof name === 'string')) continue
        let searchStr = entry.names.join('|').toUpperCase().replace(/\s+/g, '')
        if (localNames) {
          for (const name of entry.names) {
            const bare = name.replace(/^NAME\s+/i, '').toUpperCase()
            if (localNameMap[bare]) {
              searchStr += '|' + localNameMap[bare]
            }
          }
        }
        index.push({ names: entry.names, module: entry.module, vmag: entry.vmag, _search: searchStr })
      }
    }

    // Also add objects from engine that may not be in the offline DB
    const obs = $stel.core.observer
    const existingNames = new Set(index.map(e => e.names[0]))
    const modules = ['planets', 'stars', 'dsos', 'minor_planets', 'comets', 'constellations']
    for (const mod of modules) {
      const m = $stel.core[mod]
      if (!m || !m.listObjs) continue
      try {
        const maxMag = (mod === 'stars') ? 6.0 : 99
        const objs = m.listObjs(obs, maxMag, () => true)
        for (const obj of objs) {
          const names = obj.designations()
          if (names && names.length > 0 && !existingNames.has(names[0])) {
            let searchStr = names.join('|').toUpperCase().replace(/\s+/g, '')
            if (localNames) {
              for (const name of names) {
                const bare = name.replace(/^NAME\s+/i, '').toUpperCase()
                if (localNameMap[bare]) {
                  searchStr += '|' + localNameMap[bare]
                }
              }
            }
            // listObjs 内部已调用 retain()，不再重复 retain
            index.push({ names: names, obj: obj, module: mod, _search: searchStr })
          } else {
            // 未加入索引的对象需释放 listObjs 的 retain
            try { obj.destroy() } catch (e) { /* ignore */ }
          }
        }
      } catch (e) { console.warn('[Search] Error listing ' + mod + ':', e) }
    }

    // Add satellites from loaded JSONL data
    if (this.satelliteNamesDB) {
      for (const sat of this.satelliteNamesDB) {
        if (!sat || !Array.isArray(sat.names) || !sat.names.length || !sat.names.every(name => typeof name === 'string')) continue
        if (existingNames.has(sat.names[0])) continue
        let searchStr = sat.names.join('|').toUpperCase().replace(/\s+/g, '')
        if (localNames) {
          for (const name of sat.names) {
            const bare = name.replace(/^NAME\s+/i, '').toUpperCase()
            if (localNameMap[bare]) {
              searchStr += '|' + localNameMap[bare]
            }
          }
        }
        index.push({ names: sat.names, module: 'satellites', norad: sat.norad, _search: searchStr })
      }
    }

    this.localSearchIndex = index
    this.localSearchLastBuild = Date.now()
  },

  queryLocalSearch: function (str, limit) {
    const $stel = Vue.prototype.$stel
    if (!$stel) return []
    if (!this.localSearchIndex || (Date.now() - this.localSearchLastBuild > 300000)) {
      this.buildLocalSearchIndex()
    }
    if (!this.offlineNamesDB && !this.offlineNamesLoading) {
      this.loadOfflineNames()
    }
    if (!this.satelliteNamesDB && !this.satelliteNamesLoading) {
      this.loadSatelliteNames()
    }

    const query = str.toUpperCase().replace(/\s+/g, '')
    if (!query) return []

    console.log('[Search] query="' + query + '" indexSize=' + (this.localSearchIndex ? this.localSearchIndex.length : 'null') + ' offlineDB=' + (this.offlineNamesDB ? this.offlineNamesDB.length : 'null'))

    const scored = []

    if (this.localSearchIndex) {
      for (const entry of this.localSearchIndex) {
        let bestScore = 0
        let bestMatch = entry.names[0]

        for (const name of entry.names) {
          const clean = name.toUpperCase().replace(/\s+/g, '')
          if (!clean.includes(query)) continue

          let score = 100
          if (clean === query) {
            score = 1000
          } else if (clean.startsWith('NAME') && clean.slice(4) === query) {
            score = 900
          } else if (clean.startsWith(query)) {
            score = 800
          } else if (clean.startsWith('NAME') && clean.slice(4).startsWith(query)) {
            score = 700
          } else {
            score = 500 - clean.indexOf(query)
          }

          if (entry.vmag !== undefined && entry.vmag !== null) {
            score += Math.max(0, 10 - entry.vmag) * 5
          }
          if (entry.module === 'planets') score += 50

          if (score > bestScore) {
            bestScore = score
            bestMatch = name
          }
        }

        if (bestScore === 0 && entry._search && entry._search.includes(query)) {
          bestScore = 850
          bestMatch = entry.names[0]
          if (entry.vmag !== undefined && entry.vmag !== null) {
            bestScore += Math.max(0, 10 - entry.vmag) * 5
          }
          if (entry.module === 'planets') bestScore += 50
        }

        if (bestScore > 0) {
          scored.push({ entry: entry, score: bestScore, match: bestMatch })
        }
      }
    }

    scored.sort((a, b) => b.score - a.score)

    console.log('[Search] matched=' + scored.length + ' returning=' + Math.min(scored.length, limit))
    if (scored.length > 0) {
      console.log('[Search] top match:', scored[0].match, 'score:', scored[0].score)
    }

    const results = []
    for (const item of scored.slice(0, limit)) {
      const entry = item.entry
      let sweObj = entry.obj || null

      if (!sweObj && entry.module === 'satellites' && entry.norad) {
        sweObj = $stel.getObj('NORAD ' + entry.norad)
      }
      if (!sweObj) {
        for (const n of entry.names) {
          sweObj = $stel.getObj(n)
          if (sweObj) break
        }
      }

      const moduleToType = { stars: '*', dso: 'G', planets: 'Pla', comets: 'Com', minor_planets: 'MPl', constellations: 'Con', satellites: 'Asa' }

      let localNames = null
      if (this.currentLang && this.currentLang !== 'en') {
        localNames = entry.names.map(name => this.localNameForDesignation(name) || name)
      }

      const model = entry.module === 'satellites' ? 'tle_satellite' : (entry.module === 'constellations' ? 'constellation' : 'star')

      results.push({
        names: entry.names,
        localNames: localNames,
        displayName: this.preferredSkySourceName(entry.names),
        types: sweObj ? [sweObj.getInfo('type') || moduleToType[entry.module] || '*'] : [moduleToType[entry.module] || '*'],
        match: item.match,
        model: model,
        model_data: entry.norad ? { norad_number: entry.norad } : {},
        _sweObj: sweObj
      })
    }

    return results
  },

  querySkySources: function (str, limit) {
    if (!limit) {
      limit = 10
    }
    const localResults = this.queryLocalSearch(str, limit)
    if (localResults.length > 0) {
      return Promise.resolve(localResults)
    }
    return fetch(process.env.VUE_APP_NOCTUASKY_API_SERVER + '/api/v1/skysources/?q=' + str + '&limit=' + limit)
      .then(function (response) {
        if (!response.ok) {
          throw response.body
        }
        return response.json()
      }, () => {
        return localResults
      })
  },

  sweObj2SkySource: function (obj) {
    const names = obj.designations()
    const that = this

    if (!names || !names.length) {
      throw new Error("Can't find object without names")
    }

    // Several artifical satellites share the same common name, so we use
    // the unambiguous NORAD number instead
    for (const j in names) {
      if (names[j].startsWith('NORAD ')) {
        const tmpName = names[0]
        names[0] = names[j]
        names[j] = tmpName
      }
    }

    const printErr = function (n) {
      console.log("Couldn't find online skysource data for name: " + n)

      const ss = obj.jsonData
      if (!ss.model_data) {
        ss.model_data = {}
      }
      // Names fixup
      let i
      for (i in ss.names) {
        if (ss.names[i].startsWith('GAIA')) {
          ss.names[i] = ss.names[i].replace(/^GAIA /, 'Gaia DR2 ')
        }
      }
      ss.culturalNames = obj.culturalDesignations()
      return ss
    }

    return that.lookupSkySourceByName(names[0]).then(res => {
      return res
    }, () => {
      if (names.length === 1) return printErr(names)
      return that.lookupSkySourceByName(names[1]).then(res => {
        return res
      }, () => {
        if (names.length === 2) return printErr(names)
        return that.lookupSkySourceByName(names[2]).then(res => {
          return res
        }, () => {
          return printErr(names[2])
        })
      })
    }).then(res => {
      res.culturalNames = obj.culturalDesignations()
      return res
    })
  },

  setSweObjAsSelection: function (obj) {
    const $stel = Vue.prototype.$stel
    $stel.core.selection = obj
    $stel.pointAndLock(obj)
  },

  // Get data for a SkySource from wikipedia
  getSkySourceSummaryFromWikipedia: function (ss) {
    let title
    if (ss.model === 'jpl_sso') {
      title = this.cleanupOneSkySourceName(ss.names[0]).toLowerCase()
      if (['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'neptune', 'pluto'].indexOf(title) > -1) {
        title = title + '_(planet)'
      }
      if (ss.types[0] === 'Moo') {
        title = title + '_(moon)'
      }
    }
    if (ss.model === 'mpc_asteroid') {
      title = this.cleanupOneSkySourceName(ss.names[0]).toLowerCase()
    }
    if (ss.model === 'constellation') {
      title = this.cleanupOneSkySourceName(ss.names[0]).toLowerCase() + '_(constellation)'
    }
    if (ss.model === 'dso') {
      for (const i in ss.names) {
        if (ss.names[i].startsWith('M ')) {
          title = 'Messier_' + ss.names[i].substr(2)
          break
        }
        if (ss.names[i].startsWith('NGC ')) {
          title = ss.names[i]
          break
        }
        if (ss.names[i].startsWith('IC ')) {
          title = ss.names[i]
          break
        }
      }
    }
    if (ss.model === 'star') {
      for (const i in ss.names) {
        if (ss.names[i].startsWith('* ')) {
          title = this.cleanupOneSkySourceName(ss.names[i])
          break
        }
      }
    }
    if (!title) return Promise.reject(new Error("Can't find wikipedia compatible name"))

    return fetch('https://en.wikipedia.org/w/api.php?action=query&redirects&prop=extracts&exintro&explaintext=1&exlimit=1&exchars=300&format=json&origin=*&titles=' + encodeURIComponent(title))
      .then(response => {
        if (!response.ok) throw new Error('Wikipedia request failed: ' + response.status)
        return response.json()
      })
  },

  getGeolocation: function () {
    console.log('Getting geolocalization')

    // First get geoIP location, to use as fallback
    return Vue.jsonp('https://freegeoip.stellarium.org/json/')
      .then(location => {
        var pos = {
          lat: location.latitude,
          lng: location.longitude,
          accuracy: 20000
        }
        console.log('GeoIP localization: ' + JSON.stringify(pos))
        return pos
      }, err => {
        console.log(err)
      }).then(geoipPos => {
        if (navigator.geolocation) {
          return new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(function (position) {
              var pos = {
                lat: position.coords.latitude,
                lng: position.coords.longitude,
                accuracy: position.coords.accuracy
              }
              resolve(pos)
            }, function () {
              console.log('Could not get location from browser, use fallback from GeoIP')
              // No HTML5 Geolocalization support, return geoip fallback values
              if (geoipPos) {
                resolve(geoipPos)
              } else {
                reject(new Error('Cannot detect position'))
              }
            }, { enableHighAccuracy: true })
          })
        }
      })
  },

  geoCodePosition: function (pos, ctx) {
    console.log('Geocoding position... ')
    const ll = ctx.$t('Lat {0}° Lon {1}°', [pos.lat.toFixed(3), pos.lng.toFixed(3)])
    var loc = {
      short_name: pos.accuracy > 500 ? ctx.$t('Near {0}', [ll]) : ll,
      country: 'Unknown',
      lng: pos.lng,
      lat: pos.lat,
      alt: pos.alt ? pos.alt : 0,
      accuracy: pos.accuracy,
      street_address: ''
    }
    return fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=' + pos.lat + '&lon=' + pos.lng,
      { headers: { 'Content-Type': 'application/json; charset=UTF-8' } }).then(response => {
      if (response.ok) {
        return response.json().then(res => {
          const city = res.address.city ? res.address.city : (res.address.village ? res.address.village : res.name)
          loc.short_name = pos.accuracy > 500 ? ctx.$t('Near {0}', [city]) : city
          loc.country = res.address.country
          if (pos.accuracy < 50) {
            loc.street_address = res.address.road ? res.address.road : res.display_name
          }
          return loc
        })
      } else {
        console.log('Geocoder failed due to: ' + response.statusText)
        return loc
      }
    })
  },

  getDistanceFromLatLonInM: function (lat1, lon1, lat2, lon2) {
    var deg2rad = function (deg) {
      return deg * (Math.PI / 180)
    }
    var R = 6371000 // Radius of the earth in m
    var dLat = deg2rad(lat2 - lat1)
    var dLon = deg2rad(lon2 - lon1)
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2)
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    var d = R * c // Distance in m
    return d
  },

  // Look for the next time starting from now on when the night Sky is visible
  // i.e. when sun is more than 10 degree below horizon.
  // If no such time was found (e.g. in a northern country in summer),
  // we default to current time.
  getTimeAfterSunset: function (stel) {
    const sun = stel.getObj('NAME Sun')
    const obs = stel.observer.clone()
    const utc = Math.floor(obs.utc * 24 * 60 / 5) / (24 * 60 / 5)
    let i
    for (i = 0; i < 24 * 60 / 5 + 1; i++) {
      obs.utc = utc + 1.0 / (24 * 60) * (i * 5)
      const sunRadec = sun.getInfo('RADEC', obs)
      const azalt = stel.convertFrame(obs, 'ICRF', 'OBSERVED', sunRadec)
      const alt = stel.anpm(stel.c2s(azalt)[1])
      if (alt < -13 * Math.PI / 180) {
        break
      }
    }
    if (i === 0 || i === 24 * 60 / 5 + 1) {
      return stel.observer.utc
    }
    return obs.utc
  },

  // 释放搜索索引中持有的 WASM 对象引用计数
  releaseSearchIndex: function () {
    if (this.localSearchIndex) {
      for (const entry of this.localSearchIndex) {
        if (entry.obj) {
          try { entry.obj.destroy() } catch (e) { /* ignore */ }
        }
      }
      this.localSearchIndex = null
    }
  },

  setLanguage: function (lang) {
    const normalized = normalizeLanguage(lang)
    if (normalized) language.current = normalized
    return normalized
  }
}

export default swh
