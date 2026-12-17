const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    bookings: [],
    filterDate: '',
    filterStatus: '',
    page: 1,
    hasMore: true,
    _loadingMore: false,
    statusOptions: [
      { label: '全部', value: '' },
      { label: '待使用', value: 'active' },
      { label: '已签到', value: 'completed' },
      { label: '已取消', value: 'cancelled' },
      { label: '爽约', value: 'noshow' }
    ]
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.checkAuth()
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  async checkAuth() {
    const app = getApp()
    if (!app.globalData.userInfo || app.globalData.userInfo.role !== 'admin') {
      showToast('无权限')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
      return
    }
    this.loadData()
  },

  /** 日期筛选变化 */
  onFilterDateChange(e) {
    this.setData({ filterDate: e.detail.value })
    this.loadData()
  },

  /** 清除日期筛选 */
  onClearFilter() {
    this.setData({ filterDate: '' })
    this.loadData()
  },

  /** 状态筛选变化 */
  onFilterStatusChange(e) {
    this.setData({ filterStatus: e.currentTarget.dataset.status })
    this.loadData()
  },

  async loadMore() {
    // 修复：传 filterDate + filterStatus 到服务端，避免客户端过滤
    const res = await api.getAllBookings(
      this.data.filterDate,
      this.data.page,
      50,
      this.data.filterStatus
    )
    // ⚠️ 修复：失败时复位状态并回退页码，避免 _loadingMore 永久卡死/翻页跳号
    if (!res.success) {
      this.setData({ _loadingMore: false, page: this.data.page - 1 })
      return
    }
    const newData = res.data || []
    const all = [...this.data.bookings, ...newData]
    this.setData({ bookings: all, _loadingMore: false, hasMore: newData.length >= 50 })
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    await withLoading(this, 'list', async () => {
      // 修复：传 filterDate + filterStatus 到服务端，避免客户端过滤
      const res = await api.getAllBookings(this.data.filterDate, 1, 50, this.data.filterStatus)
      const data = res.data || []
      this.setData({ bookings: data, hasMore: data.length >= 50 })
      if (data.length === 0) showEmpty(this, 'noData', '暂无预约记录')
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

  async onCheckIn(e) {
    const id = e.currentTarget.dataset.id
    const res = await api.checkIn(id)
    if (res.success) {
      showToast('签到成功', 'success')
      const app = getApp()
      if (app.clearBookingCache) app.clearBookingCache()
      this.loadData()
    }
  },

  async onCancel(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('确认', '确定取消此预约？')
    if (confirmed) {
      await api.cancelBooking(id)
      showToast('已取消', 'success')
      const app = getApp()
      if (app.clearBookingCache) app.clearBookingCache()
      this.loadData()
    }
  }
})
