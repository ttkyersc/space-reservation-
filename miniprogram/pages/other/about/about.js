Page({
  data: { _theme: 'light', version: 'v3.0.0' },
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
