// profile.js — 个人中心 v4.0
// 使用微信原生 chooseAvatar + nickname 组件获取真实头像昵称
const { safeNavigateTo } = require('../../utils/util')
const { toggleTheme, getEffectiveTheme, resetToAuto } = require('../../utils/theme')
const api = require('../../utils/api')

Page({
  data: {
    _theme: 'light',
    userInfo: null, points: 0, isAdmin: false,
    _shortOpenid: '', _avatarText: '?', _phoneBound: false
  },

  onShow() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.refreshUserInfo()
  },

  /** 标准化用户字段：确保 avatarUrl 存在（数据库存 avatar，WXML 用 avatarUrl） */
  _normalizeUser(user) {
    if (!user) return user
    if (user.avatar && !user.avatarUrl) {
      user.avatarUrl = user.avatar
    }
    if (!user.avatarUrl) {
      user.avatarUrl = ''
    }
    return user
  },

  /** 刷新用户信息 */
  refreshUserInfo() {
    const app = getApp()
    const user = this._normalizeUser(app.globalData.userInfo)
    this.setData({
      userInfo: user || {},
      points: user ? user.points || 0 : 0,
      isAdmin: user ? user.role === 'admin' : false,
      _shortOpenid: '',  // 不再暴露 openid，保护用户隐私
      _avatarText: user?.nickName ? user.nickName[0] || '?' : '?',
      _phoneBound: !!(user && user.phone)
    })
  },

  /** 保存用户信息到全局和缓存 */
  saveUserInfo(userData) {
    const app = getApp()
    // 字段标准化：确保 avatarUrl 存在
    userData = this._normalizeUser(userData)
    app.globalData.userInfo = userData
    try {
      wx.setStorageSync('cached_user', { data: userData, time: Date.now() })
    } catch (e) { /* ignore */ }
    this.refreshUserInfo()
  },

  /** 生成默认昵称：微信用户 + openid 中 '-' 后的字符 */
  _generateDefaultNickname(openid) {
    if (!openid) return '微信用户'
    const parts = openid.split('-')
    const suffix = parts[parts.length - 1] || ''
    return '微信用户' + suffix
  },

  /** 获取或创建用户（返回 userInfo） */
  async ensureUser() {
    const app = getApp()
    let openid = app.globalData.openid || app.globalData.pendingOpenid
    if (!openid) {
      // 等待 handleLogin 完成（通过 Promise 避免竞态）
      if (app._loginPromise) {
        await app._loginPromise
      } else {
        await app.handleLogin()
      }
      openid = app.globalData.openid || app.globalData.pendingOpenid
    }
    if (!openid) {
      wx.showToast({ title: '登录失败，请稍后重试', icon: 'none' })
      return null
    }
    // 查数据库是否有该用户（走云函数）
    const existRes = await api.getUserByOpenid(openid)
    if (existRes.data) {
      return existRes.data
    }
    // 不存在则创建空用户（昵称=微信用户+openid尾缀，便于区分）
    const defaultNick = this._generateDefaultNickname(openid)
    const createRes = await api.createUser(openid, {
      nickName: defaultNick,
      avatar: '',
      phone: ''
    })
    return this._normalizeUser({
      _id: createRes.data?._id || 'pending',
      nickName: defaultNick,
      avatar: '',
      points: 0,
      role: 'user',
      status: 'active',
      openid
    })
  },

  /** 引导用户点击头像获取微信头像 */
  async onGetWechatInfo() {
    wx.showModal({
      title: '设置头像',
      content: '点击上方头像按钮，选择微信头像即可自动设置',
      showCancel: false
    })
  },

  /** 头像选择回调 */
  async onChooseAvatar(e) {
    const avatarUrl = e.detail.avatarUrl
    if (!avatarUrl) return

    let user = await this.ensureUser()
    if (!user) return

    wx.showLoading({ title: '上传中...', mask: true })
    try {
      // 修复：上传头像到云存储（CDN），避免临时路径失效
      const cloudPath = `avatars/${user._id}_${Date.now()}.${avatarUrl.split('.').pop() || 'png'}`
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath,
        filePath: avatarUrl
      })
      const cloudFileId = uploadRes.fileID

      // 更新数据库（存储 cloud:// 永久链接）
      await api.updateUser(user._id, { avatar: cloudFileId })
      // 更新全局（同时设置 avatarUrl）
      this.saveUserInfo({ ...user, avatar: cloudFileId, avatarUrl: cloudFileId })
      wx.showToast({ title: '头像已更新', icon: 'success' })
    } catch (err) {
      wx.showToast({ title: '头像上传失败，请重试', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  /** 昵称输入回调（微信原生 type="nickname" 组件自动填充时触发） */
  async onNicknameInput(e) {
    // 修复：微信原生组件可能不携带 value 或为 undefined
    const nickName = e.detail.value ? e.detail.value.trim() : ''
    if (!nickName || nickName.length < 2) return
    // 延迟保存，等待用户确认（blur 时真正写入）
    this._pendingNickname = nickName
  },

  /** 昵称输入框失焦时保存 */
  async onNicknameBlur(e) {
    // 修复：blur 事件可能不携带 value（微信原生 nickname 组件已知问题），
    // 回退到 input 事件保存的 _pendingNickname
    let nickName = (e.detail.value || '').trim()
    if (!nickName && this._pendingNickname) {
      nickName = this._pendingNickname
    }
    if (!nickName || nickName.length < 2) {
      this._pendingNickname = null
      return
    }
    // 如果和当前昵称一样，跳过
    if (nickName === this.data.userInfo?.nickName) {
      this._pendingNickname = null
      return
    }
    let user = await this.ensureUser()
    if (!user) return
    await api.updateUser(user._id, { nickName })
    this.saveUserInfo({ ...user, nickName })
    this._pendingNickname = null
    wx.showToast({ title: '昵称已设置', icon: 'success' })
  },

  /* ---- 导航 ---- */
  goToMyBookings() { safeNavigateTo('/pages/booking/myBookings/myBookings') },
  goToPoints() { safeNavigateTo('/pages/other/points/points') },
  goToCafeOrders() { safeNavigateTo('/pages/cafe/myOrders/myOrders') },
  goToAnnouncements() { safeNavigateTo('/pages/announcements/announcements') },
  goToFeedback() { safeNavigateTo('/pages/other/feedback/feedback') },
  goToSettings() { safeNavigateTo('/pages/other/settings/settings') },
  goToAdmin() { safeNavigateTo('/pages/admin/admin/admin') },
  goToBindPhone() { safeNavigateTo('/pages/cafe/bindPhone/bindPhone') },

  /* ---- 主题 ---- */
  onToggleTheme() {
    const theme = toggleTheme()
    const app = getApp()
    app.globalData.theme = theme
    this.setData({ _theme: theme })
  },

  onShareAppMessage() {
    const app = getApp()
    return {
      title: '青年社区 - 快来加入我们吧！',
      path: `pages/index/index?inviter=${app.globalData.userInfo?.openid || ''}`,
      imageUrl: '/images/logo.png'
    }
  }
})