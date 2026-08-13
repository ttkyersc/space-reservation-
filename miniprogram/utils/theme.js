// theme.js — 暗黑模式管理（JS驱动，替代@media）
// v3.0 使用 Design Tokens 管理主题色
const { getNavbarConfig } = require('../styles/design-tokens')

const THEME_PREF_KEY = 'youth_cache_themePreference'
const THEME_APPLIED_KEY = 'youth_cache_themeApplied'

function getSystemTheme() {
  try {
    // 使用 wx.getDeviceInfo() 获取系统暗黑模式（兼容 HarmonyOS）
    const device = wx.getDeviceInfo()
    if (device && device.theme) {
      return device.theme === 'dark' ? 'dark' : 'light'
    }
    // 降级：使用 wx.getAppBaseInfo()（兼容旧版本）
    const appBase = wx.getAppBaseInfo()
    return (appBase.theme === 'dark') ? 'dark' : 'light'
  } catch { return 'light' }
}

function getSavedPreference() {
  try { return wx.getStorageSync(THEME_PREF_KEY) || 'auto' } catch { return 'auto' }
}

function getEffectiveTheme() {
  const pref = getSavedPreference()
  return pref === 'auto' ? getSystemTheme() : pref
}

function applyTheme(theme) {
  const pages = getCurrentPages()
  pages.forEach(page => {
    if (page && page.setData) {
      page.setData({ _theme: theme })
    }
  })
  // 存储当前应用的主题
  try {
    wx.setStorageSync(THEME_APPLIED_KEY, theme)
  } catch (e) { /* ignore */ }

  // 使用 Design Tokens 设置导航栏颜色
  const navbar = getNavbarConfig(theme)
  try {
    wx.setNavigationBarColor({
      frontColor: navbar.frontColor,
      backgroundColor: navbar.backgroundColor
    })
  } catch (e) { /* 旧版本不支持 */ }
}

// 监听系统主题变化，实时同步（仅 when 用户偏好为 auto）
let _themeChangeHooked = false
function hookSystemThemeChange() {
  if (_themeChangeHooked) return
  _themeChangeHooked = true
  try {
    wx.onThemeChange(() => {
      if (getSavedPreference() !== 'auto') return
      applyTheme(getSystemTheme())
    })
  } catch (e) { /* 旧版本不支持 */ }
}

function initTheme() {
  const theme = getEffectiveTheme()
  applyTheme(theme)
  hookSystemThemeChange()
  return theme
}

function toggleTheme() {
  const currentApplied = getEffectiveTheme()
  const next = currentApplied === 'dark' ? 'light' : 'dark'
  // 切换时保存具体偏好，覆盖 auto
  try {
    wx.setStorageSync(THEME_PREF_KEY, next)
  } catch (e) { /* ignore */ }
  applyTheme(next)
  return next
}

// 重置为跟随系统
function resetToAuto() {
  try {
    wx.setStorageSync(THEME_PREF_KEY, 'auto')
  } catch (e) { /* ignore */ }
  const theme = getSystemTheme()
  applyTheme(theme)
  return theme
}

function getAppliedTheme() {
  try { return wx.getStorageSync(THEME_APPLIED_KEY) || 'light' } catch { return 'light' }
}

module.exports = { initTheme, applyTheme, toggleTheme, getEffectiveTheme, getSystemTheme, resetToAuto, getAppliedTheme }