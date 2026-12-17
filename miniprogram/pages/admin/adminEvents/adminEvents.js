// adminEvents.js — 活动管理 v3.1（新增发布审核）
const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const api = require('../../../utils/api')

// 审核状态文案（老数据无 reviewStatus 视为已通过）
const REVIEW_TEXT = { pending: '待审核', approved: '已通过', rejected: '已拒绝' }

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

  /** 补全展示字段（审核状态文案） */
  _decorate(list) {
    return (list || []).map(e => ({
      ...e,
      _reviewText: REVIEW_TEXT[e.reviewStatus] || '已通过',
      _reviewStatus: e.reviewStatus || 'approved'
    }))
  },

  async loadMore() {
    // 管理端模式：callerRole='admin' 返回全部状态（含待审核）
    const res = await api.getEvents({}, this.data.page, 20, 'admin')
    // ⚠️ 修复：失败时复位状态并回退页码，避免 _loadingMore 永久卡死/翻页跳号
    if (!res.success) {
      this.setData({ _loadingMore: false, page: this.data.page - 1 })
      return
    }
    const newEvents = this._decorate(res.data || [])
    const all = [...this.data.events, ...newEvents]
    this.setData({ events: all, _loadingMore: false, hasMore: newEvents.length >= 20 })
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    await withLoading(this, 'list', async () => {
      const res = await api.getEvents({}, 1, 20, 'admin')
      const events = this._decorate(res.data || [])
      this.setData({ events, hasMore: events.length >= 20 })
      if (events.length === 0) showEmpty(this, 'noData', '暂无活动')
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

  /** 审核通过（发布者 +10 积分） */
  async onApprove(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('审核通过', '通过后发布者将获得 +10 积分，确认？')
    if (confirmed) {
      const res = await api.reviewEvent(id, 'approve')
      showToast((res && res.message) || '已通过', 'success')
      this.loadData()
    }
  },

  /** 审核拒绝（不加分） */
  async onReject(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('审核拒绝', '拒绝后该活动将不可见不可报名，且不加分，确认？')
    if (confirmed) {
      await api.reviewEvent(id, 'reject')
      showToast('已拒绝', 'success')
      this.loadData()
    }
  },

  async onDelete(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('删除活动', '确定删除此活动？')
    if (confirmed) {
      await api.deleteEvent(id)
      showToast('已删除', 'success')
      this.loadData()
    }
  }
})
