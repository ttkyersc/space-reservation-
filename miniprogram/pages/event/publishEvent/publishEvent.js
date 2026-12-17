// publishEvent.js — 发布活动（修复：添加时间校验）
const { showToast } = require('../../../utils/util')
const { shanghaiTodayStr } = require('../../../utils/time')
const api = require('../../../utils/api')

/**
 * 时间字符串加分钟（HH:mm），结果不超过 23:59
 * @param {string} timeStr - 'HH:mm'（需补零格式）
 * @param {number} minutes - 增加分钟数
 * @returns {string} 'HH:mm'
 */
function addMinutesClamp(timeStr, minutes) {
  const [h, m] = timeStr.split(':').map(Number)
  const total = h * 60 + m + minutes
  if (total >= 23 * 60 + 59) return '23:59'
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** 时间字符串转分钟（避免字符串比较在单数字格式下误判，如 '9:00' vs '11:00'） */
function toMinutes(timeStr) {
  const [h, m] = String(timeStr).split(':').map(Number)
  return h * 60 + m
}

Page({
  data: {
    _theme: 'light',
    _showError: false,
    _errorMsg: '',
    _shaking: false,
    title: '',
    date: '',
    startTime: '',
    endTime: '',
    location: '',
    description: '',
    quota: 20,
    category: '其他' // 分类已移除（方案A），新活动固定为「其他」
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
    // 设置日期默认值为今天（东八区，与服务端一致），开始时间=当前+1小时，结束时间=开始+2小时
    const now = new Date()
    const today = shanghaiTodayStr()
    // 修复：开始时间补零（'09:00'），避免单数字格式导致字符串比较误判
    const nextHour = `${String(new Date(now.getTime() + 60 * 60 * 1000).getHours()).padStart(2, '0')}:00`
    // 结束时间 = 开始时间 + 2小时（修复：分钟加法 + 上限 23:59，避免 setHours 跨天进位）
    const defaultEnd = addMinutesClamp(nextHour, 120)
    this.setData({
      _theme: app.globalData.theme || 'light',
      date: today,
      todayStr: today, // picker 的 start 属性：禁止选择过去日期
      startTime: nextHour,
      endTime: defaultEnd
    })
  },

  onInput(e) {
    const { field } = e.currentTarget.dataset
    let val = e.detail.value
    // 修复：quota 字段保持为数字类型，并限制在 1-999
    if (field === 'quota') {
      val = parseInt(val) || 20
      if (val < 1) val = 1
      if (val > 999) val = 999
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
    // 自动更新结束时间为开始+2小时（分钟加法 + 上限 23:59）
    if (val) {
      this.setData({ endTime: addMinutesClamp(val, 120) })
    }
  },

  /** 结束时间选择器独立事件处理 */
  onEndTimeChange(e) {
    this.setData({ endTime: e.detail.value })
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
    this._shakingTimer = setTimeout(() => {
      this.setData({ _shaking: false })
    }, 500)
  },

  async onSubmit() {
    const { title, date, startTime, endTime, location, description, quota, category } = this.data
    this.hideFormError()

    // 基础校验（带抖动）
    if (!title) {
      this.showFormError('请填写活动标题')
      this.shakeForm()
      return
    }
    if (!date) {
      this.showFormError('请选择日期')
      this.shakeForm()
      return
    }
    if (!startTime) {
      this.showFormError('请选择开始时间')
      this.shakeForm()
      return
    }
    if (!endTime) {
      this.showFormError('请选择结束时间')
      this.shakeForm()
      return
    }
    if (!location) {
      this.showFormError('请填写活动地点')
      this.shakeForm()
      return
    }

    // ⚠️ 修复：禁止发布过去时间的活动；用东八区 wall-clock 解析（与服务端 handleCreateEvent 的 +08:00 一致），
    // 避免非东八区用户本地时区与服务端判定差 1 天
    const eventStart = new Date(`${date}T${startTime}+08:00`)
    if (isNaN(eventStart.getTime()) || eventStart.getTime() <= Date.now()) {
      this.showFormError('活动时间必须在未来')
      this.shakeForm()
      return
    }
    // 修复：用分钟比较代替字符串比较（格式统一后字符串比较亦可靠，双保险）
    if (toMinutes(startTime) >= toMinutes(endTime)) {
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
      title,
      startTime: `${date} ${startTime}`,
      endTime: `${date} ${endTime}`,
      location,
      description,
      quota: parseInt(quota) || 20,
      category,
      registrations: 0,
      tags: [],
      createBy: app.globalData.userInfo._id || ''
    })

    if (res.success) {
      showToast('已提交，等待管理员审核', 'success')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    } else {
      const errMsg = res.error?.message || '发布失败，请重试'
      this.showFormError(errMsg)
      this.shakeForm()
    }
  }
})
