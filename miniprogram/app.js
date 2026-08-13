// app.js — 青年社区小程序入口
// v2.2 最优解：云函数预热、onShow 策略、直接 DB + 必要云函数混合架构
const { initTheme } = require('./utils/theme')
const { CONFIG, getEnvId } = require('./utils/config')

// 启动性能监控（开发环境默认启用）
if (CONFIG.env.current === 'development') {
  const { enable } = require('./utils/performance')
  enable({ logToConsole: true })
}

// 环境配置已迁移到 utils/config.js

App({
  onLaunch() {
    const env = getEnvId()
    wx.cloud.init({ env })

    this.checkUpdate()
    this.handleLogin()
    this.globalData.theme = initTheme()

    // 启动网络状态监听
    this.monitorNetwork()

    // 获取启动参数（处理邀请链接等）
    const launchOptions = wx.getLaunchOptionsSync()
    this.handleLaunchOptions(launchOptions.query)

    // 云函数预热：静默调用关键云函数，避免用户首次操作时冷启动
    this.prewarmCloudFunctions()
    // 初始化全局缓存层
    this.initCache()
  },

  onShow() {
    // 只在特定间隔检查 session，避免每次切换 Tab 都调用
    if (!this._lastSessionCheck || Date.now() - this._lastSessionCheck > 300000) {
      this._lastSessionCheck = Date.now()
      this.checkSession()
    }
    if (this.globalData.userInfo) {
      this.throttledCheckNoShow()
    }
  },

  // 修复：防抖，避免频繁切换 Tab 时重复触发
  throttledCheckNoShow: (function() {
    let lastCall = 0
    return function() {
      const now = Date.now()
      if (now - lastCall > 10000) {
        lastCall = now
        // 不 await，后台异步执行，不阻塞 UI
        this.checkAndMarkNoShow()
      }
    }
  })(),

  // 预热云函数：静默调用，消除冷启动延迟
  prewarmCloudFunctions() {
    // 从 CONFIG 读取预热列表，可配置化
    const warmFns = (CONFIG.prewarm && CONFIG.prewarm.cloudFunctions) 
      || ['bookingService', 'userService', 'orderService']
    warmFns.forEach(name => {
      wx.cloud.callFunction({
        name,
        data: { _warmup: true }  // 无操作标记，云函数内忽略
      }).catch(() => {})  // 静默失败，不影响启动
    })
  },

  // ===== 全局缓存层（TTL 从 config.js 的 memoryCache 读取，统一数据源） =====
  initCache() {
    const mc = CONFIG.memoryCache || {}
    this.globalData.cache = {
      rooms: { data: null, time: 0, ttl: mc.rooms || 24 * 60 * 60 * 1000 },
      bookings: { data: {}, time: {}, ttl: mc.bookings || 30000 },
      events: { data: null, time: 0, ttl: mc.events || 10 * 60 * 1000 },
      announcements: { data: null, time: 0, ttl: mc.announcements || 30 * 60 * 1000 },
      coffee_products: { data: null, time: 0, ttl: mc.coffee_products || 10 * 60 * 1000 }
    }
  },

  /** 获取缓存数据，过期返回 null */
  getCache(key, subKey) {
    const c = this.globalData.cache[key]
    if (!c) return null
    if (subKey) {
      // 按子键索引（如 bookings['2026-08-10']），需确保 c.data/c.time 为对象
      if (!c.data || typeof c.data !== 'object') return null
      if (!c.time || typeof c.time !== 'object') return null
      const entry = c.data[subKey]
      if (!entry || Date.now() - c.time[subKey] > c.ttl) return null
      return entry
    }
    // 单值缓存（如 rooms, events）
    if (!c.data || Date.now() - c.time > c.ttl) return null
    return c.data
  },

  /** 设置缓存 */
  setCache(key, data, subKey) {
    const c = this.globalData.cache[key]
    if (!c) return
    if (subKey) {
      // 修复：确保 c.data/c.time 为对象，避免历史错误状态（如被清成数字 0）导致崩溃
      if (!c.data || typeof c.data !== 'object') c.data = {}
      if (!c.time || typeof c.time !== 'object') c.time = {}
      c.data[subKey] = data
      c.time[subKey] = Date.now()
      // ⭐ 淘汰：子键缓存数量超过 50 时清理最旧的一半，防止无限增长
      const keys = Object.keys(c.data)
      if (keys.length > 50) {
        const oldest = keys.slice().sort((a, b) => (c.time[a] || 0) - (c.time[b] || 0))
        const toRemove = oldest.slice(0, Math.floor(keys.length / 2))
        toRemove.forEach(k => { delete c.data[k]; delete c.time[k] })
      }
    } else {
      c.data = data
      c.time = Date.now()
    }
  },

  /** 清除指定缓存 */
  clearCache(key, subKey) {
    const c = this.globalData.cache[key]
    if (!c) return
    if (subKey) {
      // 仅删除指定子键
      if (c.data && typeof c.data === 'object') delete c.data[subKey]
      if (c.time && typeof c.time === 'object') delete c.time[subKey]
    } else {
      // 子键缓存（bookings/eventDetail 等 data/time 为对象的）清空时保留对象结构
      const isSubkeyCache = c.data && typeof c.data === 'object' && !Array.isArray(c.data)
      if (isSubkeyCache) {
        c.data = {}
        c.time = {}
      } else {
        c.data = null
        c.time = 0
      }
    }
  },

  /** 清除所有预约相关缓存（预约/取消/签到后调用） */
  clearBookingCache() {
    this.clearCache('bookings')
    this.globalData._bookingUpdated = true
  },

  // 处理启动参数（如邀请链接中的 inviter）
  handleLaunchOptions(query) {
    if (query && query.inviter) {
      this.globalData.inviterOpenid = query.inviter
    }
  },

  // 网络状态监听
  monitorNetwork() {
    wx.getNetworkType({
      success: res => {
        this.globalData.networkType = res.networkType
        if (res.networkType === 'none') {
          wx.showToast({ title: '网络已断开', icon: 'none', duration: 3000 })
        }
      }
    })
    wx.onNetworkStatusChange(res => {
      this.globalData.networkType = res.networkType
      if (!res.isConnected) {
        wx.showToast({ title: '网络已断开', icon: 'none', duration: 3000 })
      }
    })
  },

  // ⭐ 防并发登录锁 + 可等待 Promise
  _isLoggingIn: false,
  _loginPromise: null,
  _resolveLogin: null,

  async handleLogin() {
    if (this._isLoggingIn) {
      // 如果已有登录在进行中，返回已有的 Promise 供外部 await
      return this._loginPromise
    }
    this._isLoggingIn = true
    // 创建一个可外部 await 的 Promise
    this._loginPromise = new Promise((resolve) => {
      this._resolveLogin = resolve
    })
    try {
      await wx.login()  // 刷新 session
      // 调用 userService 获取 openid
      const openidRes = await wx.cloud.callFunction({
        name: 'userService',
        data: { action: 'getOpenid' }
      })
      // 修复：result 可能为 undefined，防止访问 result.openid 抛异常
      const openid = openidRes?.result?.openid
      if (!openid) {
        console.error('[Login] 获取 openid 失败')
        return
      }
      this.globalData.openid = openid

      // ⭐ 先从缓存读取用户信息（快速启动）
      const cachedUser = this.getCachedUserInfo(openid)

      // 走云函数查询用户（消除前端直连数据库）
      const userRes = await wx.cloud.callFunction({
        name: 'userService',
        data: { action: 'getUserByOpenid', openid }
      })
      const userData = userRes.result && userRes.result.success ? userRes.result.data : null

      if (userData) {
        this.globalData.userInfo = userData
        // ⭐ 缓存到 Storage
        this.saveUserInfoToCache(userData)
        // 处理邀请奖励
        this.handleInviteReward(userData)
      } else {
        // 数据库无记录但缓存有 → 说明缓存过期，清除
        if (cachedUser) this.clearUserInfoCache()
        this.globalData.pendingOpenid = openid
      }
    } catch (err) {
      console.error('Login failed:', err)
      // ⭐ 网络失败时，用缓存数据兜底
      const cachedUser = this.getCachedUserInfo(this.globalData.openid)
      if (cachedUser && !this.globalData.userInfo) {
        this.globalData.userInfo = cachedUser
        // 网络不可用，使用缓存用户信息
      }
    } finally {
      this._isLoggingIn = false
      if (this._resolveLogin) {
        this._resolveLogin()
        this._resolveLogin = null
      }
    }
  },

  // ⭐ 缓存用户信息到 Storage
  saveUserInfoToCache(user) {
    try {
      wx.setStorageSync('cached_user', {
        data: user,
        time: Date.now()
      })
    } catch (e) { /* 忽略 */ }
  },

  // ⭐ 从 Storage 读取缓存用户
  getCachedUserInfo(openid) {
    try {
      const entry = wx.getStorageSync('cached_user')
      if (!entry || !entry.data) return null
      // 缓存不超过 24 小时
      if (Date.now() - entry.time > 24 * 60 * 60 * 1000) {
        wx.removeStorageSync('cached_user')
        return null
      }
      // 确保 openid 匹配
      if (entry.data.openid === openid) return entry.data
      return null
    } catch { return null }
  },

  // ⭐ 清除缓存
  clearUserInfoCache() {
    try { wx.removeStorageSync('cached_user') } catch (e) {}
  },

  // ⭐ 修复：走云函数处理邀请奖励（绕过安全规则限制）
  async handleInviteReward(user) {
    const inviterOpenid = this.globalData.inviterOpenid
    // 修复：使用 inviteRewarded 字段而非 points > 0 判断是否已发放奖励
    // 用户可能通过其他途径获得积分，points > 0 不能作为判断依据
    if (!inviterOpenid || !user || user.inviteRewarded) return
    try {
      await wx.cloud.callFunction({
        name: 'userService',
        data: {
          action: 'handleInviteReward',
          userId: user._id,
          inviterOpenid
        }
      })
      this.globalData.inviterOpenid = null
    } catch (e) {
      console.error('Invite reward failed:', e)
    }
  },

  async checkSession() {
    try {
      await wx.checkSession()
    } catch {
      // Session 过期，静默重新登录
      this.globalData.userInfo = null
      this.handleLogin()
    }
  },

  checkUpdate() {
    try {
      const um = wx.getUpdateManager()
      um.onCheckForUpdate(res => {
        if (res.hasUpdate) {
          um.onUpdateReady(() => {
            wx.showModal({
              title: '更新提示',
              content: '发现新版本，是否立即更新？',
              success: r => { if (r.confirm) um.applyUpdate() }
            })
          })
        }
      })
    } catch (e) {
      console.warn('UpdateManager not supported in this base library version')
    }
  },

  // ⭐ 修复：走云函数标记爽约（绕过安全规则限制）
  async checkAndMarkNoShow() {
    try {
      const user = this.globalData.userInfo
      if (!user) return
      await wx.cloud.callFunction({
        name: 'userService',
        data: {
          action: 'checkAndMarkNoShow',
          userId: user._id
        }
      })
    } catch (err) {
      console.error('checkAndMarkNoShow error:', err)
    }
  },

  // 页面未找到处理
  onPageNotFound(res) {
    wx.switchTab({
      url: 'pages/index/index',
      fail: () => wx.reLaunch({ url: 'pages/index/index' })
    })
  },

  // 全局错误监听（上报到 errorService 云函数，生产环境可追踪问题）
  // ⭐ 节流：同一秒内最多上报 1 次，避免异常循环刷爆 error_logs
  onError(err) {
    console.error('[App Error]', err.message || err)
    const now = Date.now()
    if (this._lastErrorReport && now - this._lastErrorReport < 1000) return
    this._lastErrorReport = now
    // 上报到 errorService（异步，不影响主流程，静默失败）
    try {
      const pages = getCurrentPages()
      const currentPage = pages.length > 0 ? pages[pages.length - 1] : null
      wx.cloud.callFunction({
        name: 'errorService',
        data: {
          error: String((err && err.message) || err || '').substring(0, 500),
          stack: String((err && err.stack) || '').substring(0, 2000),
          page: currentPage ? currentPage.route || '' : '',
          sdkVersion: wx.getAppBaseInfo ? wx.getAppBaseInfo().SDKVersion || '' : ''
        }
      }).catch(() => {})
    } catch (e) { /* 静默 */ }
  },

  globalData: {
    userInfo: null,
    openid: null,
    pendingOpenid: null,
    theme: 'light',
    networkType: 'unknown',
    inviterOpenid: null,
    cache: null  // 在 initCache() 中初始化
  }
})