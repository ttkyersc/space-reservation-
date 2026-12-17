const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    feedbacks: []
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  async loadData() {
    await withLoading(this, 'list', async () => {
      const res = await api.getFeedbacks()
      this.setData({ feedbacks: res.data || [] })
      if (res.data.length === 0) showEmpty(this, 'noData', '暂无反馈')
    })
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  async onUpdateStatus(e) {
    const { id, status } = e.currentTarget.dataset
    const newStatus = status === 'pending' ? 'resolved' : 'pending'
    const res = await api.updateFeedbackStatus(id, newStatus)
    if (res.success) {
      showToast('已更新', 'success')
      this.loadData()
    }
  }
})
