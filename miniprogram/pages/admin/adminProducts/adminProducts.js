// adminProducts.js — 咖啡商品管理页 v1.0
const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const { checkAdminAuth } = require('../../../utils/auth')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'list', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    products: []
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.checkAuth()
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) { clearTimeout(this._navTimer); this._navTimer = null }
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) {
      this.setData({ _theme: app.globalData.theme })
    }
  },

  async checkAuth() {
    if (!checkAdminAuth()) return
    this.loadData()
  },

  async loadData() {
    await withLoading(this, 'list', async () => {
      // 修复：统一走 api.js 的 getAllProducts，不直接调用云函数
      const res = await api.getAllProducts()
      const products = res.data || []
      this.setData({ products })
      if (products.length === 0) showEmpty(this, 'noData', '暂无商品，请联系开发者添加')
    })
  },

  async onToggleStatus(e) {
    const { id, status } = e.currentTarget.dataset
    const newStatus = status === 'online' ? 'offline' : 'online'
    const action = newStatus === 'online' ? '重新上架' : '设为售完'

    const confirmed = await showModal('确认', `确定${action}该商品？`)
    if (!confirmed) return

    try {
      const res = await api.toggleProductStatus(id, newStatus)
      if (res.success) {
        showToast(action + '成功', 'success')
        this.loadData()
      }
    } catch (err) {
      const msg = err.message || '操作失败'
      showToast(msg.includes('权限') ? '无权限执行此操作' : msg)
    }
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  }
})