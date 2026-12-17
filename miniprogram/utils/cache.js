// cache.js — 本地缓存策略
const { CONFIG } = require('./config')

const PREFIX = CONFIG.cache.prefix

// 保护 key：clearAllCache 时不删除这些（主题偏好、引导标记等）
const PROTECTED_KEYS = [`${PREFIX}themePreference`, `${PREFIX}themeApplied`, `${PREFIX}guideShown`]

function getCache(key, options = {}) {
  const cfg = { maxAge: CONFIG.cache.ttl[key], ...options }
  if (cfg.maxAge === 0) return null
  try {
    const entry = wx.getStorageSync(PREFIX + key)
    if (!entry) return null
    if (cfg.maxAge === -1) return entry.data
    if (Date.now() - entry.time > cfg.maxAge) {
      wx.removeStorageSync(PREFIX + key)
      return null
    }
    return entry.data
  } catch {
    return null
  }
}

function setCache(key, data, options = {}) {
  const cfg = { maxAge: CONFIG.cache.ttl[key], ...options }
  if (cfg.maxAge === 0) return
  try {
    wx.setStorageSync(PREFIX + key, { data, time: Date.now() })
  } catch (e) {
    /* Cache write failed */
  }
}

function clearCache(key) {
  try {
    wx.removeStorageSync(PREFIX + key)
  } catch (e) {
    /* ignore */
  }
}

function clearAllCache() {
  try {
    const keys = wx.getStorageInfoSync().keys || []
    keys.forEach(k => {
      // 修复：跳过受保护的 key（主题偏好、引导标记等）
      if (k.startsWith(PREFIX) && !PROTECTED_KEYS.includes(k)) {
        wx.removeStorageSync(k)
      }
    })
  } catch (e) {
    /* ignore */
  }
  // 修复：同步清空内存缓存，避免 localStorage 清空后内存缓存仍返回陈旧数据
  try {
    const app = getApp()
    if (app.globalData && app.globalData.cache) {
      for (const key of Object.keys(app.globalData.cache)) {
        const c = app.globalData.cache[key]
        // 子键缓存保留对象结构，单值缓存置 null
        const isSubkey = c && c.data && typeof c.data === 'object' && !Array.isArray(c.data)
        if (c) {
          if (isSubkey) {
            c.data = {}
            c.time = {}
          } else {
            c.data = null
            c.time = 0
          }
        }
      }
    }
  } catch (e) {
    /* ignore */
  }
}

module.exports = { getCache, setCache, clearCache, clearAllCache }
