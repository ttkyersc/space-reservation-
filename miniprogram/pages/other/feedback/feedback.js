const { showToast, safeNavigateTo } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _theme: 'light',
    type: 'suggestion', content: '', contact: '', charCount: 0,
    types: ['功能建议', 'Bug反馈', '内容投诉', '其他'],
    typeValues: ['suggestion', 'bug', 'complaint', 'other']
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
    this.setData({ _theme: app.globalData.theme || 'light', _typeDisplay: '功能建议' })
  },

  onTypeChange(e) {
    const type = this.data.typeValues[e.detail.value]
    this.setData({ type, _typeDisplay: this.data.types[e.detail.value] })
  },

  onContentInput(e) {
    const val = e.detail.value
    this.setData({ content: val, charCount: val.length })
  },

  onContactInput(e) {
    this.setData({ contact: e.detail.value })
  },

  async onSubmit() {
    if (!this.data.content.trim()) { showToast('请输入反馈内容'); return }
    const app = getApp()
    const res = await api.submitFeedback({
      userId: app.globalData.userInfo?._id || 'unknown',
      type: this.data.type,
      content: this.data.content.trim(),
      contact: this.data.contact
    })
    if (res.success) {
      showToast('提交成功，感谢您的反馈！', 'success')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    }
  }
})