// checkout.js — 结算确认页 v1.0
const { showToast } = require('../../../utils/util')
const { CONFIG } = require('../../../utils/config')
const api = require('../../../utils/api')

// ⚠️ 防御性读取：cafe 配置段可能尚未写入主 config.js（模块独立打包时），用可选兜底避免 TypeError
const cafeCfg = (CONFIG && CONFIG.cafe) || {}

Page({
  data: {
    _theme: 'light',
    cart: [],
    cartAmount: 0,
    points: 0,
    note: '',
    submitting: false,
    cancelTimeout: cafeCfg.cancelTimeoutMinutes || 3
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadCart()
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  onShow() {
    const app = getApp()
    const theme = app.globalData.theme || 'light'
    const data = { _theme: theme }
    if (app.globalData.userInfo) {
      data.points = app.globalData.userInfo.points || 0
    }
    this.setData(data)
  },

  loadCart() {
    try {
      let cart = wx.getStorageSync('cafe_cart') || []
      // 预计算 WXML 中无法直接调用的显示值
      cart = cart.map(item => ({
        ...item,
        _addonsStr:
          item.specs && item.specs.addons && item.specs.addons.length > 0
            ? item.specs.addons.join('、')
            : ''
      }))
      const cartAmount = cart.reduce((sum, item) => sum + item.subtotal, 0)
      const app = getApp()
      const points = (app.globalData.userInfo && app.globalData.userInfo.points) || 0
      this.setData({ cart, cartAmount, points })
    } catch (e) {
      showToast('加载购物车失败')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    }
  },

  onNoteInput(e) {
    this.setData({ note: e.detail.value })
  },

  async onSubmit() {
    const { cart, cartAmount, note, points, submitting } = this.data
    if (submitting) return
    // 修复：校验购物车不为空
    if (!cart || cart.length === 0) {
      showToast('购物车为空')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
      return
    }
    if (points < cartAmount) {
      showToast('余额不足，请到店充值')
      return
    }

    this.setData({ submitting: true })

    try {
      const items = cart.map(item => ({
        productId: item.productId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
        specs: item.specs || {}
      }))

      const res = await api.createCoffeeOrder({ items, totalAmount: cartAmount, note })

      if (res.success) {
        // 清空购物车
        wx.setStorageSync('cafe_cart', [])
        // 刷新全局余额
        const app = getApp()
        if (app.globalData.userInfo) {
          app.globalData.userInfo.points -= cartAmount
          // 修复：同步更新 Storage 缓存，避免下次从缓存恢复读到旧余额
          if (app.saveUserInfoToCache) app.saveUserInfoToCache(app.globalData.userInfo)
        }
        // 跳转成功页
        wx.redirectTo({
          url: `/pages/cafe/success/success?pickupCode=${res.pickupCode}&amount=${cartAmount}`
        })
      } else {
        // 修复：catchError 不抛异常，失败时展示后端返回的错误信息
        showToast(res.error?.message || '下单失败，请重试')
        this.setData({ submitting: false })
      }
    } catch (err) {
      showToast(err && err.message ? err.message : '下单失败，请重试')
      this.setData({ submitting: false })
    }
  }
})
