// api/shared.js — 各域 API 模块的共享基础设施
// 职责：loading 封装、全局缓存访问、云函数短名、用户信息同步（避免循环依赖）
const { catchError } = require('../error')

/** 显示/隐藏加载中指示器 */
function showLoading(title = '加载中...') {
  wx.showLoading({ title, mask: true })
}
function hideLoading() {
  wx.hideLoading()
}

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
  admin: 'adminService'
}

// ===== 统一缓存层（仅通过 app 全局缓存，消除双缓存不一致） =====

/** 从全局缓存读取 */
function cacheGet(key, subKey) {
  try {
    const app = getApp()
    return app.getCache(key, subKey)
  } catch {
    return null
  }
}

/** 写入全局缓存 */
function cacheSet(key, data, subKey) {
  try {
    const app = getApp()
    app.setCache(key, data, subKey)
  } catch {
    /* ignore */
  }
}

/** 清除缓存 */
function cacheClear(key, subKey) {
  try {
    const app = getApp()
    app.clearCache(key, subKey)
  } catch {
    /* ignore */
  }
}

/** 清除预约相关缓存（预约/取消/签到后调用） */
function clearBookingsCache() {
  try {
    const app = getApp()
    if (app.clearBookingCache) app.clearBookingCache()
  } catch {
    /* ignore */
  }
}

/**
 * 将字段合并到全局用户信息并同步 Storage 缓存
 * 供 updateUser/bindPhone 等更新后调用，保证全局与缓存一致
 */
function syncGlobalUserInfo(patch) {
  try {
    const app = getApp()
    if (!app || !app.globalData) return
    const user = app.globalData.userInfo
    if (user && patch && typeof patch === 'object') {
      Object.assign(user, patch)
      if (app.saveUserInfoToCache) app.saveUserInfoToCache(user)
    }
  } catch {
    /* ignore */
  }
}

// refreshUserInfo 需要调用 user 域模块的 getUserByOpenid，
// 而 user 模块又引用本文件（循环依赖），因此用延迟注册方式解耦：
// user.js 加载完成后调用 registerUserApi({ getUserByOpenid }) 注入实现。
let _userApi = null
function registerUserApi(api) {
  _userApi = api
}

/**
 * 重新拉取当前登录用户的最新信息（积分变动后调用，静默失败不影响主流程）
 * 修复：签到/下单/退款等操作后 globalData.userInfo.points 会过期，这里统一刷新
 */
const refreshUserInfo = catchError(
  async function () {
    const app = getApp()
    const openid = app.globalData.openid || app.globalData.pendingOpenid
    if (!openid || !_userApi || !_userApi.getUserByOpenid) return { success: false }
    const result = await _userApi.getUserByOpenid(openid)
    if (result && result.success && result.data) {
      syncGlobalUserInfo(result.data)
      return { success: true, data: result.data }
    }
    return { success: false }
  },
  { errorType: 'database' }
)

module.exports = {
  catchError,
  showLoading,
  hideLoading,
  callWithLoading,
  cloudFn,
  cacheGet,
  cacheSet,
  cacheClear,
  clearBookingsCache,
  syncGlobalUserInfo,
  refreshUserInfo,
  registerUserApi
}
