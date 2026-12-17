// about.js — 关于页面
// 版本号统一从 utils/version.js 读取（与 package.json 手动同步，发布新版本时一起改）
const { VERSION } = require('../../../utils/version')

Page({
  data: { _theme: 'light', version: VERSION },
  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
  },
  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) {
      this.setData({ _theme: app.globalData.theme })
    }
  },
  copyText(e) {
    const text = e.currentTarget.dataset.text
    wx.setClipboardData({ data: text })
  }
})
