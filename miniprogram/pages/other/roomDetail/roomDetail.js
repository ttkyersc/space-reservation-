// roomDetail.js — 活动室详情页（数据来自数据库 rooms 集合）
const { safeNavigateTo } = require('../../../utils/util')
const { getNavbarConfig } = require('../../../styles/design-tokens')
const api = require('../../../utils/api')

Page({
  data: {
    _theme: 'light',
    room: null,
    loading: true,
    loadError: false,
    imageLoadError: false
  },

  onLoad(options) {
    const app = getApp()
    const theme = app.globalData.theme || 'light'
    this.setData({ _theme: theme })
    this._applyNavbarTheme(theme)

    const roomId = options.id
    if (!roomId) {
      this.setData({ loading: false, loadError: true })
      return
    }

    this.loadRoom(roomId)
  },

  async loadRoom(roomId) {
    try {
      const res = await api.getRoomById(roomId)
      if (res.success && res.data) {
        this.setData({ room: res.data, loading: false })
        wx.setNavigationBarTitle({ title: res.data.name })
      } else {
        this.setData({ loading: false, loadError: true })
      }
    } catch (e) {
      this.setData({ loading: false, loadError: true })
    }
  },

  /** 设置导航栏颜色跟随主题 */
  _applyNavbarTheme(theme) {
    try {
      const navbar = getNavbarConfig(theme)
      wx.setNavigationBarColor({
        frontColor: navbar.frontColor,
        backgroundColor: navbar.backgroundColor
      })
    } catch (e) {
      /* 旧版本不支持 */
    }
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) {
      this.setData({ _theme: app.globalData.theme })
      this._applyNavbarTheme(app.globalData.theme)
    }
  },

  /** 图片加载失败时显示占位 */
  onImageError() {
    this.setData({ imageLoadError: true })
  },

  /** 返回上一页 */
  onBack() {
    wx.navigateBack()
  },

  /** 预约此活动室 */
  goToBooking() {
    if (this.data.room) {
      safeNavigateTo(`/pages/booking/booking/booking?room=${this.data.room.name}`)
    }
  }
})
