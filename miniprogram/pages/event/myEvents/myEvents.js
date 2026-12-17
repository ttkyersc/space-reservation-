// myEvents.js — 我的发布（活动审核状态跟踪）
const { withLoading, showEmpty } = require('../../../utils/loading')
const { safeNavigateTo } = require('../../../utils/util')
const { formatTimeDisplay } = require('../../../utils/time')
const api = require('../../../utils/api')

// 审核状态文案（老数据无 reviewStatus 视为已通过）
const REVIEW_TEXT = { pending: '待审核', approved: '已通过', rejected: '已拒绝' }
const REVIEW_CLASS = { pending: 'tag-pending', approved: 'tag-approved', rejected: 'tag-rejected' }

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    events: [],
    page: 1,
    hasMore: true,
    _loadingMore: false
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
  },

  /** 补全展示字段（预计算，避免 WXML 内联逻辑） */
  _decorate(list) {
    return (list || []).map(e => ({
      ...e,
      _reviewText: REVIEW_TEXT[e.reviewStatus] || '已通过',
      _reviewClass: REVIEW_CLASS[e.reviewStatus] || 'tag-approved',
      _createTimeText: formatTimeDisplay(e.createTime)
    }))
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    const app = getApp()
    if (!app.globalData.userInfo) return
    await withLoading(this, 'list', async () => {
      const res = await api.getMyEvents(1, 20)
      const events = this._decorate(res.data || [])
      this.setData({ events, hasMore: events.length >= 20 })
      if (events.length === 0) showEmpty(this, 'noData', '还没有发布过活动', '', 'event')
    })
  },

  onReachBottom() {
    if (this.data._loadingMore || !this.data.hasMore) return
    this.setData({ _loadingMore: true, page: this.data.page + 1 })
    this.loadMore()
  },

  async loadMore() {
    const res = await api.getMyEvents(this.data.page, 20)
    // ⚠️ 修复：失败时复位状态并回退页码，避免 _loadingMore 永久卡死/翻页跳号
    if (!res.success) {
      this.setData({ _loadingMore: false, page: this.data.page - 1 })
      return
    }
    const newEvents = this._decorate(res.data || [])
    const all = [...this.data.events, ...newEvents]
    this.setData({ events: all, _loadingMore: false, hasMore: newEvents.length >= 20 })
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  goToDetail(e) {
    const id = e.currentTarget.dataset.id
    safeNavigateTo(`/pages/event/eventDetail/eventDetail?id=${id}`)
  },

  goToPublish() {
    safeNavigateTo('/pages/event/publishEvent/publishEvent')
  }
})
