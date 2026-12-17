// api/event.js — 活动域 API（全部走云函数）
const {
  catchError,
  callWithLoading,
  cloudFn,
  cacheGet,
  cacheSet,
  cacheClear,
  refreshUserInfo
} = require('./shared')

const getEvents = catchError(
  async function (filter = {}, page = 1, pageSize = 20, callerRole = '') {
    if (!filter.category && !filter.keyword && !filter.timeStatus && page === 1 && !callerRole) {
      const cached = cacheGet('events')
      if (cached) return { success: true, data: cached, fromCache: true }
    }

    const result = await wx.cloud.callFunction({
      name: cloudFn.event,
      data: { action: 'getEvents', filter, page, pageSize, callerRole }
    })
    if (result.result.success) {
      const events = result.result.data || []
      if (!filter.category && !filter.keyword && !filter.timeStatus && page === 1 && !callerRole) {
        cacheSet('events', events)
      }
      return { success: true, data: events }
    }
    throw new Error(result.result.message || '查询活动失败')
  },
  { errorType: 'database' }
)

const getEventDetail = catchError(
  async function (eventId) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.event,
      data: { action: 'getEventDetail', eventId }
    })
    if (!result.result.success) throw new Error(result.result.error || '查询活动详情失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'database' }
)

const createEvent = catchError(
  async function (data) {
    return callWithLoading(async () => {
      const app = getApp()
      const result = await wx.cloud.callFunction({
        name: cloudFn.event,
        data: { action: 'createEvent', ...data, createBy: app.globalData.userInfo._id }
      })
      if (!result.result.success) throw new Error(result.result.message || '发布活动失败')
      cacheClear('events')
      return { success: true, data: result.result.data }
    }, '发布中...')
  },
  { errorType: 'database' }
)

const deleteEvent = catchError(
  async function (eventId) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.admin,
        data: { action: 'deleteEvent', eventId }
      })
      if (!result.result.success) throw new Error(result.result.message || '删除活动失败')
      cacheClear('events')
      return { success: true }
    }, '删除中...')
  },
  { errorType: 'auth' }
)

// ===== 活动发布审核（管理员） =====
const reviewEvent = catchError(
  async function (eventId, reviewAction) {
    return callWithLoading(
      async () => {
        const result = await wx.cloud.callFunction({
          name: cloudFn.admin,
          data: { action: 'reviewEvent', eventId, reviewAction }
        })
        if (!result.result.success) throw new Error(result.result.message || '审核失败')
        cacheClear('events')
        return { success: true, message: result.result.message }
      },
      reviewAction === 'approve' ? '通过中...' : '拒绝中...'
    )
  },
  { errorType: 'auth' }
)

const registerEvent = catchError(
  async function (eventId, userId) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.event,
        data: { action: 'registerEvent', eventId, userId }
      })
      if (!result.result.success) throw new Error(result.result.message || '报名失败')
      cacheClear('events')
      refreshUserInfo() // 管理员发布的活动报名后可能加分，统一刷新
      return { success: true, data: result.result }
    }, '报名中...')
  },
  { errorType: 'conflict' }
)

const cancelRegistration = catchError(
  async function (eventId, userId) {
    return callWithLoading(async () => {
      // 修复：走 eventService 自助取消报名（原 adminService 仅限管理员，普通用户无法取消）
      const result = await wx.cloud.callFunction({
        name: cloudFn.event,
        data: { action: 'cancelRegistration', eventId, userId }
      })
      if (!result.result.success) throw new Error(result.result.message || '取消报名失败')
      cacheClear('events')
      return { success: true }
    }, '取消中...')
  },
  { errorType: 'database' }
)

const getMyEvents = catchError(
  async function (page = 1, pageSize = 20) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.event,
      data: { action: 'getMyEvents', page, pageSize }
    })
    if (result.result.success) {
      return { success: true, data: result.result.data, total: result.result.total }
    }
    throw new Error(result.result.message || '查询我的发布失败')
  },
  { errorType: 'database' }
)

// ===== 评论模块（全部走云函数，修复：之前直连数据库） =====

const addComment = catchError(
  async function (data) {
    return callWithLoading(async () => {
      const app = getApp()
      const result = await wx.cloud.callFunction({
        name: cloudFn.event,
        data: {
          action: 'addComment',
          ...data,
          userId: app.globalData.userInfo?._id || '',
          nickName: app.globalData.userInfo?.nickName || '用户'
        }
      })
      if (!result.result.success) throw new Error(result.result.message || '发表评论失败')
      return { success: true, data: result.result.data }
    }, '发表中...')
  },
  { errorType: 'database' }
)

module.exports = {
  getEvents,
  getEventDetail,
  createEvent,
  deleteEvent,
  reviewEvent,
  registerEvent,
  cancelRegistration,
  getMyEvents,
  addComment
}
