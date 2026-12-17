// myBookings.js — 我的预约列表 v3.1
// 修复：移除 filterByDate 日期限制，用户可查看全部历史预约记录
const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const { formatDate, shanghaiDateTimeToTs } = require('../../../utils/time')
const { CONFIG } = require('../../../utils/config')
const api = require('../../../utils/api')

// 从日期字符串提取月份和日期（简化：复用 formatDate 后拆分）
function formatDateMonth(date) {
  if (!date) return ''
  const parts = formatDate(date).split('-')
  return parts[1] ? `${parts[1]}月` : ''
}
function formatDateDay(date) {
  if (!date) return ''
  const parts = formatDate(date).split('-')
  return parts[2] || ''
}

// 预约状态文案映射（预计算字段，避免 WXML 中调用 JS 方法）
const STATUS_TEXT = { active: '待使用', completed: '已签到', cancelled: '已取消', noshow: '爽约' }

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    bookings: [],
    activeCount: 0,
    completedCount: 0,
    cancelledCount: 0,
    page: 1,
    hasMore: true,
    _loadingMore: false,
    _roomNameMap: {}, // roomId -> roomName 映射
    _floatShow: false // 签到积分飘字
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._floatTimer) {
      clearTimeout(this._floatTimer)
      this._floatTimer = null
    }
  },

  /** 加载会议室列表，建立 roomId -> roomName 映射 */
  async _loadRoomNameMap() {
    if (Object.keys(this.data._roomNameMap).length > 0) return this.data._roomNameMap
    const res = await api.getRooms()
    const rooms = res.data || []
    const map = {}
    rooms.forEach(r => {
      if (r._id) map[r._id] = r.name
    })
    this.setData({ _roomNameMap: map })
    return map
  },

  /** 为预约数据补全房间名与展示字段（预计算，避免 WXML 内联调用） */
  _enrichBookings(bookings, roomMap) {
    return bookings.map(b => ({
      ...b,
      _roomName: roomMap[b.roomId] || b.roomName || '会议室',
      _dateMonth: b.date ? formatDateMonth(b.date) : '',
      _dateDay: b.date ? formatDateDay(b.date) : '',
      _statusText: STATUS_TEXT[b.status] || b.status || ''
    }))
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
    this.loadData()
  },

  onReachBottom() {
    if (this.data._loadingMore || !this.data.hasMore) return
    this.setData({ _loadingMore: true, page: this.data.page + 1 })
    this.loadMore()
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  async loadMore() {
    const app = getApp()
    if (!app.globalData.userInfo) {
      this.setData({ _loadingMore: false })
      return
    }
    const roomMap = await this._loadRoomNameMap()
    const pageSize = 20
    const res = await api.getMyBookings(app.globalData.userInfo._id, this.data.page, pageSize)
    // ⚠️ 修复：失败时复位状态并回退页码，避免 _loadingMore 永久卡死/翻页跳号
    if (!res.success) {
      this.setData({ _loadingMore: false, page: this.data.page - 1 })
      return
    }
    const pageItems = this._enrichBookings(res.data || [], roomMap)
    const all = [...this.data.bookings, ...pageItems]
    this.setData({
      bookings: all,
      _loadingMore: false,
      hasMore: pageItems.length >= pageSize
    })
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    const app = getApp()
    if (!app.globalData.userInfo) return
    const roomMap = await this._loadRoomNameMap()
    const pageSize = 20
    await withLoading(this, 'list', async () => {
      const res = await api.getMyBookings(app.globalData.userInfo._id, 1, pageSize)
      const rawBookings = res.data || []
      // 展示全部，不限日期，补全房间名
      const bookings = this._enrichBookings(rawBookings, roomMap)
      this.setData({
        bookings,
        hasMore: rawBookings.length >= pageSize,
        activeCount: bookings.filter(b => b.status === 'active').length,
        completedCount: bookings.filter(b => b.status === 'completed').length,
        cancelledCount: bookings.filter(b => b.status === 'cancelled' || b.status === 'noshow')
          .length
      })
      if (bookings.length === 0) showEmpty(this, 'noData', '', '', 'booking')
    })
  },

  async onCancel(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('取消预约', '确定要取消这个预约吗？')
    if (confirmed) {
      const res = await api.cancelBooking(id)
      if (res.success) {
        showToast('已取消', 'success')
        // 清除全局缓存，让首页 onShow 时刷新
        const app = getApp()
        app.globalData._bookingUpdated = true
        if (app.clearBookingCache) app.clearBookingCache()
        this.loadData()
      }
    }
  },

  /**
   * 用户自助签到：仅允许在预约开始时间前后 10 分钟内打卡
   */
  async onCheckIn(e) {
    const id = e.currentTarget.dataset.id
    const booking = this.data.bookings.find(b => b._id === id)
    if (!booking) return

    // 计算预约开始时间（东八区 wall-clock → 绝对时间戳，与服务端校验语义一致）
    const startTs = shanghaiDateTimeToTs(booking.date, booking.startTime)
    const nowTs = Date.now()
    const EARLY_MS = ((CONFIG.rules && CONFIG.rules.checkinEarlyMinutes) || 10) * 60 * 1000 // 可提前签到
    const GRACE_MS = ((CONFIG.rules && CONFIG.rules.checkinGraceMinutes) || 30) * 60 * 1000 // 可迟到签到

    if (!startTs || isNaN(startTs)) {
      showToast('预约时间无效')
      return
    }
    const diffMs = nowTs - startTs
    if (diffMs < -EARLY_MS) {
      showToast('未在规定范围内打卡')
      return
    }
    if (diffMs > GRACE_MS) {
      showToast('已超过签到时限，视为爽约')
      return
    }

    const res = await api.checkIn(id)
    if (res.success) {
      showToast('签到成功', 'success')
      // 积分飘字反馈（一次性动画，低 CPU）
      this.setData({ _floatShow: true })
      if (this._floatTimer) clearTimeout(this._floatTimer)
      this._floatTimer = setTimeout(() => this.setData({ _floatShow: false }), 900)
      const app = getApp()
      app.globalData._bookingUpdated = true
      if (app.clearBookingCache) app.clearBookingCache()
      this.loadData()
    }
  }
})
