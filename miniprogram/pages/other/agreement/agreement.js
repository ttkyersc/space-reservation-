Page({
  data: { _theme: 'light' },
  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
  },
  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
  }
})
