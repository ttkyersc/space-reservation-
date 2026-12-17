// api/admin.js — 公告 / 反馈 / 管理域 API（全部走云函数）
const { catchError, callWithLoading, cloudFn, cacheGet, cacheSet, cacheClear } = require('./shared')

// ===== 公告模块（全部走云函数，修复：之前直连数据库） =====

const getAnnouncements = catchError(
  async function () {
    const cached = cacheGet('announcements')
    if (cached) return { success: true, data: cached, fromCache: true }

    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'getAnnouncements' }
    })
    if (!result.result.success) throw new Error(result.result.message || '查询公告失败')
    cacheSet('announcements', result.result.data)
    return { success: true, data: result.result.data }
  },
  { errorType: 'database' }
)

const getAnnouncementById = catchError(
  async function (id) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'getAnnouncementById', id }
    })
    if (!result.result.success) throw new Error(result.result.message || '查询公告失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'database' }
)

const createAnnouncement = catchError(
  async function (data) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: { action: 'createAnnouncement', data }
      })
      if (!result.result.success) throw new Error(result.result.message || '创建公告失败')
      cacheClear('announcements')
      return { success: true, data: result.result.data }
    }, '创建中...')
  },
  { errorType: 'auth' }
)

const updateAnnouncement = catchError(
  async function (id, data) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: { action: 'updateAnnouncement', id, data }
      })
      if (!result.result.success) throw new Error(result.result.message || '更新公告失败')
      cacheClear('announcements')
      return { success: true }
    }, '更新中...')
  },
  { errorType: 'auth' }
)

const deleteAnnouncement = catchError(
  async function (id) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: { action: 'deleteAnnouncement', id }
      })
      if (!result.result.success) throw new Error(result.result.message || '删除公告失败')
      cacheClear('announcements')
      return { success: true }
    }, '删除中...')
  },
  { errorType: 'auth' }
)

// ===== 反馈模块（全部走云函数，修复：之前直连数据库） =====

const submitFeedback = catchError(
  async function (data) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: { action: 'submitFeedback', data }
      })
      if (!result.result.success) throw new Error(result.result.message || '提交反馈失败')
      return { success: true, data: result.result.data }
    }, '提交中...')
  },
  { errorType: 'database' }
)

const getFeedbacks = catchError(
  async function () {
    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'getFeedbacks' }
    })
    if (!result.result.success) throw new Error(result.result.message || '查询反馈失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'auth' }
)

const updateFeedbackStatus = catchError(
  async function (feedbackId, status) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'updateFeedbackStatus', feedbackId, status }
    })
    if (!result.result.success) throw new Error(result.result.message || '更新反馈状态失败')
    return { success: true }
  },
  { errorType: 'auth' }
)

// ===== 管理模块（全部走云函数） =====
const getAllBookings = catchError(
  async function (filterDate, page = 1, pageSize = 100, filterStatus = '') {
    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'getBookings', filterDate: filterDate || '', page, pageSize, filterStatus }
    })
    if (!result.result.success) throw new Error(result.result.message || '查询预约失败')
    return { success: true, data: result.result.data, total: result.result.total }
  },
  { errorType: 'auth' }
)

const getAllUsers = catchError(
  async function (keyword = '', page = 1, pageSize = 100) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'getUsers', keyword, page, pageSize }
    })
    if (!result.result.success) throw new Error(result.result.message || '查询用户失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'auth' }
)

const adjustUserPoints = catchError(
  async function (userId, points, reason, password) {
    return callWithLoading(async () => {
      const app = getApp()
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: {
          action: 'adjustPoints',
          userId,
          points,
          reason: reason || '管理员调整',
          password: password || '',
          operatorId: app.globalData.userInfo?._id || ''
        }
      })
      if (!result.result.success) throw new Error(result.result.message || '调整积分失败')
      return { success: true }
    }, '调整中...')
  },
  { errorType: 'auth' }
)

const unfreezeUser = catchError(
  async function (userId) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: { action: 'unfreezeUser', userId }
      })
      if (!result.result.success) throw new Error(result.result.message || '解冻用户失败')
      return { success: true }
    }, '处理中...')
  },
  { errorType: 'auth' }
)

// ===== 统计模块 =====
const getStatistics = catchError(
  async function () {
    const result = await wx.cloud.callFunction({
      name: cloudFn.admin,
      data: { action: 'statistics' }
    })
    if (!result.result.success) throw new Error(result.result.message || '统计查询失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'auth' }
)

module.exports = {
  getAnnouncements,
  getAnnouncementById,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  submitFeedback,
  getFeedbacks,
  updateFeedbackStatus,
  getAllBookings,
  getAllUsers,
  adjustUserPoints,
  unfreezeUser,
  getStatistics
}
