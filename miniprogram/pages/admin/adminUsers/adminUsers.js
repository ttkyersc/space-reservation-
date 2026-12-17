// adminUsers.js — 用户管理（修复：使用自定义弹窗替代不支持的 editable modal）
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
    users: [],
    keyword: '',
    page: 1,
    hasMore: true,
    _loadingMore: false,
    // 积分弹窗状态
    showPointsModal: false,
    pointsUserId: '',
    pointsUserName: '',
    pointsInput: '',
    // 密码弹窗状态
    showPasswordModal: false,
    pointsValue: 0,
    passwordUserName: '',
    passwordInput: ''
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  async loadMore() {
    const res = await api.getAllUsers(this.data.keyword, this.data.page, 50)
    // ⚠️ 修复：失败时复位状态并回退页码，避免 _loadingMore 永久卡死/翻页跳号
    if (!res.success) {
      this.setData({ _loadingMore: false, page: this.data.page - 1 })
      return
    }
    const newRaw = res.data || []
    const newUsers = newRaw.map(u => ({
      ...u,
      _avatarText: u.nickName ? u.nickName[0] || '?' : '?'
    }))
    const all = [...this.data.users, ...newUsers]
    this.setData({ users: all, _loadingMore: false, hasMore: newUsers.length >= 50 })
  },

  async loadData() {
    this.setData({ page: 1, hasMore: true })
    await withLoading(this, 'list', async () => {
      const res = await api.getAllUsers(this.data.keyword, 1, 50)
      const users = (res.data || []).map(u => ({
        ...u,
        _avatarText: u.nickName ? u.nickName[0] || '?' : '?'
      }))
      this.setData({ users, hasMore: users.length >= 50 })
      if (users.length === 0) showEmpty(this, 'noResult', '无匹配用户')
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

  // 修复：用自定义弹窗替代 wx.showModal editable（该 API 在微信小程序中不存在）
  onAdjustPoints(e) {
    const { id, name } = e.currentTarget.dataset
    this.setData({
      showPointsModal: true,
      pointsUserId: id,
      pointsUserName: name || '用户',
      pointsInput: ''
    })
  },

  onPointsInput(e) {
    this.setData({ pointsInput: e.detail.value })
  },

  /** 积分确认：加分与扣分均需管理密码（服务端强制校验，防止误操作/盗号） */
  onPointsConfirm() {
    const points = parseInt(this.data.pointsInput)
    if (isNaN(points) || this.data.pointsInput === '') {
      showToast('请输入有效数字')
      return
    }
    // 统一走密码弹窗（加分/扣分），避免以前扣分路径不校验密码导致“假成功”
    this.setData({
      showPointsModal: false,
      showPasswordModal: true,
      pointsValue: points,
      passwordUserName: this.data.pointsUserName,
      passwordInput: ''
    })
  },

  onPointsCancel() {
    this.setData({ showPointsModal: false })
  },

  /* ---- 密码弹窗 ---- */
  onPasswordInput(e) {
    this.setData({ passwordInput: e.detail.value })
  },

  async onPasswordConfirm() {
    const password = this.data.passwordInput
    if (!password) {
      showToast('请输入管理密码')
      return
    }
    this.setData({ showPasswordModal: false })
    // ⚠️ 修复：catchError 不抛异常，必须检查 res.success，否则密码错误也会提示成功
    const value = this.data.pointsValue
    const res = await api.adjustUserPoints(
      this.data.pointsUserId,
      value,
      value > 0 ? '线下充值' : '管理员手动调整',
      password
    )
    if (res && res.success) {
      showToast(value > 0 ? '充值成功' : '调整成功', 'success')
      this.loadData()
    } else {
      // detail 为云函数返回的原始 message（如“管理密码错误”），比通用文案更准确
      const detail = res && res.error && res.error.detail
      showToast(detail || '调整失败，请重试')
    }
  },

  onPasswordCancel() {
    this.setData({ showPasswordModal: false })
  },

  /** 阻止弹窗背景滚动（catchtouchmove 回调） */
  preventDefault() {
    /* 阻止默认滚动行为 */
  },

  async onUnfreeze(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('解冻用户', '确定解冻该用户？')
    if (confirmed) {
      await api.unfreezeUser(id)
      showToast('已解冻', 'success')
      this.loadData()
    }
  }
})
