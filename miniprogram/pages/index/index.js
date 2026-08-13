// index.js — 首页 v3.1
// 新增：点击日期唤起日历弹窗，快速切换日期
const { withLoading } = require('../../utils/loading')
const { safeNavigateTo, safeSwitchTab } = require('../../utils/util')
const { formatDate, formatTime, generateTimeSlots, buildTimeSlotStatus, buildBookingBars } = require('../../utils/time')
const api = require('../../utils/api')

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const CALENDAR_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _emptyType: 'noData',
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    currentDate: '',
    displayDate: '',
    weekday: '',
    greeting: '',
    timeSlots: [],
    rooms: [],
    bookings: [],
    _dateLoading: false,  // 日期切换时，旧数据保留，新数据加载中
    // 日历弹窗
    _showCalendar: false,
    _calendarYear: 0,
    _calendarMonth: 0,
    _calendarDays: [],
    _calendarWeekdays: CALENDAR_WEEKDAYS,
    _calendarAnim: ''
  },

  // 防抖：记录上次加载时间
  _lastLoadTime: 0,

  /** 下拉刷新：清缓存后重新加载 */
  onPullDownRefresh() {
    this._clearBookingsCache()
    // 清除房间缓存，确保从数据库拉取最新数据
    try {
      const { clearCache } = require('../../utils/cache')
      clearCache('rooms')
      const app = getApp()
      if (app.clearCache) app.clearCache('rooms')
    } catch (e) { /* ignore */ }
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  /** 闲时预加载其他 Tab 数据 */
  _preloadOtherTabs() {
    this._preloadTimer = setTimeout(() => {
      const app = getApp()
      // 预加载公告（如果缓存已过期）
      if (!app.getCache || !app.getCache('announcements')) {
        api.getAnnouncements().catch(() => {})
      }
      // 预加载活动（如果缓存已过期）
      if (!app.getCache || !app.getCache('events')) {
        api.getEvents().catch(() => {})
      }
    }, 500) // 首页渲染完成后闲时加载
  },

  /** 清除 bookings 缓存 */
  _clearBookingsCache() {
    try {
      api.clearBookingsCache()
    } catch (e) { /* ignore */ }
  },

  onLoad() {
    const app = getApp()
    this.setData({
      _theme: app.globalData.theme || 'light',
      currentDate: formatDate(new Date())
    })
    this.updateDateDisplay()
    this.setGreeting()
    this._hasLoaded = false
    this.loadData()
  },

  /** 页面卸载时清理所有定时器，防止内存泄漏 */
  onUnload() {
    if (this._loadTimer) {
      clearTimeout(this._loadTimer)
      this._loadTimer = null
    }
    if (this._preloadTimer) {
      clearTimeout(this._preloadTimer)
      this._preloadTimer = null
    }
    if (this._dateLoadTimer) {
      clearTimeout(this._dateLoadTimer)
      this._dateLoadTimer = null
    }
    if (this._calendarAnimTimer) {
      clearTimeout(this._calendarAnimTimer)
      this._calendarAnimTimer = null
    }
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) {
      this.setData({ _theme: app.globalData.theme })
    }
    // 检测是否有预约/取消等操作需要刷新（优先于缓存判断）
    if (app.globalData._bookingUpdated) {
      app.globalData._bookingUpdated = false
      this._clearBookingsCache()
      if (this._loadTimer) clearTimeout(this._loadTimer)
      this._loadTimer = setTimeout(() => this.loadData(), 200)
      return
    }
    // 已加载过且缓存未过期且非空，跳过重复加载（修复：空数组 [] 不应视为有效缓存）
    const cachedRoomsOnShow = app.getCache ? app.getCache('rooms') : null
    if (this._hasLoaded && Array.isArray(cachedRoomsOnShow) && cachedRoomsOnShow.length > 0) {
      return
    }
    // 使用全局缓存：未过期不加载
    const cachedRooms = app.getCache ? app.getCache('rooms') : null
    if (!cachedRooms || this.data.rooms.length === 0) {
      if (this._loadTimer) clearTimeout(this._loadTimer)
      this._loadTimer = setTimeout(() => this.loadData(), 200)
    }
  },

  /** 设置问候语 */
  setGreeting() {
    const hour = new Date().getHours()
    let greeting = '你好'
    if (hour < 6) greeting = '夜深了'
    else if (hour < 9) greeting = '早上好'
    else if (hour < 12) greeting = '上午好'
    else if (hour < 14) greeting = '中午好'
    else if (hour < 18) greeting = '下午好'
    else greeting = '晚上好'
    this.setData({ greeting })
  },

  /** 更新日期显示 */
  updateDateDisplay() {
    const d = new Date(this.data.currentDate)
    const month = d.getMonth() + 1
    const day = d.getDate()
    const weekday = WEEKDAYS[d.getDay()]
    const isToday = formatDate(d) === formatDate(new Date())
    this.setData({
      displayDate: `${month}月${day}日`,
      weekday: isToday ? '今天' : `周${weekday}`
    })
  },

  /* ================================================
     日历弹窗
     ================================================ */

  /** 生成某个月的日历天数数组 */
  _generateCalendarDays(year, month) {
    // month 是 1-12
    const firstDay = new Date(year, month - 1, 1).getDay()  // 0=日
    const daysInMonth = new Date(year, month, 0).getDate()
    const daysInPrevMonth = new Date(year, month - 1, 0).getDate()
    const today = formatDate(new Date())

    const days = []

    // 上月填充 (firstDay 个格子)
    for (let i = firstDay - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i
      const m = month === 1 ? 12 : month - 1
      const y = month === 1 ? year - 1 : year
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      days.push({ day: d, isCurrentMonth: false, date: dateStr, isToday: dateStr === today })
    }

    // 当月
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      days.push({ day: d, isCurrentMonth: true, date: dateStr, isToday: dateStr === today })
    }

    // 下月填充 (补齐到 42 格，即 6 行)
    const remaining = 42 - days.length
    for (let d = 1; d <= remaining; d++) {
      const m = month === 12 ? 1 : month + 1
      const y = month === 12 ? year + 1 : year
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      days.push({ day: d, isCurrentMonth: false, date: dateStr, isToday: dateStr === today })
    }

    return days
  },

  /** 打开日历弹窗 */
  onDateDisplayTap() {
    const d = new Date(this.data.currentDate)
    const year = d.getFullYear()
    const month = d.getMonth() + 1
    const days = this._generateCalendarDays(year, month)
    this.setData({
      _showCalendar: true,
      _calendarYear: year,
      _calendarMonth: month,
      _calendarDays: days
    })
  },

  /** 关闭日历弹窗 */
  _closeCalendar() {
    this.setData({ _showCalendar: false })
  },

  /** 点击遮罩关闭 */
  onCalendarMaskTap() {
    this._closeCalendar()
  },

  /** 上个月 */
  onCalendarPrevMonth() {
    let { _calendarYear: year, _calendarMonth: month } = this.data
    if (month === 1) { year--; month = 12 } else { month-- }
    const days = this._generateCalendarDays(year, month)
    this.setData({
      _calendarYear: year,
      _calendarMonth: month,
      _calendarDays: days,
      _calendarAnim: 'slide-right'
    })
    this._resetCalendarAnim()
  },

  /** 下个月 */
  onCalendarNextMonth() {
    let { _calendarYear: year, _calendarMonth: month } = this.data
    if (month === 12) { year++; month = 1 } else { month++ }
    const days = this._generateCalendarDays(year, month)
    this.setData({
      _calendarYear: year,
      _calendarMonth: month,
      _calendarDays: days,
      _calendarAnim: 'slide-left'
    })
    this._resetCalendarAnim()
  },

  /** 重置日历动画标记 */
  _resetCalendarAnim() {
    if (this._calendarAnimTimer) clearTimeout(this._calendarAnimTimer)
    this._calendarAnimTimer = setTimeout(() => {
      this.setData({ _calendarAnim: '' })
    }, 400)
  },

  /** 阻止事件冒泡（日历弹窗内部点击不触发遮罩关闭） */
  _noop() {},

  /** 选择日历中的某一天 */
  onCalendarDateTap(e) {
    const date = e.currentTarget.dataset.date
    if (!date) return
    // 修复：禁止选择过去日期，与 prevDay/nextDay 保持一致
    const today = formatDate(new Date())
    if (date < today) {
      wx.showToast({ title: '不能查看过去日期', icon: 'none' })
      return
    }
    this.setData({ currentDate: date })
    this.updateDateDisplay()
    this.setData({ rooms: [] })
    this._closeCalendar()
    this.loadData()
  },

  async loadData() {
    // 标记加载时间，防止短时间内重复加载
    this._lastLoadTime = Date.now()
    await withLoading(this, 'list', async () => {
      const [roomsRes, bookingsRes] = await Promise.all([
        api.getRooms(),
        api.getBookingsByDate(this.data.currentDate)
      ])
      const rawRooms = roomsRes.data || []
      // ⭐ 确保 bookings 是数组，即使查询失败也不影响渲染
      const bookings = Array.isArray(bookingsRes.data) ? bookingsRes.data : []
      const timeSlots = generateTimeSlots()

      // ⭐ 优化：按 roomId 分组，避免 O(rooms × bookings)
      const bookingsByRoom = {}
      bookings.forEach(b => {
        if (!bookingsByRoom[b.roomId]) bookingsByRoom[b.roomId] = []
        bookingsByRoom[b.roomId].push(b)
      })
      const today = formatDate(new Date())
      const isToday = this.data.currentDate === today
      const nowTime = formatTime(new Date())
      const rooms = rawRooms.map((room) => {
        const roomBookings = bookingsByRoom[room._id] || []
        // 仅统计今日进行中/待开始的预约
        let activeBookingCount = roomBookings.length
        // 修复：今日已结束的预约不渲染时间轴色块，避免与空闲状态矛盾
        let visibleBars = roomBookings
        if (isToday) {
          activeBookingCount = roomBookings.filter(b => b.endTime > nowTime).length
          visibleBars = roomBookings.filter(b => b.endTime > nowTime)
        }
        // 用 booking 数据的内容摘要作为 key，避免每次 Date.now() 全量重建
        const bookingKey = visibleBars.length > 0
          ? visibleBars.map(b => b.startTime + b.endTime + b.userId).join('|')
          : ''
        return {
          ...room,
          _timeSlots: buildTimeSlotStatus(roomBookings, timeSlots),
          _bookingBars: buildBookingBars(visibleBars),
          _bookingCount: activeBookingCount,
          _updateKey: room._id + (bookingKey ? '_' + bookingKey : '')
        }
      })
      // 预加载其他 Tab 数据（闲时加载）
      this._preloadOtherTabs()

      this._hasLoaded = true
      this.setData({ rooms, bookings, _dateLoading: false, isToday })
      if (rooms.length === 0) {
        const { showEmpty } = require('../../utils/loading')
        showEmpty(this, 'noData', '', '', 'room')
      }
    })
  },

  /** 翻页钟动画 */
  _triggerDateFlip() {
    // 翻页钟效果：通过 _dateFlipKey 触发 CSS 动画类变更
    this.setData({ _dateFlipKey: Date.now() })
  },

  prevDay() {
    const d = new Date(this.data.currentDate)
    d.setDate(d.getDate() - 1)
    const newDate = formatDate(d)
    const today = formatDate(new Date())
    // 修复：禁止翻到过去日期
    if (newDate < today) {
      wx.showToast({ title: '不能查看过去日期', icon: 'none' })
      return
    }
    this.setData({ currentDate: newDate })
    this.updateDateDisplay()
    // 保留旧数据，新数据到达后自动替换，避免闪烁
    this.setData({ _dateLoading: true })
    this._triggerDateFlip()
    this.loadData()
    // 如果加载超时则强制显示加载态
    if (this._dateLoadTimer) clearTimeout(this._dateLoadTimer)
    this._dateLoadTimer = setTimeout(() => {
      this.setData({ _dateLoading: false })
    }, 8000)
  },

  nextDay() {
    const d = new Date(this.data.currentDate)
    d.setDate(d.getDate() + 1)
    const newDate = formatDate(d)
    const today = formatDate(new Date())
    // 计算最大可预约日期（今天+6天，与预约页保持一致）
    const maxDate = new Date()
    maxDate.setDate(maxDate.getDate() + 6)
    const maxDateStr = formatDate(maxDate)
    if (newDate > maxDateStr) {
      wx.showToast({ title: '最多可查看未来7天', icon: 'none' })
      return
    }
    this.setData({ currentDate: newDate })
    this.updateDateDisplay()
    // 保留旧数据，新数据到达后自动替换，避免闪烁
    this.setData({ _dateLoading: true })
    this._triggerDateFlip()
    this.loadData()
    if (this._dateLoadTimer) clearTimeout(this._dateLoadTimer)
    this._dateLoadTimer = setTimeout(() => {
      this.setData({ _dateLoading: false })
    }, 8000)
  },

  /* ---- 快捷导航 ---- */
  goToBooking() {
    safeNavigateTo('/pages/booking/booking/booking')
  },

  goToMyBookings() {
    safeNavigateTo('/pages/booking/myBookings/myBookings')
  },

  goToEvents() {
    safeSwitchTab('/pages/events/events')
  },

  goToAnnouncements() {
    safeNavigateTo('/pages/announcements/announcements')
  },

  /** 点击活动室卡片 → 跳转详情页 */
  goToRoomDetail(e) {
    const { id } = e.currentTarget.dataset
    if (id) {
      safeNavigateTo(`/pages/other/roomDetail/roomDetail?id=${id}`)
    }
  },

  onBook(e) {
    const { roomName, time } = e.detail
    safeNavigateTo(`/pages/booking/booking/booking?date=${this.data.currentDate}&time=${time}&room=${roomName}`)
  },

  onShareAppMessage() {
    return {
      title: '青年社区 - 活动室预约',
      path: 'pages/index/index',
      imageUrl: '/images/logo.png'
    }
  }
})