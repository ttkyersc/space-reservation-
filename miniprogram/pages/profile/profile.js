// profile.js — 个人中心 v4.0
// 使用微信原生 chooseAvatar + nickname 组件获取真实头像昵称
const { safeNavigateTo, enableShareMenu } = require('../../utils/util')
const { toggleTheme } = require('../../utils/theme')
const { ensurePrivacyAuthorized } = require('../../utils/privacy')
const api = require('../../utils/api')

Page({
  data: {
    _theme: 'light',
    userInfo: null,
    points: 0,
    isAdmin: false,
    _shortOpenid: '',
    _avatarText: '?',
    _showGuide: false // 完善资料引导弹窗
  },

  onShow() {
    enableShareMenu() // 右上角菜单显示「转发给朋友」+「分享到朋友圈」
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

  /** 刷新用户信息（未登录且 openid 可用时自动建档） */
  async refreshUserInfo() {
    const app = getApp()
    let user = this._normalizeUser(app.globalData.userInfo)
    // ⭐ 自动建档：登录成功但数据库无记录时，进「我的」页自动创建。
    // 体验优化：登录与头像/昵称解耦——头像昵称变成「可选完善资料」，
    // 不再要求用户先点头像/填昵称才能建档（修复「一直未登录/空白头像」）
    if (!user && !this._autoEnsureFailed) {
      const created = await this.ensureUser()
      if (created) {
        user = created
        this.saveUserInfo(created)
        this._maybeShowGuide(created)
      } else {
        // 建档失败（网络/云函数异常）：本次会话不再自动重试，避免每次 onShow 重复请求
        this._autoEnsureFailed = true
      }
    }
    this.setData({
      userInfo: user || {},
      points: user ? user.points || 0 : 0,
      isAdmin: user ? user.role === 'admin' : false,
      _shortOpenid: '', // 不再暴露 openid，保护用户隐私
      _avatarText: user?.nickName ? user.nickName[0] || '?' : '?'
    })
  },

  /** 保存用户信息到全局和缓存 */
  saveUserInfo(userData) {
    const app = getApp()
    // 字段标准化：确保 avatarUrl 存在
    const normalized = this._normalizeUser(userData)
    app.globalData.userInfo = normalized
    try {
      wx.setStorageSync('cached_user', { data: normalized, time: Date.now() })
    } catch (e) {
      /* ignore */
    }
    this.refreshUserInfo()
  },

  /** 生成默认昵称：微信用户 + openid 中 '-' 后的字符 */
  _generateDefaultNickname(openid) {
    if (!openid) return '微信用户'
    const parts = openid.split('-')
    const suffix = parts[parts.length - 1] || ''
    return `微信用户${suffix}`
  },

  /** 获取或创建用户（返回 userInfo）
   * 修复：并发调用共享同一 Promise，避免「点头像 + 改昵称」同时触发 createUser 重复创建报 DUPLICATE */
  ensureUser() {
    if (!this._ensureUserPromise) {
      this._ensureUserPromise = this._ensureUserImpl().finally(() => {
        this._ensureUserPromise = null
      })
    }
    return this._ensureUserPromise
  },

  async _ensureUserImpl() {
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

  /** 引导用户点击头像从相册/相机选图 */
  async onGetWechatInfo() {
    wx.showModal({
      title: '设置头像',
      content: '点击上方头像按钮，从相册选择或拍摄一张图片作为头像即可自动设置',
      showCancel: false
    })
  },

  /** 头像选择回调（open-type="chooseAvatar" 触发，当前未使用）
   * ⚠️ 后台隐私指引补勾「微信昵称、头像」并审核通过后，
   * 可将头像按钮恢复 open-type="chooseAvatar" 使用微信头像选择器。
   * 当前改走 onChooseFromAlbum（chooseMedia）以避开 scope 校验。 */
  async onChooseAvatar(e) {
    const avatarUrl = e.detail && e.detail.avatarUrl
    if (!avatarUrl) return
    await this._setAvatar(avatarUrl)
  },

  /**
   * 兜底：从相册/相机选图上传头像。
   * chooseAvatar 组件在部分模拟器/低版本基础库不可用（点击无响应），
   * 引导弹窗提供「从相册选择」入口，保证用户永远能设置头像。
   */
  async onChooseFromAlbum() {
    // ⭐ 隐私守卫：chooseMedia 属隐私接口，先确保用户已同意隐私指引，
    // 否则真机上直接 fail（表现：相册打不开）
    const ok = await ensurePrivacyAuthorized()
    if (!ok) {
      wx.showToast({ title: '未授权无法选择图片', icon: 'none' })
      return
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: res => {
        const file = res.tempFiles && res.tempFiles[0]
        if (file && file.tempFilePath) {
          this._setAvatar(file.tempFilePath)
        }
      },
      fail: () => {
        /* 用户取消，忽略 */
      }
    })
  },

  /** 上传头像到云存储并更新数据库（chooseAvatar / chooseMedia 共用出口） */
  async _setAvatar(avatarUrl) {
    if (!avatarUrl) return

    const user = await this.ensureUser()
    if (!user) {
      wx.showToast({ title: '登录失败，请稍后重试', icon: 'none' })
      return
    }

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

  /** 昵称输入回调（微信原生 type="nickname" 组件自动填充时触发）
   * 修复：不再依赖 blur 事件取 value（微信 nickname 组件已知问题：blur 的
   * e.detail.value 为 undefined，部分机型连 input 事件都不触发）。
   * 方案：input 触发时暂存值 + 600ms 防抖自动保存；blur/confirm 再兜底保存。 */
  onNicknameInput(e) {
    const nickName = ((e && e.detail && e.detail.value) || '').trim()
    if (!nickName) return
    this._pendingNickname = nickName
    if (this._nicknameTimer) clearTimeout(this._nicknameTimer)
    this._nicknameTimer = setTimeout(() => {
      this._pendingNickname = null
      this._saveNickname(nickName)
    }, 600)
  },

  /** 昵称输入框失焦时保存（blur 事件 value 可能为 undefined，回退 _pendingNickname） */
  onNicknameBlur(e) {
    let nickName = ((e && e.detail && e.detail.value) || '').trim()
    if (!nickName) nickName = this._pendingNickname || ''
    if (!nickName) return
    if (this._nicknameTimer) clearTimeout(this._nicknameTimer)
    this._pendingNickname = null
    this._saveNickname(nickName)
  },

  /** 键盘「完成/确认」时保存（新增兜底路径） */
  onNicknameConfirm(e) {
    let nickName = ((e && e.detail && e.detail.value) || '').trim()
    if (!nickName) nickName = this._pendingNickname || ''
    if (!nickName) return
    if (this._nicknameTimer) clearTimeout(this._nicknameTimer)
    this._pendingNickname = null
    this._saveNickname(nickName)
  },

  /** 保存昵称到数据库（统一出口，允许单字昵称） */
  async _saveNickname(nickName) {
    if (!nickName) return
    try {
      const user = await this.ensureUser()
      if (!user) return
      // 与数据库当前昵称相同则跳过
      if (user.nickName && user.nickName === nickName) return
      await api.updateUser(user._id, { nickName })
      this.saveUserInfo({ ...user, nickName })
      wx.showToast({ title: '昵称已设置', icon: 'success' })
    } catch (err) {
      wx.showToast({ title: '昵称保存失败，请重试', icon: 'none' })
    }
  },

  /* ---- 导航 ---- */
  goToMyBookings() {
    safeNavigateTo('/pages/booking/myBookings/myBookings')
  },
  goToMyEvents() {
    safeNavigateTo('/pages/event/myEvents/myEvents')
  },
  goToPoints() {
    safeNavigateTo('/pages/other/points/points')
  },
  goToAnnouncements() {
    safeNavigateTo('/pages/announcements/announcements')
  },
  goToFeedback() {
    safeNavigateTo('/pages/other/feedback/feedback')
  },
  goToAbout() {
    safeNavigateTo('/pages/other/about/about')
  },
  goToSettings() {
    safeNavigateTo('/pages/other/settings/settings')
  },
  goToAdmin() {
    safeNavigateTo('/pages/admin/admin/admin')
  },

  /* ---- 完善资料引导弹窗 ---- */

  /** 满足条件时弹一次：新建档用户，或已有账号但从未设置头像昵称 */
  _maybeShowGuide(user) {
    if (!user || this._guideShownOnce) return
    // 已有资料（有昵称或有头像）不打扰
    if (user.nickName || user.avatar) return
    try {
      if (wx.getStorageSync('profile_guide_shown')) return
    } catch (e) {
      /* ignore */
    }
    this._guideShownOnce = true
    this.setData({ _showGuide: true })
  },

  /** 跳过引导 */
  _closeGuide() {
    this.setData({ _showGuide: false })
    this._markGuideShown()
  },

  /** 完成引导：若昵称还在防抖等待中，立即保存 */
  _finishGuide() {
    if (this._pendingNickname) {
      const nick = this._pendingNickname
      this._pendingNickname = null
      if (this._nicknameTimer) clearTimeout(this._nicknameTimer)
      this._saveNickname(nick)
    }
    this._closeGuide()
  },

  /** 标记引导已提示（永久，对应 config.cache.guideShown 语义） */
  _markGuideShown() {
    try {
      wx.setStorageSync('profile_guide_shown', 1)
    } catch (e) {
      /* ignore */
    }
  },

  /** 阻止弹窗内滚动穿透 */
  noop() {},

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
      title: '梅林青年共创空间 - 快来加入我们吧！',
      path: `pages/index/index?inviter=${app.globalData.userInfo?.openid || ''}`,
      imageUrl: '/images/logo.png'
    }
  },

  /** 分享到朋友圈（仅 Android + 正式版可见；query 只支持 key=value，带邀请人） */
  onShareTimeline() {
    const app = getApp()
    const inviter = (app.globalData.userInfo && app.globalData.userInfo.openid) || ''
    const share = { title: '梅林青年共创空间 - 快来加入我们吧！' }
    if (inviter) share.query = `inviter=${inviter}`
    return share
  }
})
