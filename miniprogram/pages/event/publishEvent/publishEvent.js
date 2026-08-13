// publishEvent.js — 发布活动（修复：添加时间校验）
const { showToast } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _theme: 'light',
    _showError: false,
    _errorMsg: '',
    _shaking: false,
    title: '', date: '', startTime: '', endTime: '',
    location: '', description: '', quota: 20,
    category: '其他',
    categories: ['运动', '学习', '社交', '志愿', '其他']
  },

  /** 页面卸载时清理所有定时器，防止内存泄漏 */
  onUnload() {
    if (this._errorTimer) {
      clearTimeout(this._errorTimer)
      this._errorTimer = null
    }
    if (this._shakingTimer) {
      clearTimeout(this._shakingTimer)
      this._shakingTimer = null
    }
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  onLoad() {
    const app = getApp()
    // 设置日期默认值为今天，开始时间=当前+1小时，结束时间=开始+2小时
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
    const nextHour = `${new Date(now.getTime() + 60 * 60 * 1000).getHours()}:00`
    // 结束时间 = 开始时间 + 2小时（修复：使用 Date 避免 24:00 越界）
    const [h, m] = nextHour.split(':').map(Number)
    const endD = new Date()
    endD.setHours(h, m + 120)
    let defaultEnd = `${String(endD.getHours()).padStart(2, '0')}:${String(endD.getMinutes()).padStart(2, '0')}`
    if (defaultEnd > '23:59') defaultEnd = '23:59'
    this.setData({
      _theme: app.globalData.theme || 'light',
      date: today,
      startTime: nextHour,
      endTime: defaultEnd
    })
  },

  onInput(e) {
    const { field } = e.currentTarget.dataset
    let val = e.detail.value
    // 修复：quota 字段保持为数字类型
    if (field === 'quota') {
      val = parseInt(val) || 20
    }
    this.setData({ [field]: val })
  },

  /** 日期选择器独立事件处理 */
  onDatePickerChange(e) {
    this.setData({ date: e.detail.value })
  },

  /** 开始时间选择器独立事件处理 */
  onStartTimeChange(e) {
    const val = e.detail.value
    this.setData({ startTime: val })
    // 自动更新结束时间为开始+2小时
    if (val) {
      const [sh, sm] = val.split(':').map(Number)
      const endD = new Date()
      endD.setHours(sh, sm + 120)
      let newEnd = `${String(endD.getHours()).padStart(2, '0')}:${String(endD.getMinutes()).padStart(2, '0')}`
      if (newEnd > '23:59') newEnd = '23:59'
      this.setData({ endTime: newEnd })
    }
  },

  /** 结束时间选择器独立事件处理 */
  onEndTimeChange(e) {
    this.setData({ endTime: e.detail.value })
  },

  onCategoryChange(e) {
    this.setData({ category: this.data.categories[e.detail.value] })
  },

  /** 显示内联错误提示（带抖动） */
  showFormError(msg) {
    this.setData({ _errorMsg: msg, _showError: true })
    if (this._errorTimer) clearTimeout(this._errorTimer)
    this._errorTimer = setTimeout(() => {
      this.setData({ _showError: false })
    }, 3000)
  },

  hideFormError() {
    if (this._errorTimer) clearTimeout(this._errorTimer)
    this.setData({ _showError: false, _errorMsg: '' })
  },

  /** 让表单抖动 */
  shakeForm() {
    this.setData({ _shaking: true })
    this._shakingTimer = setTimeout(() => { this.setData({ _shaking: false }) }, 500)
  },

  async onSubmit() {
    const { title, date, startTime, endTime, location, description, quota, category } = this.data
    this.hideFormError()

    // 基础校验（带抖动）
    if (!title) { this.showFormError('请填写活动标题'); this.shakeForm(); return }
    if (!date) { this.showFormError('请选择日期'); this.shakeForm(); return }
    if (!startTime) { this.showFormError('请选择开始时间'); this.shakeForm(); return }
    if (!endTime) { this.showFormError('请选择结束时间'); this.shakeForm(); return }
    if (!location) { this.showFormError('请填写活动地点'); this.shakeForm(); return }

    // ⚠️ 修复：禁止发布过去时间的活动
    const eventStart = new Date(`${date} ${startTime}`)
    if (eventStart <= new Date()) {
      this.showFormError('活动时间必须在未来')
      this.shakeForm()
      return
    }
    if (startTime >= endTime) {
      this.showFormError('结束时间必须晚于开始时间')
      this.shakeForm()
      return
    }

    const app = getApp()
    if (!app.globalData.userInfo) {
      this.showFormError('请先登录')
      this.shakeForm()
      return
    }

    const res = await api.createEvent({
      title, startTime: `${date} ${startTime}`, endTime: `${date} ${endTime}`,
      location, description, quota: parseInt(quota) || 20,
      category, registrations: 0, tags: [],
      createBy: app.globalData.userInfo._id || ''
    })

    if (res.success) {
      showToast('发布成功', 'success')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    } else {
      const errMsg = res.error?.message || '发布失败，请重试'
      this.showFormError(errMsg)
      this.shakeForm()
    }
  }
})