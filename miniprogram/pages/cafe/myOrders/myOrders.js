// myOrders.js — 我的咖啡订单页 v1.0
const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const { formatTimeDisplay } = require('../../../utils/time')
const { CONFIG } = require('../../../utils/config')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'list', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    orders: [],
    filteredOrders: [],
    currentStatus: 'all',
    statusTabs: [
      { label: '全部', value: 'all' },
      { label: '待取餐', value: 'pending' },
      { label: '已取餐', value: 'picked' },
      { label: '已取消', value: 'cancelled' }
    ]
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) {
      this.setData({ _theme: app.globalData.theme })
    }
    // 每次进入刷新数据
    this.loadData()
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  async loadData() {
    const app = getApp()
    if (!app.globalData.userInfo) return

    await withLoading(this, 'list', async () => {
      const res = await api.getMyCoffeeOrders(app.globalData.userInfo._id)
      let orders = res.data || []
      const now = Date.now()
      const cancelTimeout = (CONFIG.cafe.cancelTimeoutMinutes || 3) * 60 * 1000
      // 预计算所有派生数据，避免在 WXML 中调用函数
      orders = orders.map(o => ({
        ...o,
        _createTime: formatTimeDisplay(o.createTime),
        _canCancel: o.status === 'pending' && (now - new Date(o.createTime).getTime()) < cancelTimeout
      }))
      this.setData({ orders })
      this.filterOrders()
    })
  },

  filterOrders() {
    const { orders, currentStatus } = this.data
    let filtered = orders
    if (currentStatus !== 'all') {
      filtered = orders.filter(o => o.status === currentStatus)
    }
    this.setData({ filteredOrders: filtered })
    if (filtered.length === 0) {
      showEmpty(this, 'noData', '暂无订单')
    }
  },

  onStatusChange(e) {
    this.setData({ currentStatus: e.currentTarget.dataset.value })
    this.filterOrders()
  },

  async onCancelOrder(e) {
    const orderId = e.currentTarget.dataset.id
    const order = this.data.orders.find(o => o._id === orderId)
    if (!order) return

    const confirmed = await showModal('取消订单', `取消后将退还 ${order.totalAmount} 积分，确定取消？`)
    if (!confirmed) return

    try {
      const res = await api.cancelCoffeeOrder(orderId)
      if (res.success) {
        showToast('已取消，积分已退回', 'success')
        // 刷新余额
        const app = getApp()
        if (app.globalData.userInfo) {
          app.globalData.userInfo.points += order.totalAmount
          // 修复：同步更新 Storage 缓存
          if (app.saveUserInfoToCache) app.saveUserInfoToCache(app.globalData.userInfo)
        }
        this.loadData()
      } else {
        // 修复：catchError 不抛异常，失败时展示后端返回的错误信息
        showToast(res.error?.message || '取消失败')
      }
    } catch (err) {
      showToast(err.message || '取消失败')
    }
  }
})