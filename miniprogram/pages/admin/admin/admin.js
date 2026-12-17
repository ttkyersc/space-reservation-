// admin.js — 管理后台首页（修复：全部走云函数 + 权限校验 + 错误上报）
const api = require('../../../utils/api')

Page({
  data: {
    _theme: 'light',
    _authorized: false,
    stats: { bookingCount: 0, eventCount: 0, userCount: 0, feedbackCount: 0 }
  },

  /** 页面卸载时清理所有定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.checkAuthAndLoad()
  },

  async checkAuthAndLoad() {
    const app = getApp()
    if (!app.globalData.userInfo || app.globalData.userInfo.role !== 'admin') {
      wx.showToast({ title: '无权限', icon: 'none' })
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
      return
    }
    this.setData({ _authorized: true })
    this.loadStats()
  },

  async loadStats() {
    // 修复：统一走 api.js 的 getStatistics，不直接调用云函数
    try {
      const res = await api.getStatistics()
      const s = res.data || {}
      this.setData({
        stats: {
          bookingCount: s.totalBookings || 0,
          eventCount: s.totalEvents || 0,
          userCount: s.totalUsers || 0,
          feedbackCount: s.pendingFeedbacks || 0
        }
      })
    } catch (err) {
      wx.showToast({ title: err.message || '统计查询失败', icon: 'none' })
    }
  },

  goTo(e) {
    const { page } = e.currentTarget.dataset
    wx.navigateTo({ url: `/pages/admin/${page}/${page}` })
  }
})
