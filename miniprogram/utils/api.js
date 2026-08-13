// api.js — 所有云数据库操作封装（含缓存、错误处理）
// v5.0 修复：所有数据库操作必须走云函数，消除前端直连数据库的安全风险
// 原则：
//   写操作 → 仅走云函数（安全校验、事务保护由服务端保障）
//   读操作 → 云函数优先 + 统一缓存层
//   缓存层 → 统一通过 app.getCache/app.setCache 访问，消除双缓存不一致

const { catchError } = require('./error')

/** 显示/隐藏加载中指示器 */
function showLoading(title = '加载中...') { wx.showLoading({ title, mask: true }) }
function hideLoading() { wx.hideLoading() }

/** 统一 loading 包装：自动 showLoading/hideLoading，减少重复代码 */
async function callWithLoading(fn, loadingText) {
  showLoading(loadingText)
  try {
    return await fn()
  } finally {
    hideLoading()
  }
}

// 云函数短名引用
const cloudFn = {
  user: 'userService',
  booking: 'bookingService',
  event: 'eventService',
  admin: 'adminService',
  order: 'orderService'
}

// ===== 统一缓存层（仅通过 app 全局缓存，消除双缓存不一致） =====

/** 从全局缓存读取 */
function cacheGet(key, subKey) {
  try {
    const app = getApp()
    return app.getCache(key, subKey)
  } catch { return null }
}

/** 写入全局缓存 */
function cacheSet(key, data, subKey) {
  try {
    const app = getApp()
    app.setCache(key, data, subKey)
  } catch { /* ignore */ }
}

/** 清除缓存 */
function cacheClear(key, subKey) {
  try {
    const app = getApp()
    app.clearCache(key, subKey)
  } catch { /* ignore */ }
}

/** 清除预约相关缓存（预约/取消/签到后调用） */
function clearBookingsCache() {
  try {
    const app = getApp()
    if (app.clearBookingCache) app.clearBookingCache()
  } catch { /* ignore */ }
}

// ===== 用户模块（全部走云函数） =====

const getUserByOpenid = catchError(async function (openid) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.user,
    data: { action: 'getUserByOpenid', openid }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询用户失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const createUser = catchError(async function (openid, info) {
  const app = getApp()
  const result = await wx.cloud.callFunction({
    name: cloudFn.user,
    data: { action: 'createUser', openid, ...info, inviterOpenid: app.globalData.inviterOpenid || '' }
  })
  if (!result.result.success) throw new Error(result.result.message || '创建用户失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const updateUser = catchError(async function (userId, data) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.user,
    data: { action: 'updateUser', userId, data }
  })
  if (!result.result.success) throw new Error(result.result.message || '更新用户失败')
  cacheClear('userInfo')
  return { success: true }
}, { errorType: 'database' })

// ===== 会议室模块（走云函数，修复：之前直连数据库） =====

const getRooms = catchError(async function () {
  const cached = cacheGet('rooms')
  if (cached) return { success: true, data: cached, fromCache: true }
  // 走云函数获取，消除前端直连数据库
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getRooms' }
  })
  if (!result.result.success) throw new Error(result.result.message || '获取会议室失败')
  const data = result.result.data || []
  if (data.length > 0) cacheSet('rooms', data)
  return { success: true, data }
}, { errorType: 'database' })

const getRoomById = catchError(async function (roomId) {
  const cached = cacheGet('rooms')
  if (cached && Array.isArray(cached)) {
    const found = cached.find(r => r._id === roomId)
    if (found) return { success: true, data: found }
  }
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getRoomById', roomId }
  })
  if (!result.result.success) throw new Error(result.result.message || '获取会议室失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

// ===== 预约模块（全部走云函数） =====

const getBookingsByDate = catchError(async function (date) {
  const cached = cacheGet('bookings', date)
  if (cached) return { success: true, data: cached, fromCache: true }

  const result = await wx.cloud.callFunction({
    name: cloudFn.booking,
    data: { action: 'getByDate', date }
  })
  if (result.result.success) {
    cacheSet('bookings', result.result.data, date)
    return { success: true, data: result.result.data }
  }
  throw new Error(result.result.message || '查询预约失败')
}, { errorType: 'database' })

const getMyBookings = catchError(async function (userId, page, pageSize) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.booking,
    data: { action: 'getMyBookings', userId, page, pageSize }
  })
  if (result.result.success) {
    return { success: true, data: result.result.data, total: result.result.total }
  }
  throw new Error(result.result.message || '查询我的预约失败')
}, { errorType: 'database' })

const createBooking = catchError(async function (data) {
  showLoading('提交中...')
  const app = getApp()
  const result = await wx.cloud.callFunction({
    name: cloudFn.booking,
    data: {
      action: 'create',
      ...data,
      userId: app.globalData.userInfo._id,
      userName: (app.globalData.userInfo.nickName && app.globalData.userInfo.nickName !== 'undefined'
        ? app.globalData.userInfo.nickName : '用户')
    }
  })
  hideLoading()
  if (result.result.success) {
    clearBookingsCache()
    return { success: true, data: result.result }
  }
  throw new Error(result.result.message || '预约失败')
}, { errorType: 'conflict' })

const cancelBooking = catchError(async function (bookingId) {
  const app = getApp()
  const result = await wx.cloud.callFunction({
    name: cloudFn.booking,
    data: { action: 'cancel', bookingId, userId: app.globalData.userInfo._id }
  })
  if (result.result.success) {
    clearBookingsCache()
    return { success: true }
  }
  throw new Error(result.result.message || '取消失败')
}, { errorType: 'database' })

const checkIn = catchError(async function (bookingId) {
  showLoading('签到中...')
  const app = getApp()
  const result = await wx.cloud.callFunction({
    name: cloudFn.booking,
    data: { action: 'checkIn', bookingId, userId: app.globalData.userInfo._id }
  })
  hideLoading()
  if (result.result.success) {
    clearBookingsCache()
    return { success: true }
  }
  throw new Error(result.result.message || '签到失败')
}, { errorType: 'database' })

// ===== 活动模块（全部走云函数） =====

const getEvents = catchError(async function (filter = {}, page = 1, pageSize = 20) {
  if (!filter.category && !filter.keyword && page === 1) {
    const cached = cacheGet('events')
    if (cached) return { success: true, data: cached, fromCache: true }
  }

  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'getEvents', filter, page, pageSize }
  })
  if (result.result.success) {
    const events = result.result.data || []
    if (!filter.category && !filter.keyword && page === 1) {
      cacheSet('events', events)
    }
    return { success: true, data: events }
  }
  throw new Error(result.result.message || '查询活动失败')
}, { errorType: 'database' })

const getEventById = catchError(async function (eventId) {
  // 修复：从 getEventDetail 中提取，避免前端直连数据库
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'getEventDetail', eventId }
  })
  if (!result.result.success) throw new Error(result.result.error || '查询活动失败')
  return { success: true, data: result.result.data.event }
}, { errorType: 'database' })

const getEventDetail = catchError(async function (eventId) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'getEventDetail', eventId }
  })
  if (!result.result.success) throw new Error(result.result.error || '查询活动详情失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const createEvent = catchError(async function (data) {
  showLoading('发布中...')
  const app = getApp()
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'createEvent', ...data, createBy: app.globalData.userInfo._id }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '发布活动失败')
  cacheClear('events')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const updateEvent = catchError(async function (eventId, data) {
  showLoading('更新中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'updateEvent', eventId, data }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '更新活动失败')
  cacheClear('events')
  return { success: true }
}, { errorType: 'database' })

const deleteEvent = catchError(async function (eventId) {
  showLoading('删除中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'deleteEvent', eventId }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '删除活动失败')
  cacheClear('events')
  return { success: true }
}, { errorType: 'auth' })

const registerEvent = catchError(async function (eventId, userId) {
  showLoading('报名中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'registerEvent', eventId, userId }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '报名失败')
  cacheClear('events')
  return { success: true, data: result.result }
}, { errorType: 'conflict' })

const cancelRegistration = catchError(async function (eventId, userId) {
  showLoading('取消中...')
  // 修复：走 eventService 自助取消报名（原 adminService 仅限管理员，普通用户无法取消）
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'cancelRegistration', eventId, userId }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '取消报名失败')
  cacheClear('events')
  return { success: true }
}, { errorType: 'database' })

const getRegistrations = catchError(async function (eventId) {
  // 修复：走云函数 getEventDetail 获取，避免前端直连数据库
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'getEventDetail', eventId }
  })
  if (!result.result.success) throw new Error(result.result.error || '查询报名失败')
  return { success: true, data: result.result.data.registrations || [] }
}, { errorType: 'database' })

const getMyRegistrations = catchError(async function (page = 1, pageSize = 20) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'getMyRegistrations', page, pageSize }
  })
  if (result.result.success) {
    return { success: true, data: result.result.data, total: result.result.total }
  }
  throw new Error(result.result.message || '查询报名记录失败')
}, { errorType: 'database' })

const checkInEvent = catchError(async function (eventId, userId) {
  showLoading('签到中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'checkInEvent', eventId, userId }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '签到失败')
  // 活动签到后清除 events 缓存，确保报名人数变化反映到列表
  cacheClear('events')
  return { success: true }
}, { errorType: 'database' })

// ===== 公告模块（全部走云函数，修复：之前直连数据库） =====

const getAnnouncements = catchError(async function () {
  const cached = cacheGet('announcements')
  if (cached) return { success: true, data: cached, fromCache: true }

  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getAnnouncements' }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询公告失败')
  cacheSet('announcements', result.result.data)
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const getAnnouncementById = catchError(async function (id) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getAnnouncementById', id }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询公告失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const createAnnouncement = catchError(async function (data) {
  showLoading('创建中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'createAnnouncement', data }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '创建公告失败')
  cacheClear('announcements')
  return { success: true, data: result.result.data }
}, { errorType: 'auth' })

const updateAnnouncement = catchError(async function (id, data) {
  showLoading('更新中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'updateAnnouncement', id, data }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '更新公告失败')
  cacheClear('announcements')
  return { success: true }
}, { errorType: 'auth' })

const deleteAnnouncement = catchError(async function (id) {
  showLoading('删除中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'deleteAnnouncement', id }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '删除公告失败')
  cacheClear('announcements')
  return { success: true }
}, { errorType: 'auth' })

// ===== 评论模块（全部走云函数，修复：之前直连数据库） =====

const getComments = catchError(async function (eventId) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: { action: 'getComments', eventId }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询评论失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const addComment = catchError(async function (data) {
  const app = getApp()
  showLoading('发表中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.event,
    data: {
      action: 'addComment',
      ...data,
      userId: app.globalData.userInfo?._id || '',
      nickName: app.globalData.userInfo?.nickName || '用户'
    }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '发表评论失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

// ===== 反馈模块（全部走云函数，修复：之前直连数据库） =====

const submitFeedback = catchError(async function (data) {
  showLoading('提交中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'submitFeedback', data }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '提交反馈失败')
  return { success: true, data: result.result.data }
}, { errorType: 'database' })

const getFeedbacks = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getFeedbacks' }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询反馈失败')
  return { success: true, data: result.result.data }
}, { errorType: 'auth' })

const updateFeedbackStatus = catchError(async function (feedbackId, status) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'updateFeedbackStatus', feedbackId, status }
  })
  if (!result.result.success) throw new Error(result.result.message || '更新反馈状态失败')
  return { success: true }
}, { errorType: 'auth' })

// ===== 管理模块（全部走云函数） =====
const getAllBookings = catchError(async function (filterDate, page = 1, pageSize = 100, filterStatus = '') {
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getBookings', filterDate: filterDate || '', page, pageSize, filterStatus }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询预约失败')
  return { success: true, data: result.result.data, total: result.result.total }
}, { errorType: 'auth' })

const getAllUsers = catchError(async function (keyword = '', page = 1, pageSize = 100) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'getUsers', keyword, page, pageSize }
  })
  if (!result.result.success) throw new Error(result.result.message || '查询用户失败')
  return { success: true, data: result.result.data }
}, { errorType: 'auth' })

const adjustUserPoints = catchError(async function (userId, points, reason, password) {
  showLoading('调整中...')
  const app = getApp()
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: {
      action: 'adjustPoints',
      userId, points,
      reason: reason || '管理员调整',
      password: password || '',
      operatorId: app.globalData.userInfo?._id || ''
    }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '调整积分失败')
  return { success: true }
}, { errorType: 'auth' })

const unfreezeUser = catchError(async function (userId) {
  showLoading('处理中...')
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'unfreezeUser', userId }
  })
  hideLoading()
  if (!result.result.success) throw new Error(result.result.message || '解冻用户失败')
  return { success: true }
}, { errorType: 'auth' })

// ===== 咖啡模块（全部走云函数） =====

const getCoffeeProducts = catchError(async function () {
  // 修复：统一缓存读写模式，所有调用方统一通过 api.js 走缓存
  const cached = cacheGet('coffee_products')
  if (cached) return { success: true, data: cached, fromCache: true }

  const result = await wx.cloud.callFunction({
    name: cloudFn.order,
    data: { action: 'getProducts' }
  })
  if (result.result.success) {
    const data = result.result.data || []
    if (data.length > 0) cacheSet('coffee_products', data)
    return { success: true, data }
  }
  throw new Error(result.result.message || '获取菜单失败')
}, { errorType: 'database' })

const createCoffeeOrder = catchError(async function (data) {
  return await callWithLoading(async () => {
    const app = getApp()
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: {
        action: 'create',
        userId: app.globalData.userInfo._id,
        userName: app.globalData.userInfo.nickName || '用户',
        ...data
      }
    })
    if (result.result.success) {
      return { success: true, pickupCode: result.result.pickupCode }
    }
    throw new Error(result.result.message || '下单失败')
  }, '下单中...')
}, { errorType: 'conflict' })

const getMyCoffeeOrders = catchError(async function (userId, page = 1, pageSize = 20) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.order,
    data: { action: 'getMyOrders', userId, page, pageSize }
  })
  if (result.result.success) {
    return { success: true, data: result.result.data, total: result.result.total }
  }
  throw new Error(result.result.message || '查询订单失败')
}, { errorType: 'database' })

const cancelCoffeeOrder = catchError(async function (orderId) {
  return await callWithLoading(async () => {
    const app = getApp()
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'cancel', orderId, userId: app.globalData.userInfo._id }
    })
    if (result.result.success) return { success: true }
    throw new Error(result.result.message || '取消失败')
  }, '取消中...')
}, { errorType: 'conflict' })

const getAllCoffeeOrders = catchError(async function (status = '', page = 1, pageSize = 50) {
  const result = await wx.cloud.callFunction({
    name: cloudFn.order,
    data: { action: 'getAllOrders', status, page, pageSize }
  })
  if (result.result.success) {
    return { success: true, data: result.result.data, total: result.result.total }
  }
  throw new Error(result.result.message || '查询订单失败')
}, { errorType: 'auth' })

const adminCancelCoffeeOrder = catchError(async function (orderId, reason) {
  return await callWithLoading(async () => {
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'adminCancel', orderId, reason: reason || '管理员取消' }
    })
    if (result.result.success) return { success: true }
    throw new Error(result.result.message || '取消失败')
  }, '取消中...')
}, { errorType: 'auth' })

const pickupCoffeeOrder = catchError(async function (orderId) {
  return await callWithLoading(async () => {
    const app = getApp()
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: {
        action: 'pickup',
        orderId,
        operatorId: app.globalData.userInfo._id,
        operatorName: app.globalData.userInfo.nickName || '店员'
      }
    })
    if (result.result.success) return { success: true }
    throw new Error(result.result.message || '核销失败')
  }, '核销中...')
}, { errorType: 'auth' })

const getCoffeeStats = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.order,
    data: { action: 'stats' }
  })
  if (result.result.success) return { success: true, data: result.result.data }
  throw new Error(result.result.message || '查询统计失败')
}, { errorType: 'auth' })

const toggleProductStatus = catchError(async function (productId, status) {
  return await callWithLoading(async () => {
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'toggleProductStatus', productId, status }
    })
    if (result.result.success) {
      // 修复：上下架后清除咖啡菜单缓存，避免用户端看到旧状态
      cacheClear('coffee_products')
      return { success: true }
    }
    throw new Error(result.result.message || '操作失败')
  }, '更新中...')
}, { errorType: 'auth' })

const bindPhone = catchError(async function (userId, phone) {
  // 服务端已强制使用当前登录用户，userId 仅保留用于兼容旧调用
  return await callWithLoading(async () => {
    const result = await wx.cloud.callFunction({
      name: cloudFn.user,
      data: { action: 'bindPhone', userId, phone }
    })
    if (result.result.success) return { success: true }
    throw new Error(result.result.message || '绑定失败')
  }, '绑定中...')
}, { errorType: 'auth' })

// ===== 统计模块 =====
const getStatistics = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.admin,
    data: { action: 'statistics' }
  })
  if (!result.result.success) throw new Error(result.result.message || '统计查询失败')
  return { success: true, data: result.result.data }
}, { errorType: 'auth' })

// ===== 商品管理模块 =====
const getAllProducts = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.order,
    data: { action: 'getAllProducts' }
  })
  if (result.result.success) {
    return { success: true, data: result.result.data }
  }
  throw new Error(result.result.message || '获取商品列表失败')
}, { errorType: 'auth' })

// ===== 手机号解密（优先 code 方案，兼容 encryptedData/iv） =====
const decryptPhone = catchError(async function (params) {
  const data = typeof params === 'string' ? { code: params } : (params || {})
  const result = await wx.cloud.callFunction({
    name: 'userService',
    data: { action: 'decryptPhone', ...data }
  })
  if (result.result && result.result.success && result.result.phone) {
    return { success: true, phone: result.result.phone }
  }
  throw new Error(result.result?.message || '解密失败')
}, { errorType: 'auth' })

// ===== 积分记录 =====
const getPointsLog = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.user,
    data: { action: 'getPointsLog' }
  })
  if (result.result.success) {
    return { success: true, data: result.result.data }
  }
  throw new Error(result.result.message || '查询积分记录失败')
}, { errorType: 'database' })

// ===== 数据导出/账户注销 =====
const exportMyData = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.user,
    data: { action: 'exportMyData' }
  })
  if (result.result.success) return { success: true, data: result.result.data }
  throw new Error(result.result.message || '导出失败')
}, { errorType: 'database' })

const deleteMyAccount = catchError(async function () {
  const result = await wx.cloud.callFunction({
    name: cloudFn.user,
    data: { action: 'deleteMyAccount' }
  })
  if (result.result.success) return { success: true }
  throw new Error(result.result.message || '注销失败')
}, { errorType: 'auth' })

module.exports = {
  getUserByOpenid, createUser, updateUser, clearBookingsCache, getPointsLog,
  getRooms, getRoomById,
  getBookingsByDate, getMyBookings, createBooking, cancelBooking, checkIn,
  getEvents, getEventById, getEventDetail, createEvent, updateEvent, deleteEvent,
  registerEvent, cancelRegistration, getRegistrations, getMyRegistrations, checkInEvent,
  getAnnouncements, getAnnouncementById, createAnnouncement, updateAnnouncement, deleteAnnouncement,
  getComments, addComment,
  submitFeedback, getFeedbacks, updateFeedbackStatus,
  getAllBookings, getAllUsers, adjustUserPoints, unfreezeUser,
  getCoffeeProducts, createCoffeeOrder, getMyCoffeeOrders, cancelCoffeeOrder,
  getAllCoffeeOrders, pickupCoffeeOrder, adminCancelCoffeeOrder, getCoffeeStats, toggleProductStatus,
  bindPhone, getStatistics, getAllProducts, decryptPhone,
  exportMyData, deleteMyAccount
}