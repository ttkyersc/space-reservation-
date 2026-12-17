// api/user.js — 用户域 API（全部走云函数）
const { catchError, callWithLoading, cloudFn, registerUserApi } = require('./shared')

const getUserByOpenid = catchError(
  async function (openid) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.user,
      data: { action: 'getUserByOpenid', openid }
    })
    if (!result.result.success) throw new Error(result.result.message || '查询用户失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'database' }
)

const createUser = catchError(
  async function (openid, info) {
    const app = getApp()
    const result = await wx.cloud.callFunction({
      name: cloudFn.user,
      data: {
        action: 'createUser',
        openid,
        ...info,
        inviterOpenid: app.globalData.inviterOpenid || ''
      }
    })
    if (!result.result.success) throw new Error(result.result.message || '创建用户失败')
    return { success: true, data: result.result.data }
  },
  { errorType: 'database' }
)

const updateUser = catchError(
  async function (userId, data) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.user,
      data: { action: 'updateUser', userId, data }
    })
    if (!result.result.success) throw new Error(result.result.message || '更新用户失败')
    return { success: true }
  },
  { errorType: 'database' }
)

const bindPhone = catchError(
  async function (userId, phone) {
    // 服务端已强制使用当前登录用户，userId 仅保留用于兼容旧调用
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.user,
        data: { action: 'bindPhone', userId, phone }
      })
      if (result.result.success) return { success: true }
      throw new Error(result.result.message || '绑定失败')
    }, '绑定中...')
  },
  { errorType: 'auth' }
)

// ===== 手机号解密（优先 code 方案，兼容 encryptedData/iv） =====
const decryptPhone = catchError(
  async function (params) {
    const data = typeof params === 'string' ? { code: params } : params || {}
    const result = await wx.cloud.callFunction({
      name: 'userService',
      data: { action: 'decryptPhone', ...data }
    })
    if (result.result && result.result.success && result.result.phone) {
      return { success: true, phone: result.result.phone }
    }
    throw new Error(result.result?.message || '解密失败')
  },
  { errorType: 'auth' }
)

// ===== 积分记录 =====
const getPointsLog = catchError(
  async function () {
    const result = await wx.cloud.callFunction({
      name: cloudFn.user,
      data: { action: 'getPointsLog' }
    })
    if (result.result.success) {
      return { success: true, data: result.result.data }
    }
    throw new Error(result.result.message || '查询积分记录失败')
  },
  { errorType: 'database' }
)

// ===== 账户注销（设置页入口） =====
const deleteMyAccount = catchError(
  async function () {
    const result = await wx.cloud.callFunction({
      name: cloudFn.user,
      data: { action: 'deleteMyAccount' }
    })
    if (result.result.success) return { success: true }
    throw new Error(result.result.message || '注销失败')
  },
  { errorType: 'auth' }
)

// 注册给 shared.refreshUserInfo 使用（延迟注入，避免循环依赖）
registerUserApi({ getUserByOpenid })

module.exports = {
  getUserByOpenid,
  createUser,
  updateUser,
  bindPhone,
  decryptPhone,
  getPointsLog,
  deleteMyAccount
}
