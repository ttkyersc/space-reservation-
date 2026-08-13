// adminOrders.js — 咖啡订单管理页 v1.1
const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const { formatTimeDisplay } = require('../../../utils/time')
const { checkAdminAuth } = require('../../../utils/auth')
const { requestSubscribe, TEMPLATES, isPlaceholderTemplate } = require('../../../utils/message')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'list', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    orders: [],
    stats: null,
    currentStatus: 'pending',
    statusTabs: [
      { label: '待取餐', value: 'pending' },
      { label: '已取餐', value: 'picked' },
      { label: '已取消', value: 'cancelled' },
      { label: '全部', value: 'all' }
    ],
    _subscribed: false
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.checkAuth()
  },

  /** 页面卸载时清理定时器和音频，防止内存泄漏 */
  onUnload() {
    this.stopPolling()
    if (this._navTimer) { clearTimeout(this._navTimer); this._navTimer = null }
    if (this._audio) { this._audio.destroy(); this._audio = null }
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) {
      this.setData({ _theme: app.globalData.theme })
    }
    // 轮询生命周期由 onLoad -> checkAuth -> startPolling 管理
    // （页面保留在栈中时轮询继续；页面被销毁后再进入会重新 onLoad 触发 startPolling）
    // 无需在 onShow 重复重启，避免重置 _seenPending 或定时器泄漏
  },

  async checkAuth() {
    if (!checkAdminAuth()) return
    this.setData({ _authorized: true })
    this.loadData()
    this.loadStats()
    this.startPolling()
    const subs = wx.getStorageSync('youth_cache_subscriptions') || {}
    this.setData({ _subscribed: !!subs.orderNew })
  },

  /** 订阅新订单通知（一次性订阅，发一次消耗一次配额） */
  async onSubscribe() {
    // 修复：模板未配置时给出明确提示，避免显示"订阅失败"误导用户
    if (isPlaceholderTemplate(TEMPLATES.ORDER_NEW)) {
      showToast('该功能尚未配置模板，请联系开发者', 'none')
      return
    }
    const accepted = await requestSubscribe(TEMPLATES.ORDER_NEW)
    if (accepted) {
      try {
        const subs = wx.getStorageSync('youth_cache_subscriptions') || {}
        subs.orderNew = true
        wx.setStorageSync('youth_cache_subscriptions', subs)
        this.setData({ _subscribed: true })
      } catch (e) {}
      showToast('已订阅，新订单将推送通知', 'success')
    } else {
      showToast('未订阅成功，请重试')
    }
  },

  /* ===== 轮询 + 声音提示 ===== */
  startPolling() {
    this.stopPolling()
    this._seenPending = new Set()
    // 记录当前已见订单ID，避免首次进入就误报
    // 修复：await 初始化完成后再启动定时器，避免竞态
    ;(async () => {
      try {
        const res = await api.getAllCoffeeOrders('pending', 1, 50)
        ;(res.data || []).forEach(o => this._seenPending.add(o._id))
      } catch (e) { /* ignore */ }
      this._pollingTimer = setInterval(() => this.pollNewOrders(), 15000)
    })()
  },

  stopPolling() {
    if (this._pollingTimer) { clearInterval(this._pollingTimer); this._pollingTimer = null }
  },

  async pollNewOrders() {
    try {
      const res = await api.getAllCoffeeOrders('pending', 1, 50)
      if (!res.success) return
      const orders = res.data || []
      // 找出不在已见集合中的新订单
      const newOnes = orders.filter(o => {
        if (this._seenPending.has(o._id)) return false
        this._seenPending.add(o._id)
        return true
      })
      if (newOnes.length > 0) {
        this.refreshList()
        this.playAlert(newOnes)
      }
    } catch (e) { /* ignore */ }
  },

  /** 刷新当前列表（保持当前状态筛选） */
  refreshList() {
    this.loadData()
    this.loadStats()
  },

  /** 播放提示音 + 振动（静默失败不影响主流程） */
  playAlert(newOrders) {
    const names = newOrders.map(o => `${o.userName || '用户'}(${o.pickupCode || ''})`).join('、')
    wx.showToast({ title: `🔔 新订单: ${names}`, icon: 'none', duration: 3000 })
    try { wx.vibrateShort({ type: 'medium' }) } catch (e) {}
    try {
      if (!this._audio) this._audio = wx.createInnerAudioContext()
      // ⚠️ 替换为你的提示音文件地址（或放在项目 images/ 目录下用相对路径）
      this._audio.src = 'https://cdn.jsdelivr.net/gh/meeDamian/notification@master/notification.ogg'
      this._audio.play()
    } catch (e) { /* ignore */ }
  },

  async loadData() {
    await withLoading(this, 'list', async () => {
      const status = this.data.currentStatus === 'all' ? '' : this.data.currentStatus
      const res = await api.getAllCoffeeOrders(status)
      let orders = res.data || []
      orders = orders.map(o => ({
        ...o,
        _createTime: formatTimeDisplay(o.createTime)
      }))
      this.setData({ orders })
      if (orders.length === 0) showEmpty(this, 'noData', '暂无订单')
    })
  },

  async loadStats() {
    try {
      const res = await api.getCoffeeStats()
      if (res.success) {
        this.setData({ stats: res.data })
      }
    } catch (e) { /* ignore */ }
  },

  onStatusChange(e) {
    this.setData({ currentStatus: e.currentTarget.dataset.value })
    this.loadData()
  },

  async onPickup(e) {
    const orderId = e.currentTarget.dataset.id
    const confirmed = await showModal('核销确认', '确认该用户已取餐？')
    if (!confirmed) return

    try {
      const res = await api.pickupCoffeeOrder(orderId)
      if (res.success) {
        showToast('核销成功', 'success')
        this.loadData()
        this.loadStats()
      }
    } catch (err) {
      showToast(err.message || '核销失败')
    }
  },

  /** 管理员强制取消订单（不受 3 分钟限制） */
  async onAdminCancel(e) {
    const orderId = e.currentTarget.dataset.id
    const confirmed = await showModal('取消订单', '确定取消该订单并退回积分？')
    if (!confirmed) return
    try {
      const res = await api.adminCancelCoffeeOrder(orderId, '管理员取消')
      if (res.success) {
        showToast('已取消并退回积分', 'success')
        this.loadData()
        this.loadStats()
      }
    } catch (err) {
      showToast(err.message || '取消失败')
    }
  },

  onPullDownRefresh() {
    // 重置已见订单集合，下拉刷新视为重新同步（避免误报新订单）
    this._seenPending = new Set()
    // 修复：先同步已见订单，再加载数据，确保新订单不会遗漏
    ;(async () => {
      try {
        const res = await api.getAllCoffeeOrders('pending', 1, 50)
        ;(res.data || []).forEach(o => this._seenPending.add(o._id))
      } catch (e) { /* ignore */ }
      await Promise.all([this.loadData(), this.loadStats()])
      wx.stopPullDownRefresh()
    })()
  }
})