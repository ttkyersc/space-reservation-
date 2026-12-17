// util.js — 通用工具函数

const MAX_STACK = 8

function safeNavigateTo(url) {
  const pages = getCurrentPages()
  if (pages.length >= MAX_STACK) {
    wx.redirectTo({ url })
  } else {
    wx.navigateTo({ url })
  }
}

function safeSwitchTab(url) {
  wx.switchTab({ url })
}

function showToast(title, icon = 'none') {
  wx.showToast({ title, icon, duration: 2000 })
}

function showModal(title, content) {
  return new Promise(resolve => {
    wx.showModal({ title, content, success: r => resolve(r.confirm) })
  })
}

function throttle(fn, delay = 500) {
  let last = 0
  return function (...args) {
    const now = Date.now()
    if (now - last >= delay) {
      last = now
      fn.apply(this, args)
    }
  }
}

/** 启用右上角菜单的「转发给朋友」+「分享到朋友圈」 */
function enableShareMenu() {
  try {
    // menus 参数需基础库 2.11.3+；旧基础库忽略即可（转发仍可用）
    wx.showShareMenu({
      menus: ['shareAppMessage', 'shareTimeline']
    })
  } catch (e) {
    /* 低版本基础库不支持，忽略 */
  }
}

module.exports = { safeNavigateTo, safeSwitchTab, showToast, showModal, throttle, enableShareMenu }
