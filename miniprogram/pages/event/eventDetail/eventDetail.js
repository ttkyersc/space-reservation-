const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal, enableShareMenu } = require('../../../utils/util')
const { formatTimeDisplay } = require('../../../utils/time')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'detail',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    event: null,
    isRegistered: false,
    registrations: [],
    comments: [],
    commentText: '',
    isAdmin: false
  },

  /** 页面卸载时清理所有定时器，防止内存泄漏 */
  onUnload() {
    if (this._progressTimer) {
      clearTimeout(this._progressTimer)
      this._progressTimer = null
    }
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  onLoad(options) {
    enableShareMenu() // 右上角菜单显示「转发给朋友」+「分享到朋友圈」
    const app = getApp()
    this.setData({
      _theme: app.globalData.theme || 'light',
      eventId: options.id,
      isAdmin: (app.globalData.userInfo && app.globalData.userInfo.role === 'admin') || false
    })
    if (options.id) this.loadData()
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
  },

  async loadData() {
    await withLoading(this, 'detail', async () => {
      // ⭐ 优化：使用合并查询，1次云函数替代3次
      const detailRes = await api.getEventDetail(this.data.eventId)
      const { event, registrations, comments } = detailRes.data || {}
      // 修复：将 nickName 映射到 userName（WXML 使用 userName）
      const fmtComments = (comments || []).map(c => ({
        ...c,
        userName: c.userName || c.nickName || '匿名',
        _createTime: formatTimeDisplay(c.createTime),
        _avatarText: (c.userName || c.nickName || '?')[0] || '?'
      }))
      const app = getApp()
      // 修复：isRegistered 不再直接比较脱敏后的 userId，改用云函数返回的 isCurrentUser
      let isRegistered = (registrations || []).some(r => r.isCurrentUser)
      // 兜底：若云函数未返回 isCurrentUser 字段（旧版本），回退到 userId 比较
      if (
        !isRegistered &&
        registrations &&
        registrations.length &&
        registrations.some(r => r.isCurrentUser === undefined)
      ) {
        isRegistered = registrations.some(
          r => r.userId === app.globalData.userInfo?._id && !r._userIdMasked
        )
      }
      // ⭐ 预计算百分比（WXML 不支持 .toFixed()）
      const _progressPercent = event
        ? Math.round(((event.registrations || 0) / (event.quota || 1)) * 100)
        : 0
      // ⭐ 活动是否已结束（东八区），用于禁用报名按钮
      const _ended = event
        ? (() => {
            if (!event.endTime) return false
            const endTs = new Date(`${String(event.endTime).replace(' ', 'T')}+08:00`).getTime()
            return !isNaN(endTs) && endTs <= Date.now()
          })()
        : false
      // ⭐ 审核状态（pending 审核中 / rejected 未通过 / 其他视为已通过）
      const rs = event ? event.reviewStatus : ''
      const _reviewPending = rs === 'pending'
      const _reviewRejected = rs === 'rejected'
      // 初始设0，延时触发弹性动画填充到目标值
      this.setData({
        event,
        registrations,
        comments: fmtComments,
        isRegistered,
        _ended,
        _reviewPending,
        _reviewRejected,
        _progressPercent: 0
      })
      this._progressTimer = setTimeout(() => {
        this.setData({ _progressPercent })
      }, 200)
      if (!event) showEmpty(this, 'noData', '', '', 'event')
    })
  },

  async onRegister() {
    const app = getApp()
    if (!app.globalData.userInfo) {
      showToast('请先登录')
      return
    }
    const res = await api.registerEvent(this.data.eventId, app.globalData.userInfo._id)
    if (res.success) {
      showToast('报名成功', 'success')
      const { requestSubscribe, TEMPLATES } = require('../../../utils/message')
      requestSubscribe(TEMPLATES.EVENT_REMINDER)
      this.loadData()
    } else {
      // ⚠️ 修复：catchError 不抛异常，必须检查 res.success，失败时展示具体原因
      // detail 为云函数返回的原始 message（如“名额已满/已报名/活动已结束”）
      const detail = res.error && res.error.detail
      showToast(detail || '报名失败，请稍后再试')
    }
  },

  async onCancelRegister() {
    const app = getApp()
    const confirmed = await showModal('取消报名', '确定要取消报名吗？')
    if (confirmed) {
      await api.cancelRegistration(this.data.eventId, app.globalData.userInfo._id)
      showToast('已取消', 'success')
      this.loadData()
    }
  },

  onCommentInput(e) {
    this.setData({ commentText: e.detail.value })
  },

  async onSendComment() {
    const content = this.data.commentText.trim()
    if (!content) {
      showToast('请输入评论内容')
      return
    }
    const app = getApp()
    // 修复：字段名使用 nickName（与云函数一致），移除 avatar（云函数不处理）
    const res = await api.addComment({
      eventId: this.data.eventId,
      userId: app.globalData.userInfo._id,
      nickName: app.globalData.userInfo.nickName || '匿名',
      content
    })
    this.setData({ commentText: '' })
    showToast('评论成功', 'success')
    // 修复：直接通过 addComment 返回值更新本地数组，避免重复请求
    if (res.success && res.data?._id) {
      const nickName = app.globalData.userInfo.nickName || '匿名'
      const newComment = {
        _id: res.data._id,
        eventId: this.data.eventId,
        userId: app.globalData.userInfo._id,
        nickName,
        userName: nickName, // 修复：同时设置 userName 供 WXML 使用
        content,
        _createTime: formatTimeDisplay(new Date()),
        _avatarText: nickName[0] || '?'
      }
      const comments = [newComment, ...this.data.comments]
      this.setData({ comments })
    }
  },

  async onDeleteEvent() {
    const confirmed = await showModal('删除活动', '确定要删除这个活动吗？')
    if (confirmed) {
      await api.deleteEvent(this.data.eventId)
      showToast('已删除', 'success')
      this._navTimer = setTimeout(() => wx.navigateBack(), 1500)
    }
  },

  onShareAppMessage() {
    const event = this.data.event
    return {
      title: event ? `【活动】${event.title}` : '梅林青年共创空间活动',
      path: `pages/event/eventDetail/eventDetail?id=${this.data.eventId}`,
      imageUrl: '/images/logo.png'
    }
  },

  /** 分享到朋友圈（仅 Android + 正式版可见；query 只支持 key=value） */
  onShareTimeline() {
    const event = this.data.event
    const share = {
      title: event ? `【活动】${event.title}` : '梅林青年共创空间活动'
    }
    if (this.data.eventId) share.query = `id=${this.data.eventId}`
    return share
  }
})
