// index.js — 首页 v3.1
// 新增：点击日期唤起日历弹窗，快速切换日期
const { withLoading } = require('../../utils/loading')
const { safeNavigateTo, safeSwitchTab, enableShareMenu } = require('../../utils/util')
const {
  formatDate,
  formatTime,
  generateTimeSlots,
  buildTimeSlotStatus,
  buildBookingBars,
  shanghaiTodayStr,
  shanghaiDateStr
} = require('../../utils/time')
const api = require('../../utils/api')

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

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
    _dateLoading: false, // 日期切换时，旧数据保留，新数据加载中
    // 日历弹窗
    _showCalendar: false,
    _calendarYear: 0,
    _calendarMonth: 0,
    _calendarDays: [],
    _calendarWeekdays: WEEKDAYS,
    _calendarAnim: '',
    // 梅花飘落动画开关：页面显示时播放，隐藏时暂停以节省资源
    _blossomPlaying: true
  },

  // 防抖：记录上次加载时间

  /** 下拉刷新：清缓存后重新加载 */
  onPullDownRefresh() {
    this._clearBookingsCache()
    // 清除房间缓存，确保从数据库拉取最新数据（走 app 内存缓存层；utils/cache 的 localStorage 层并非 rooms 数据源）
    try {
      const app = getApp()
      if (app.clearCache) app.clearCache('rooms')
    } catch (e) {
      /* ignore */
    }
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
    } catch (e) {
      /* ignore */
    }
  },

  onLoad() {
    enableShareMenu() // 右上角菜单显示「转发给朋友」+「分享到朋友圈」
    const app = getApp()
    this.setData({
      _theme: app.globalData.theme || 'light',
      currentDate: shanghaiTodayStr()
    })
    this.updateDateDisplay()
    this.setGreeting()
    this._hasLoaded = false
    this.loadData()
  },

  /** 页面卸载时清理所有定时器，防止内存泄漏 */
  /** 页面隐藏时暂停梅花动画，降低后台 CPU/GPU 占用 */
  onHide() {
    if (this.data._blossomPlaying) this.setData({ _blossomPlaying: false })
  },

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
    // ⭐ 首页弹窗统一入口：签到提醒优先（有时效性），无签到再弹公告；共用上屏锁互斥
    this._checkOnShowModals()

    const app = getApp()
    // 页面可见时恢复梅花飘落动画
    if (!this.data._blossomPlaying) this.setData({ _blossomPlaying: true })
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

  /* ================================================
     首页弹窗：签到提醒（优先）→ 公告（互斥，一次 onShow 只弹一个）
     ================================================ */

  /** 首页弹窗总入口：先查可签到预约，无则走公告弹窗 */
  _checkOnShowModals() {
    this._checkCheckinPrompt(() => {
      if (!this._modalShowing) this._checkAnnouncementModal()
    })
  },

  /** 检查当前可签到的活动室预约 → wx.showModal 快捷签到（一天内同一预约只提示一次） */
  _checkCheckinPrompt(after) {
    if (this._modalShowing) {
      if (after) after()
      return
    }
    // ⭐ 节流：60s 内最多查一次 getMyBookings，避免频繁切 Tab 触发云函数
    const now = Date.now()
    if (this._lastCheckinCheck && now - this._lastCheckinCheck < 60000) {
      if (after) after()
      return
    }
    this._lastCheckinCheck = now
    const app = getApp()
    const user = app.globalData.userInfo
    if (!user || !user._id) {
      if (after) after()
      return
    }
    try {
      const { findCheckinable, wasPrompted, markPrompted } = require('../../utils/checkinPrompt')
      const api = require('../../utils/api')
      api
        .getMyBookings(user._id, 1, 20)
        .then(res => {
          if (this._modalShowing) {
            if (after) after()
            return
          }
          const target = findCheckinable(res.data || [])
          if (!target || wasPrompted(target._id)) {
            if (after) after()
            return
          }
          this._modalShowing = true
          wx.showModal({
            title: '📅 现在可以签到',
            content: `「${target.roomName || '活动室'}」${target.startTime}-${target.endTime}\n现在签到可获 +5 积分`,
            confirmText: '去签到',
            cancelText: '稍后',
            success: r => {
              markPrompted(target._id)
              if (r.confirm) {
                this._doQuickCheckin(target._id)
              } else {
                this._modalShowing = false
              }
            },
            fail: () => {
              markPrompted(target._id)
              this._modalShowing = false
              if (after) after()
            }
          })
        })
        .catch(() => {
          if (after) after()
        })
    } catch (e) {
      if (after) after()
    }
  },

  /** 快捷签到：调云函数签到，成功后刷新首页预约缓存 */
  async _doQuickCheckin(bookingId) {
    const api = require('../../utils/api')
    const res = await api.checkIn(bookingId)
    this._modalShowing = false
    if (res.success) {
      wx.showToast({ title: '签到成功 +5 积分', icon: 'success' })
      const app = getApp()
      app.globalData._bookingUpdated = true
      if (app.clearBookingCache) app.clearBookingCache()
    } else {
      wx.showToast({ title: (res.error && res.error.message) || '签到失败，请重试', icon: 'none' })
    }
  },

  /* ================================================
     公告弹窗（微信官方 wx.showModal，每账户一天一次，同天新公告可再弹）
     ================================================ */

  /** 检查并弹出最新公告（置顶优先；官方原生弹窗，绝对最顶层；_modalShowing 上屏锁防叠弹） */
  _checkAnnouncementModal() {
    if (this._modalShowing) return
    try {
      const { shouldShow, markShown } = require('../../utils/announcementModal')
      const api = require('../../utils/api')
      api
        .getAnnouncements()
        .then(res => {
          if (this._modalShowing) return
          const target = shouldShow(res.data || [])
          if (!target) return
          this._modalShowing = true
          // 摘要：前 120 字（保留换行分段），提示“有这回事”，完整内容进详情页
          const MAX_LEN = 120
          const brief =
            target.content && target.content.length > MAX_LEN
              ? `${target.content.substring(0, MAX_LEN)}…`
              : target.content || ''
          wx.showModal({
            title: `📢 ${target.title}`,
            content: brief,
            confirmText: '查看公告',
            cancelText: '知道了',
            success: res2 => {
              // 无论确认/取消均标记已弹（一天一次）
              markShown(target.id)
              this._modalShowing = false
              if (res2.confirm && target.id) {
                safeNavigateTo(`/pages/other/announcementDetail/announcementDetail?id=${target.id}`)
              }
            },
            fail: () => {
              markShown(target.id)
              this._modalShowing = false
            }
          })
        })
        .catch(() => {})
    } catch (e) {
      /* 静默失败，不影响首页 */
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
    const isToday = formatDate(d) === shanghaiTodayStr()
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
    const firstDay = new Date(year, month - 1, 1).getDay() // 0=日
    const daysInMonth = new Date(year, month, 0).getDate()
    const daysInPrevMonth = new Date(year, month - 1, 0).getDate()
    const today = shanghaiTodayStr()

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
    if (month === 1) {
      year--
      month = 12
    } else {
      month--
    }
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
    let ny = year
    let nm = month + 1
    if (nm === 13) {
      ny++
      nm = 1
    }
    // 修复：下月第一天超过未来 3 天（今天+2）时禁止翻页，与可预约范围保持一致
    const nextFirst = new Date(ny, nm - 1, 1)
    const maxDate = new Date(`${shanghaiDateStr(2)}T23:59:59+08:00`)
    if (nextFirst > maxDate) {
      wx.showToast({ title: '最多可查看未来3天', icon: 'none' })
      return
    }
    year = ny
    month = nm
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
    const today = shanghaiTodayStr()
    if (date < today) {
      wx.showToast({ title: '不能查看过去日期', icon: 'none' })
      return
    }
    // 禁止选择超过未来 3 天（与预约页可约日期范围保持一致；东八区字符串比较，避免本地时区偏差）
    if (date > shanghaiDateStr(2)) {
      wx.showToast({ title: '最多可查看未来3天', icon: 'none' })
      return
    }
    this.setData({ currentDate: date })
    this.updateDateDisplay()
    this.setData({ rooms: [] })
    this._closeCalendar()
    this.loadData()
  },

  async loadData() {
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
      const today = shanghaiTodayStr()
      const isToday = this.data.currentDate === today
      const nowTime = formatTime(new Date())
      const rooms = rawRooms.map(room => {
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
        const bookingKey =
          visibleBars.length > 0
            ? visibleBars.map(b => b.startTime + b.endTime + b.userId).join('|')
            : ''
        return {
          ...room,
          _timeSlots: buildTimeSlotStatus(roomBookings, timeSlots),
          _bookingBars: buildBookingBars(visibleBars),
          _bookingCount: activeBookingCount,
          _updateKey: room._id + (bookingKey ? `_${bookingKey}` : '')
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

  prevDay() {
    const d = new Date(this.data.currentDate)
    d.setDate(d.getDate() - 1)
    const newDate = formatDate(d)
    const today = shanghaiTodayStr()
    // 修复：禁止翻到过去日期
    if (newDate < today) {
      wx.showToast({ title: '不能查看过去日期', icon: 'none' })
      return
    }
    this.setData({ currentDate: newDate })
    this.updateDateDisplay()
    // 保留旧数据，新数据到达后自动替换，避免闪烁
    this.setData({ _dateLoading: true })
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
    // 计算最大可查看日期（今天+2天，共3天，与预约页保持一致；东八区）
    const maxDateStr = shanghaiDateStr(2)
    if (newDate > maxDateStr) {
      wx.showToast({ title: '最多可查看未来3天', icon: 'none' })
      return
    }
    this.setData({ currentDate: newDate })
    this.updateDateDisplay()
    // 保留旧数据，新数据到达后自动替换，避免闪烁
    this.setData({ _dateLoading: true })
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
    safeNavigateTo(
      `/pages/booking/booking/booking?date=${this.data.currentDate}&time=${time}&room=${roomName}`
    )
  },

  onShareAppMessage() {
    return {
      title: '梅林青年共创空间 - 活动室预约',
      path: 'pages/index/index',
      imageUrl: '/images/logo.png'
    }
  },

  /** 分享到朋友圈（仅 Android + 正式版可见；imageUrl 需 https 网络图，省略则用页面截图） */
  onShareTimeline() {
    return {
      title: '梅林青年共创空间 - 活动室预约'
    }
  }
})
