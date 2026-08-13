// success.js — 下单成功页 v1.0

Page({
  data: {
    _theme: 'light',
    pickupCode: '',
    amount: 0
  },

  onLoad(options) {
    const app = getApp()
    this.setData({
      _theme: app.globalData.theme || 'light',
      pickupCode: options.pickupCode || '----',
      amount: parseInt(options.amount) || 0
    })
  },

  goToMyOrders() {
    // 修复：直接使用 navigateTo 跳转（同在 cafe 子包内，无需 switchTab）
    wx.redirectTo({ url: '/pages/cafe/myOrders/myOrders' })
  },

  goBackToCafe() {
    wx.switchTab({ url: '/pages/cafe/cafe' })
  }
})