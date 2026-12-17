// api/booking.js — 会议室预约域 API（全部走云函数）
const {
  catchError,
  callWithLoading,
  cloudFn,
  cacheGet,
  cacheSet,
  clearBookingsCache,
  refreshUserInfo
} = require('./shared')

const getRooms = catchError(
  async function () {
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
  },
  { errorType: 'database' }
)

const getRoomById = catchError(
  async function (roomId) {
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
  },
  { errorType: 'database' }
)

const getBookingsByDate = catchError(
  async function (date, page = 1, pageSize = 100) {
    // 隐私修复：缓存键按角色区分
    // 管理员看到的是未脱敏数据，若与普通用户共用缓存键，普通用户会读到管理员缓存 → 隐私泄露
    let callerRole = ''
    try {
      const app = getApp()
      if (app.globalData && app.globalData.userInfo) {
        callerRole = app.globalData.userInfo.role || ''
      }
    } catch (e) {
      /* ignore */
    }
    const isAdmin = callerRole === 'admin'
    const cacheKey = isAdmin ? `${date}_admin` : date

    const cached = cacheGet('bookings', cacheKey)
    if (cached) return { success: true, data: cached, fromCache: true }

    const result = await wx.cloud.callFunction({
      name: cloudFn.booking,
      data: { action: 'getByDate', date, page, pageSize, callerRole }
    })
    if (result.result.success) {
      cacheSet('bookings', result.result.data, cacheKey)
      return { success: true, data: result.result.data, total: result.result.total }
    }
    throw new Error(result.result.message || '查询预约失败')
  },
  { errorType: 'database' }
)

const getMyBookings = catchError(
  async function (userId, page, pageSize) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.booking,
      data: { action: 'getMyBookings', userId, page, pageSize }
    })
    if (result.result.success) {
      return { success: true, data: result.result.data, total: result.result.total }
    }
    throw new Error(result.result.message || '查询我的预约失败')
  },
  { errorType: 'database' }
)

const createBooking = catchError(
  async function (data) {
    // callWithLoading 内 try/finally 保证异常时也隐藏 loading
    return callWithLoading(async () => {
      const app = getApp()
      const result = await wx.cloud.callFunction({
        name: cloudFn.booking,
        data: {
          action: 'create',
          ...data,
          userId: app.globalData.userInfo._id,
          userName:
            app.globalData.userInfo.nickName && app.globalData.userInfo.nickName !== 'undefined'
              ? app.globalData.userInfo.nickName
              : '用户'
        }
      })
      if (result.result.success) {
        clearBookingsCache()
        refreshUserInfo() // 预约成功不影响积分，但保持用户信息新鲜
        return { success: true, data: result.result }
      }
      throw new Error(result.result.message || '预约失败')
    }, '提交中...')
  },
  { errorType: 'conflict' }
)

const cancelBooking = catchError(
  async function (bookingId) {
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
  },
  { errorType: 'database' }
)

const checkIn = catchError(
  async function (bookingId) {
    return callWithLoading(async () => {
      const app = getApp()
      const result = await wx.cloud.callFunction({
        name: cloudFn.booking,
        data: { action: 'checkIn', bookingId, userId: app.globalData.userInfo._id }
      })
      if (result.result.success) {
        clearBookingsCache()
        refreshUserInfo() // 签到加积分后刷新全局用户信息
        return { success: true }
      }
      throw new Error(result.result.message || '签到失败')
    }, '签到中...')
  },
  { errorType: 'database' }
)

module.exports = {
  getRooms,
  getRoomById,
  getBookingsByDate,
  getMyBookings,
  createBooking,
  cancelBooking,
  checkIn
}
