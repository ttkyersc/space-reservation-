// booking.js — 预约表单 v3.2
// 修复：时间精确到分钟，取消30分钟步长限制
const { showToast } = require('../../../utils/util')
const { formatDate, formatTime } = require('../../../utils/time')
const api = require('../../../utils/api')

/**
 * 获取当前时间偏移后的时间字符串 HH:mm（精确到分钟，不取整）
 * 修复：跨天时取模导致时间不正确，改为限制在 23:00 以内
 */
function getOffsetTime(minutes) {
  const d = new Date()
  d.setMinutes(d.getMinutes() + minutes)
  const h = d.getHours()
  const m = d.getMinutes()
  // 如果跨天（超过23:59），截断到 23:00
  if (h >= 23) return '23:00'
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

Page({
  data: {
    _theme: 'light',
    _showError: false,
    _errorMsg: '',
    rooms: [], selectedRoom: '', selectedRoomId: '',
    date: '', availableDates: [],
    startTime: '', endTime: '',
    purpose: '', submitting: false,
    // 可用日期范围提示
    dateRangeHint: '',
    // 快捷时长配置（分钟）
    quickDurations: [
      { label: '30分钟', value: 30 },
      { label: '1小时', value: 60 },
      { label: '1.5小时', value: 90 },
      { label: '2小时', value: 120 }
    ],
    // 用途快捷标签
    purposeTags: ['组会', '团队活动', '部门会议', '培训学习', '项目研讨'],
    selectedPurposeTag: ''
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

  onLoad(options) {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })

    // 生成可用日期（今天和未来6天，共7天）
    const dates = []
    const today = new Date()
    for (let i = 0; i < 7; i++) {
      const d = new Date(today)
      d.setDate(d.getDate() + i)
      dates.push(formatDate(d))
    }
    const dateRangeHint = `${dates[0]} ~ ${dates[dates.length - 1]}`
    this.setData({ availableDates: dates, date: dates[0] || formatDate(today), dateRangeHint })

    // 计算默认时间：开始 = 当前+15分钟，结束 = 开始+1小时
    let defaultStart = getOffsetTime(15)
    let defaultEnd = getOffsetTime(75) // 15+60

    // 修复：若开始时间接近 23:00 导致结束时间被钳制到与开始相同，调整结束时间
    if (defaultStart >= defaultEnd) {
      // 从 23:00 开始至少 30 分钟
      defaultEnd = '23:00'
      // 如果 start 也被钳制为 23:00，将 start 往前推 30 分钟
      if (defaultStart === '23:00') {
        defaultStart = '22:30'
      }
    }

    this.setData({
      startTime: defaultStart,
      endTime: defaultEnd
    })

    // 如果从首页传入了时间，覆盖默认值（直接使用，不取整）
    if (options.time) {
      this.setData({ startTime: options.time })
    }
    if (options.date) this.setData({ date: options.date })
    if (options.room) this.setData({ selectedRoom: options.room })

    this.loadRooms()
  },

  async loadRooms() {
    const res = await api.getRooms()
    const rooms = res.data || []
    this.setData({ rooms })
    if (rooms.length > 0) {
      // 如果已有 selectedRoom（从详情页传入），匹配对应的 roomId
      const currentName = this.data.selectedRoom
      if (currentName) {
        const matched = rooms.find(r => r.name === currentName)
        if (matched) {
          this.setData({ selectedRoom: matched.name, selectedRoomId: matched._id })
          return
        }
      }
      // 否则默认选中第一个
      if (!this.data.selectedRoomId) {
        this.setData({ selectedRoom: rooms[0].name, selectedRoomId: rooms[0]._id })
      }
    }
  },

  onRoomChange(e) {
    const idx = e.detail.value
    const room = this.data.rooms[idx]
    if (room) {
      this.setData({ selectedRoom: room.name, selectedRoomId: room._id })
    }
  },

  onDateChange(e) {
    this.setData({ date: this.data.availableDates[e.detail.value] })
  },

  /** 校验并格式化时间选择器值（限制范围 07:00~23:00） */
  clampTime(timeStr) {
    if (timeStr < '07:00') return '07:00'
    if (timeStr > '23:00') return '23:00'
    return timeStr
  },

  onStartTimeChange(e) {
    let val = this.clampTime(e.detail.value)
    // 如果结束时间 <= 开始时间，自动延长结束时间
    let end = this.data.endTime
    if (end <= val) {
      const [h, m] = val.split(':').map(Number)
      const endD = new Date()
      endD.setHours(h, m + 60)
      end = `${String(endD.getHours()).padStart(2, '0')}:${String(endD.getMinutes()).padStart(2, '0')}`
      if (end > '23:00') end = '23:00'
    }
    this.setData({ startTime: val, endTime: end })
  },

  onEndTimeChange(e) {
    let val = this.clampTime(e.detail.value)
    // 结束时间不能小于等于开始时间
    if (val <= this.data.startTime) {
      showToast('结束时间必须晚于开始时间')
      return
    }
    this.setData({ endTime: val })
  },

  // 快捷时长按钮
  onQuickDuration(e) {
    const minutes = e.currentTarget.dataset.minutes
    const [h, m] = this.data.startTime.split(':').map(Number)
    const endD = new Date()
    endD.setHours(h, m + minutes)
    let end = `${String(endD.getHours()).padStart(2, '0')}:${String(endD.getMinutes()).padStart(2, '0')}`
    if (end > '23:00') {
      showToast('预约时间不能超过 23:00')
      end = '23:00'
    }
    this.setData({ endTime: end })
  },

  onPurposeTagTap(e) {
    const tag = e.currentTarget.dataset.tag
    if (!tag) return
    this.setData({
      purpose: tag,
      selectedPurposeTag: tag
    })
  },

  onPurposeInput(e) { this.setData({ purpose: e.detail.value, selectedPurposeTag: '' }) },

  /** 显示内联错误提示（带抖动） */
  showFormError(msg) {
    this.setData({ _errorMsg: msg, _showError: true })
    // 500ms 后错误提示的抖动结束，保持显示
    // 点击其他操作时自动隐藏
    this._errorTimer = setTimeout(() => {
      this.setData({ _showError: false })
      this._errorTimer = null
    }, 3000)
  },

  hideFormError() {
    if (this._errorTimer) clearTimeout(this._errorTimer)
    this.setData({ _showError: false, _errorMsg: '' })
  },

  /** 让表单整体抖动 */
  shakeForm() {
    this.setData({ _shaking: true })
    this._shakingTimer = setTimeout(() => { this.setData({ _shaking: false }) }, 500)
  },

  async onSubmit() {
    const { selectedRoom, date, startTime, endTime, purpose } = this.data
    this.hideFormError()

    // 基础校验（增强：trim + 逐字段提示 + 抖动）
    if (!selectedRoom) { this.showFormError('请选择会议室'); this.shakeForm(); return }
    if (!date) { this.showFormError('请选择日期'); this.shakeForm(); return }
    if (!startTime) { this.showFormError('请选择开始时间'); this.shakeForm(); return }
    if (!endTime) { this.showFormError('请选择结束时间'); this.shakeForm(); return }
    if (!purpose || !purpose.trim()) { this.showFormError('请填写用途说明'); this.shakeForm(); return }

    if (startTime >= endTime) {
      this.showFormError('结束时间必须晚于开始时间')
      this.shakeForm()
      return
    }
    if (startTime < '07:00' || endTime > '23:00') {
      this.showFormError('预约时间必须在 07:00-23:00 之间')
      this.shakeForm()
      return
    }

    // 禁止预约过去时间
    const now = new Date()
    const today = formatDate(now)
    if (date === today && startTime <= formatTime(now)) {
      this.showFormError('不能预约过去的时间')
      this.shakeForm()
      return
    }

    // 检查用户登录
    const app = getApp()
    if (!app.globalData.userInfo) {
      this.showFormError('请先登录')
      this.shakeForm()
      return
    }

    this.setData({ submitting: true })
    const res = await api.createBooking({
      roomId: this.data.selectedRoomId,
      date, startTime, endTime, purpose: purpose.trim(),
      userName: app.globalData.userInfo?.nickName || '用户'
    })
    this.setData({ submitting: false })

    if (res.success) {
      showToast('预约成功', 'success')
      const { requestSubscribe, TEMPLATES } = require('../../../utils/message')
      requestSubscribe(TEMPLATES.BOOKING_SUCCESS)
      // 请求订阅预约提醒（预约开始前10分钟通知）
      requestSubscribe(TEMPLATES.BOOKING_REMINDER)
      // 标记预约已更新，让首页 onShow 时强制刷新
      app.globalData._bookingUpdated = true
      if (app.clearBookingCache) app.clearBookingCache()
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    } else {
      // 显示后端返回的错误信息
      const errMsg = res.error?.message || '预约失败，请重试'
      this.showFormError(errMsg)
      this.shakeForm()
    }
  },

  onShareAppMessage() {
    return { title: '青年社区 - 预约会议室', path: 'pages/index/index' }
  }
})