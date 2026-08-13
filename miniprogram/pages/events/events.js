const { withLoading, showEmpty } = require('../../utils/loading')
const { safeNavigateTo } = require('../../utils/util')
const api = require('../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'card', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    events: [], filteredEvents: [],
    categories: ['全部', '运动', '学习', '社交', '志愿', '其他'],
    currentCategory: '全部',
    statusTabs: ['全部', '进行中', '即将开始', '已结束'],
    currentStatus: '全部',
    page: 1, pageSize: 20, hasMore: true, _loadingMore: false,
    _tabIndicatorLeft: 0, _tabIndicatorWidth: 0
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
    // 有数据时静默刷新（不显示骨架屏），无数据时显示加载状态
    if (this.data.events.length > 0) {
      this._silentRefresh()
    } else {
      this.loadData()
    }
  },

  onReachBottom() {
    if (this.data._loadingMore || !this.data.hasMore) return
    this.setData({ _loadingMore: true, page: this.data.page + 1 })
    this.loadMore()
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  /** 构建服务端筛选条件（分类 + 时间状态） */
  _buildFilter() {
    const filter = {}
    if (this.data.currentCategory !== '全部') filter.category = this.data.currentCategory
    // 状态筛选移到服务端，避免客户端逐页过滤性能问题
    const statusMap = { '全部': '', '进行中': 'active', '即将开始': 'upcoming', '已结束': 'ended' }
    const timeStatus = statusMap[this.data.currentStatus] || ''
    if (timeStatus) filter.timeStatus = timeStatus
    return filter
  },

  /** 获取东八区当前时间字符串（与服务端 handleGetEvents 一致） */
  _shanghaiNowStr() {
    const now = new Date()
    // Asia/Shanghai = UTC+8，无夏令时。用 UTC+8 偏移 + getUTC*() 得到东八区墙钟时间
    const sh = new Date(now.getTime() + 8 * 60 * 60 * 1000)
    const pad = n => String(n).padStart(2, '0')
    return `${sh.getUTCFullYear()}-${pad(sh.getUTCMonth()+1)}-${pad(sh.getUTCDate())} ${pad(sh.getUTCHours())}:${pad(sh.getUTCMinutes())}`
  },

  /** 为每个活动补充状态信息（进行中/即将开始/已结束）和预计算字段 */
  _decorateEvents(list) {
    // 修复：用东八区时间与服务端筛选保持一致，避免用户本地时区不同导致状态展示不一致
    const nowStr = this._shanghaiNowStr()
    return (list || []).map(e => {
      let _status = 'upcoming'
      let _statusText = '即将开始'
      if (e.startTime && e.endTime && e.startTime <= nowStr && e.endTime >= nowStr) {
        _status = 'active'
        _statusText = '进行中'
      } else if (e.endTime && e.endTime < nowStr) {
        _status = 'ended'
        _statusText = '已结束'
      }
      // 预计算进度百分比，避免 WXML 中内联计算
      const registrations = e.registrations || 0
      const quota = e.quota || 1
      const _progressPct = Math.min(100, Math.round((registrations / quota) * 100))
      return { ...e, _status, _statusText, _progressPct }
    })
  },

  /** 静默刷新：保留旧数据，后台更新，不闪骨架屏 */
  async _silentRefresh() {
    const app = getApp()
    // 缓存未过期则不请求
    if (app.getCache && app.getCache('events')) return
    this.setData({ page: 1, hasMore: true })
    try {
      const filter = this._buildFilter()
      const res = await api.getEvents(filter, 1, this.data.pageSize)
      const events = this._decorateEvents(res.data || [])
      this.setData({ events, hasMore: events.length >= this.data.pageSize })
      this.filterByStatus()
      this._updateTabIndicator()
      if (app.setCache && !filter.category && !filter.timeStatus) {
        app.setCache('events', events)
      }
    } catch (e) { /* 静默刷新失败不影响已有数据 */ }
  },

  async loadMore() {
    const filter = this._buildFilter()
    const res = await api.getEvents(filter, this.data.page, this.data.pageSize)
    const newEvents = this._decorateEvents(res.data || [])
    const allEvents = [...this.data.events, ...newEvents]
    this.setData({
      events: allEvents,
      _loadingMore: false,
      hasMore: newEvents.length >= this.data.pageSize
    })
    this.filterByStatus()
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    await withLoading(this, 'card', async () => {
      const filter = this._buildFilter()
      const res = await api.getEvents(filter, 1, this.data.pageSize)
      const events = this._decorateEvents(res.data || [])
      this.setData({ events, hasMore: events.length >= this.data.pageSize })
      this.filterByStatus()
      this._updateTabIndicator()
      try {
        const app = getApp()
        if (app.setCache && !filter.category && !filter.timeStatus) {
          app.setCache('events', events)
        }
      } catch (e) { /* ignore */ }
    })
  },

  filterByStatus() {
    // 修复：服务端已按时间状态筛选，客户端仅做展示（无需再过滤）
    this.setData({ filteredEvents: [...this.data.events] })
    if (this.data.events.length === 0) showEmpty(this, 'noResult', '', '', 'event')
  },

  /** 更新弹性指示器位置 */
  _updateTabIndicator() {
    const query = wx.createSelectorQuery().in(this)
    query.selectAll('.category-tab').fields({ dataset: true, rect: true }, (rects) => {
      const activeIndex = this.data.categories.indexOf(this.data.currentCategory)
      if (activeIndex >= 0 && rects && rects[activeIndex] && rects[0]) {
        const rect = rects[activeIndex]
        this.setData({
          _tabIndicatorLeft: rect.left - rects[0].left,
          _tabIndicatorWidth: rect.width
        })
      }
    }).exec()
  },

  onCategoryTap(e) {
    this.setData({ currentCategory: e.currentTarget.dataset.cat })
    // 修复：切换分类时从服务端重新加载
    this.loadData()
  },

  onStatusTap(e) {
    this.setData({ currentStatus: e.currentTarget.dataset.status })
    // 修复：状态筛选移到服务端，切换时从服务端重新加载
    this.loadData()
  },

  goToDetail(e) {
    const id = e.currentTarget.dataset.id
    safeNavigateTo(`/pages/event/eventDetail/eventDetail?id=${id}`)
  },

  goToPublish() {
    safeNavigateTo('/pages/event/publishEvent/publishEvent')
  },

  onShareAppMessage() {
    return { title: '青年社区 - 精彩活动', path: 'pages/events/events', imageUrl: '/images/logo.png' }
  }
})