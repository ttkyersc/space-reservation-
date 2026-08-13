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
    if (now - last >= delay) { last = now; fn.apply(this, args) }
  }
}

module.exports = { safeNavigateTo, safeSwitchTab, showToast, showModal, throttle }