// api/order.js — 咖啡订单域 API（全部走云函数）
const {
  catchError,
  callWithLoading,
  cloudFn,
  cacheGet,
  cacheSet,
  cacheClear,
  refreshUserInfo
} = require('./shared')

const getCoffeeProducts = catchError(
  async function () {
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
  },
  { errorType: 'database' }
)

const createCoffeeOrder = catchError(
  async function (data) {
    return callWithLoading(async () => {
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
        refreshUserInfo() // 下单扣积分后刷新全局用户信息
        return { success: true, pickupCode: result.result.pickupCode }
      }
      throw new Error(result.result.message || '下单失败')
    }, '下单中...')
  },
  { errorType: 'conflict' }
)

const getMyCoffeeOrders = catchError(
  async function (userId, page = 1, pageSize = 20) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'getMyOrders', userId, page, pageSize }
    })
    if (result.result.success) {
      return { success: true, data: result.result.data, total: result.result.total }
    }
    throw new Error(result.result.message || '查询订单失败')
  },
  { errorType: 'database' }
)

const cancelCoffeeOrder = catchError(
  async function (orderId) {
    return callWithLoading(async () => {
      const app = getApp()
      const result = await wx.cloud.callFunction({
        name: cloudFn.order,
        data: { action: 'cancel', orderId, userId: app.globalData.userInfo._id }
      })
      if (result.result.success) {
        refreshUserInfo() // 取消订单退积分后刷新全局用户信息
        return { success: true }
      }
      throw new Error(result.result.message || '取消失败')
    }, '取消中...')
  },
  { errorType: 'conflict' }
)

const getAllCoffeeOrders = catchError(
  async function (status = '', page = 1, pageSize = 50) {
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'getAllOrders', status, page, pageSize }
    })
    if (result.result.success) {
      return { success: true, data: result.result.data, total: result.result.total }
    }
    throw new Error(result.result.message || '查询订单失败')
  },
  { errorType: 'auth' }
)

const adminCancelCoffeeOrder = catchError(
  async function (orderId, reason) {
    return callWithLoading(async () => {
      const result = await wx.cloud.callFunction({
        name: cloudFn.order,
        data: { action: 'adminCancel', orderId, reason: reason || '管理员取消' }
      })
      if (result.result.success) return { success: true }
      throw new Error(result.result.message || '取消失败')
    }, '取消中...')
  },
  { errorType: 'auth' }
)

const pickupCoffeeOrder = catchError(
  async function (orderId) {
    return callWithLoading(async () => {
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
  },
  { errorType: 'auth' }
)

const getCoffeeStats = catchError(
  async function () {
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'stats' }
    })
    if (result.result.success) return { success: true, data: result.result.data }
    throw new Error(result.result.message || '查询统计失败')
  },
  { errorType: 'auth' }
)

const toggleProductStatus = catchError(
  async function (productId, status) {
    return callWithLoading(async () => {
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
  },
  { errorType: 'auth' }
)

// ===== 商品管理模块 =====
const getAllProducts = catchError(
  async function () {
    const result = await wx.cloud.callFunction({
      name: cloudFn.order,
      data: { action: 'getAllProducts' }
    })
    if (result.result.success) {
      return { success: true, data: result.result.data }
    }
    throw new Error(result.result.message || '获取商品列表失败')
  },
  { errorType: 'auth' }
)

module.exports = {
  getCoffeeProducts,
  createCoffeeOrder,
  getMyCoffeeOrders,
  cancelCoffeeOrder,
  getAllCoffeeOrders,
  pickupCoffeeOrder,
  adminCancelCoffeeOrder,
  getCoffeeStats,
  toggleProductStatus,
  getAllProducts
}
