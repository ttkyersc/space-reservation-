// adminUsers.js — 用户管理（修复：使用自定义弹窗替代不支持的 editable modal）
const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'list', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    users: [], keyword: '',
    page: 1, hasMore: true, _loadingMore: false,
    // 积分弹窗状态
    showPointsModal: false, pointsUserId: '', pointsUserName: '', pointsInput: '',
    // 密码弹窗状态
    showPasswordModal: false, pointsValue: 0, passwordUserName: '', passwordInput: ''
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) { clearTimeout(this._navTimer); this._navTimer = null }
  },

  async loadMore() {
    const res = await api.getAllUsers(this.data.keyword, this.data.page, 50)
    const newRaw = res.data || []
    const newUsers = newRaw.map(u => ({ ...u, _avatarText: u.nickName ? u.nickName[0] || '?' : '?' }))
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

  async onPointsConfirm() {
    const points = parseInt(this.data.pointsInput)
    if (isNaN(points) || this.data.pointsInput === '') {
      showToast('请输入有效数字')
      return
    }
    // 增加积分需要密码验证
    if (points > 0) {
      this.setData({
        showPointsModal: false,
        showPasswordModal: true,
        pointsValue: points,
        passwordUserName: this.data.pointsUserName,
        passwordInput: ''
      })
      return
    }
    // 扣分或零分不需要密码
    this.setData({ showPointsModal: false })
    await api.adjustUserPoints(this.data.pointsUserId, points, '管理员手动调整')
    showToast('已调整', 'success')
    this.loadData()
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
    try {
      await api.adjustUserPoints(
        this.data.pointsUserId,
        this.data.pointsValue,
        '线下充值',
        password
      )
      showToast('充值成功', 'success')
      this.loadData()
    } catch (err) {
      showToast(err.message || '密码错误')
    }
  },

  onPasswordCancel() {
    this.setData({ showPasswordModal: false })
  },

  /** 阻止弹窗背景滚动（catchtouchmove 回调） */
  preventDefault() { /* 阻止默认滚动行为 */ },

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