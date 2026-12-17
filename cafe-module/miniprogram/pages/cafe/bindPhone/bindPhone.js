// bindPhone.js — 手机号绑定页 v3.1
// 手动输入手机号绑定（微信 getPhoneNumber 因账号未认证暂时隐藏）
const { showToast } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _theme: 'light',
    binding: false,
    error: '',
    phoneInput: '',
    currentPhone: ''
  },

  onLoad() {
    const app = getApp()
    const user = app.globalData.userInfo || {}
    const currentPhone = user.phone || ''
    this.setData({
      _theme: app.globalData.theme || 'light',
      // 展示时脱敏，保护隐私
      currentPhone: this._maskPhone(currentPhone),
      // 输入框填完整号码，方便直接修改
      phoneInput: currentPhone
    })
  },

  /** 脱敏显示手机号：138****5678 */
  _maskPhone(phone) {
    if (!phone || phone.length < 7) return phone || ''
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  /** 手机号输入 */
  onPhoneInput(e) {
    this.setData({ phoneInput: (e.detail.value || '').replace(/\D/g, '').slice(0, 11), error: '' })
  },

  /** 校验手机号 */
  _validatePhone(phone) {
    return /^1[3-9]\d{9}$/.test(phone)
  },

  /** 手动输入绑定 */
  async onManualBind() {
    const phone = this.data.phoneInput.trim()
    if (!phone) {
      this.setData({ error: '请输入手机号' })
      return
    }
    if (!this._validatePhone(phone)) {
      this.setData({ error: '手机号格式不正确，请检查后重试' })
      return
    }
    await this._doBind(phone)
  },

  /** 统一绑定逻辑 */
  async _doBind(phone) {
    this.setData({ binding: true, error: '' })
    try {
      const app = getApp()
      const user = app.globalData.userInfo
      if (!user || !user._id) {
        throw new Error('用户未登录')
      }

      // 绑定到用户（云函数会强校验当前登录用户）
      await api.bindPhone(user._id, phone)

      // 更新全局数据
      user.phone = phone
      app.globalData.userInfo = user
      if (app.saveUserInfoToCache) {
        app.saveUserInfoToCache(user)
      }

      showToast('绑定成功', 'success')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    } catch (err) {
      this.setData({ error: err.message || '绑定失败，请重试' })
    } finally {
      this.setData({ binding: false })
    }
  }
})
