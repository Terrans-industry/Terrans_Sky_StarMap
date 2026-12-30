import Vue from 'vue'

export const language = Vue.observable({ current: 'zh' })

export function normalizeLanguage (value) {
  if (typeof value !== 'string') return null
  const code = value.trim().toLowerCase().split(/[-_]/)[0]
  return code === 'zh' || code === 'en' ? code : null
}
