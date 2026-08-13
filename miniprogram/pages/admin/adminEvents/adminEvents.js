const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'list', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    events: [], page: 1, hasMore: true, _loadingMore: false
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  async loadMore() {
    const res = await api.getEvents({}, this.data.page, 20)
    const newEvents = res.data || []
    const all = [...this.data.events, ...newEvents]
    this.setData({ events: all, _loadingMore: false, hasMore: newEvents.length >= 20 })
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    await withLoading(this, 'list', async () => {
      const res = await api.getEvents({}, 1, 20)
      this.setData({ events: res.data || [], hasMore: (res.data || []).length >= 20 })
      if (res.data.length === 0) showEmpty(this, 'noData', '暂无活动')
    })
  },

  onReachBottom() {
    if (this.data._loadingMore || !this.data.hasMore) return
    this.setData({ _loadingMore: true, page: this.data.page + 1 })
    this.loadMore()
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  async onDelete(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('删除活动', '确定删除此活动？')
    if (confirmed) { await api.deleteEvent(id); showToast('已删除', 'success'); this.loadData() }
  }
})