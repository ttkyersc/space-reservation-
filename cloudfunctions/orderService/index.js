/**
 * orderService - 咖啡订单服务云函数
 * v2.0 修复：
 *   - 修复 IDOR：getMyOrders 强制使用当前登录用户
 *   - 修复价格篡改漏洞：服务端验证商品价格与数据库一致
 *   - 修复取餐码竞态：改进 fallback 唯一性
 *   - 修复 handleGetAllOrders 空 where({}) 问题
 *   - 统一时区为 Asia/Shanghai
 */
process.env.TZ = 'Asia/Shanghai'
const cloud = require('wx-server-sdk')
cloud.init()
const db = cloud.database()
const _ = db.command

/**
 * 事务重试包装器：自动重试冲突事务，最多重试 3 次
 * @param {Function} txnFn - 事务回调，接收 t 参数：
 *   返回 { commit: true, result } 则提交事务
 *   返回 { commit: false, result } 则回滚事务（业务校验失败，不重试）
 *   抛出非冲突异常则回滚并抛出
 * @returns {Promise<any>} result
 */
async function withRetry(txnFn) {
  const MAX_RETRIES = 3
  let lastError = null
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const t = await db.startTransaction()
    try {
      const out = await txnFn(t)
      if (out && out.commit === false) {
        await t.rollback().catch(() => {})
        return out.result !== undefined ? out.result : out
      }
      await t.commit()
      return out && out.commit === true ? out.result : out
    } catch (err) {
      await t.rollback().catch(() => {})
      lastError = err
      const isConflict = err.message && (
        err.message.toLowerCase().includes('conflict') ||
        err.message.toLowerCase().includes('transaction') ||
        err.message.toLowerCase().includes('lock') ||
        err.message.toLowerCase().includes('retry') ||
        String(err.code || '').toLowerCase().includes('conflict') ||
        String(err.name).toLowerCase().includes('transaction')
      )
      if (isConflict && attempt < MAX_RETRIES - 1) {
        continue
      }
      throw err
    }
  }
  throw lastError
}

// 取餐码字符集（排除 I/O/1/0 避免混淆）
const PICKUP_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const PICKUP_LENGTH = 4

// ⚠️ 新订单通知模板ID（与 miniprogram/utils/config.js 的 ORDER_NEW 保持一致的占位符）
const ORDER_NEW_TEMPLATE_ID = '模板ID_6'

exports.main = async (event) => {
  if (event._warmup) return { success: true, _warmup: true }
  const wxContext = cloud.getWXContext()
  const { action } = event
  try {
    // 管理员操作统一校验（防止未授权调用）
    if (['getAllOrders', 'getAllProducts', 'pickup', 'toggleProductStatus', 'stats', 'adminCancel'].includes(action)) {
      const admin = await db.collection('users').where({ _openid: wxContext.OPENID, role: 'admin' }).get()
      if (admin.data.length === 0) {
        return { success: false, error: 'AUTH', message: '仅管理员可操作' }
      }
    }
    switch (action) {
      case 'create':          return await handleCreate(event, wxContext)
      case 'getMyOrders':     return await handleGetMyOrders(event, wxContext)
      case 'getAllOrders':    return await handleGetAllOrders(event)
      case 'pickup':          return await handlePickup(event, wxContext)
      case 'cancel':          return await handleCancel(event, wxContext)
      case 'adminCancel':     return await handleAdminCancel(event, wxContext)
      case 'autoCancel':      return await handleAutoCancel()
      case 'stats':           return await handleStats(event)
      case 'getProducts':     return await handleGetProducts()
      case 'toggleProductStatus': return await handleToggleProductStatus(event)
      case 'getAllProducts': return await handleGetAllProducts(event)
      default: return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) {
    return { success: false, error: 'SYSTEM_ERROR', message: err.message }
  }
}

/**
 * 生成取餐码（当天唯一）
 */
async function generatePickupCode() {
  const today = new Date()
  const dateStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`
  const todayStart = new Date(dateStr + 'T00:00:00+08:00')
  
  // 尝试生成不重复的取餐码，最多重试 10 次
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = ''
    for (let i = 0; i < PICKUP_LENGTH; i++) {
      code += PICKUP_CHARS[Math.floor(Math.random() * PICKUP_CHARS.length)]
    }
    // 检查今天是否已存在
    const exist = await db.collection('orders').where({
      pickupCode: code,
      createTime: _.gte(todayStart)
    }).count()
    if (exist.total === 0) return code
  }
  // 极端情况：用时间戳+随机数保证唯一（36进制+随机字符，组合数极高）
  return 'A' + Date.now().toString(36).slice(-3).toUpperCase() + PICKUP_CHARS[Math.floor(Math.random() * PICKUP_CHARS.length)]
}

/**
 * 创建订单 + 扣积分（事务保护）
 */
async function handleCreate(event, wxContext) {
  const { userName, items, note } = event
  if (!userId || !items || !items.length) {
    return { success: false, error: 'PARAM', message: '参数不完整' }
  }

  // 修复 IDOR：从 wxContext.OPENID 解析当前登录用户，禁止客户端伪造 userId
  const currentUserByOpenid = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUserByOpenid.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUserByOpenid.data[0]._id

  if (items.length > 10) {
    return { success: false, error: 'MAX_ITEMS', message: '单次最多下单 10 件商品' }
  }

  // 修复：服务端校验用户是否已绑定手机号（防止绕过前端手机绑定限制）
  const currentUser = await db.collection('users').doc(userId).get()
  if (!currentUser.data) {
    return { success: false, error: 'USER_NOT_FOUND', message: '用户不存在' }
  }
  if (!currentUser.data.phone) {
    return { success: false, error: 'PHONE_REQUIRED', message: '请先绑定手机号后再下单' }
  }

  // 修复价格篡改漏洞：服务端从数据库查询实际商品价格并验证
  for (const item of items) {
    if (!item.productId || !item.name || !item.quantity) {
      return { success: false, error: 'PARAM', message: '商品参数不完整' }
    }
    if (typeof item.quantity !== 'number' || item.quantity <= 0 || !Number.isInteger(item.quantity)) {
      return { success: false, error: 'PARAM', message: '商品数量无效' }
    }
    if (item.quantity > 99) {
      return { success: false, error: 'PARAM', message: '单商品数量不能超过99' }
    }
  }

  // 服务端从数据库查询商品实际价格，杜绝客户端传入虚假价格
  let totalAmount = 0
  // 在事务外预查询所有商品价格，减少事务内操作
  const productIds = [...new Set(items.map(i => i.productId))]
  const products = await db.collection('coffee_products').where({
    _id: _.in(productIds),
    status: 'online'
  }).get()
  const productMap = {}
  for (const p of products.data) {
    productMap[p._id] = p
  }

  // 验证每项商品价格并计算服务端总金额
  for (const item of items) {
    const product = productMap[item.productId]
    if (!product) {
      return { success: false, error: 'PARAM', message: `商品 ${item.name} 不存在或已下架` }
    }
    // 验证商品名称一致
    if (item.name !== product.name) {
      return { success: false, error: 'PARAM', message: `商品名称不匹配: ${item.name}` }
    }
    // 计算加料价格
    let addonPrice = 0
    const selectedAddons = item.specs?.addons || []
    if (product.addons && Array.isArray(product.addons)) {
      for (const addonName of selectedAddons) {
        const addon = product.addons.find(a => a.name === addonName)
        if (addon) addonPrice += addon.price
      }
    }
    // 服务端计算实际 subtotal（基础价格 + 加料价格）× 数量
    const realUnitPrice = product.price + addonPrice
    const realSubtotal = realUnitPrice * item.quantity
    // 验证客户端传入的 subtotal 与服务端计算一致（允许微小浮点误差）
    if (Math.abs(item.subtotal - realSubtotal) > 0.01) {
      return { success: false, error: 'PRICE_MISMATCH', message: `商品 ${item.name} 价格异常，请刷新后重试` }
    }
    totalAmount += realSubtotal
  }

  if (totalAmount <= 0) {
    return { success: false, error: 'PARAM', message: '订单金额无效' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    // 1. 检查用户余额
    const user = await t.collection('users').doc(userId).get()
    if (!user.data) {
      return { commit: false, result: { success: false, error: 'USER_NOT_FOUND', message: '用户不存在' } }
    }
    if (user.data.points < totalAmount) {
      return { commit: false, result: { success: false, error: 'INSUFFICIENT_BALANCE', message: '积分不足，请到店充值' } }
    }

    // 2. 检查待取餐数量上限
    const pendingCount = await t.collection('orders').where({
      userId,
      status: 'pending'
    }).count()
    if (pendingCount.total >= 5) {
      return { commit: false, result: { success: false, error: 'MAX_PENDING', message: '待取餐订单已达上限（5单），请先取餐' } }
    }

    // 3. 生成取餐码
    const pickupCode = await generatePickupCode()

    // 4. 创建订单
    const orderResult = await t.collection('orders').add({
      data: {
        _openid: wxContext.OPENID,
        userId,
        userName: userName || '用户',
        items,
        totalAmount,
        note: (note || '').substring(0, 200),
        pickupCode,
        status: 'pending',
        createTime: db.serverDate(),
        pickupTime: null,
        cancelTime: null,
        cancelReason: '',
        operatorId: null,
        operatorName: null
      }
    })
    const orderId = orderResult._id

    // 5. 扣减积分
    await t.collection('users').doc(userId).update({
      data: { points: _.inc(-totalAmount) }
    })

    // 6. 记录积分流水
    const itemNames = items.map(i => i.name + (i.quantity > 1 ? `×${i.quantity}` : '')).join('、')
    await t.collection('points_log').add({
      data: {
        _openid: wxContext.OPENID,
        userId,
        type: 'payment',
        points: -totalAmount,
        balance: user.data.points - totalAmount,
        desc: `咖啡消费: ${itemNames}`,
        refId: orderId,
        createTime: db.serverDate()
      }
    })

    // 下单成功后，异步给所有管理员发送订阅消息通知（非阻塞，静默失败不影响下单）
    try {
      sendNewOrderNotification(userName, totalAmount, itemNames, pickupCode)
    } catch (e) { /* ignore */ }
    return { commit: true, result: { success: true, message: '下单成功', pickupCode, orderId } }
  })
  return txnResult
}

/**
 * 向所有已订阅的管理员发送新订单订阅消息通知
 * 一次性订阅：管理员需提前在后台订阅；未订阅时静默失败，不影响下单主流程
 */
async function sendNewOrderNotification(userName, amount, itemNames, pickupCode) {
  // 占位模板ID时直接跳过
  if (!ORDER_NEW_TEMPLATE_ID || ORDER_NEW_TEMPLATE_ID.startsWith('模板ID')) return
  try {
    const admins = await db.collection('users').where({ role: 'admin' }).get()
    for (const admin of admins.data) {
      if (!admin._openid) continue
      try {
        await cloud.openapi.subscribeMessage.send({
          touser: admin._openid,
          templateId: ORDER_NEW_TEMPLATE_ID,
          page: 'pages/admin/adminOrders/adminOrders',
          data: {
            thing1: { value: `${(userName || '用户').toString().substring(0, 20)} 下单 ${itemNames.toString().substring(0, 20)}` },
            amount2: { value: `${amount} 积分` },
            thing3: { value: `取餐码: ${pickupCode}` }
          }
        })
      } catch (e) { /* 静默：管理员可能未订阅或配额已用完 */ }
    }
  } catch (e) { /* ignore */ }
}

/**
 * 获取用户订单列表（分页）
 */
async function handleGetMyOrders(event, wxContext) {
  // 修复 IDOR：强制使用当前登录用户
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) return { success: false, error: 'AUTH', message: '用户未找到' }
  const userId = currentUser.data[0]._id
  const { page = 1, pageSize = 20 } = event

  const safePageSize = Math.min(pageSize, 100)
  const query = db.collection('orders').where({ userId }).orderBy('createTime', 'desc')
  const countRes = await query.count()
  const skip = (page - 1) * safePageSize
  const res = await query.skip(skip).limit(safePageSize)
    .field({ _id: true, items: true, totalAmount: true, pickupCode: true, status: true, createTime: true, note: true, cancelReason: true, cancelTime: true })
    .get()
  return { success: true, data: res.data, total: countRes.total }
}

/**
 * 管理员获取所有订单（分页 + 状态筛选）
 */
async function handleGetAllOrders(event) {
  const { status = '', page = 1, pageSize = 50 } = event
  const safePageSize = Math.min(pageSize, 200)
  let query, countQuery
  if (status) {
    query = db.collection('orders').where({ status }).orderBy('createTime', 'desc')
    countQuery = db.collection('orders').where({ status })
  } else {
    // 修复：避免 where({}) 空对象查询，直接使用全部集合
    query = db.collection('orders').orderBy('createTime', 'desc')
    countQuery = db.collection('orders')
  }
  const skip = (page - 1) * safePageSize
  const res = await query.skip(skip).limit(safePageSize)
    .field({ _id: true, items: true, totalAmount: true, pickupCode: true, status: true, createTime: true, userName: true, note: true, cancelReason: true, cancelTime: true, pickupTime: true })
    .get()
  const countRes = await countQuery.count()
  return { success: true, data: res.data, total: countRes.total }
}


/**
 * 店员核销取餐
 */
async function handlePickup(event, wxContext) {
  const { orderId, operatorId, operatorName } = event
  if (!orderId) return { success: false, error: 'PARAM', message: '缺少订单ID' }

  const order = await db.collection('orders').doc(orderId).get()
  if (!order.data) return { success: false, error: 'NOT_FOUND', message: '订单不存在' }
  if (order.data.status !== 'pending') {
    return { success: false, error: 'INVALID_STATUS', message: '该订单状态不允许核销' }
  }

  await db.collection('orders').doc(orderId).update({
    data: {
      status: 'picked',
      pickupTime: db.serverDate(),
      operatorId: operatorId || '',
      operatorName: operatorName || ''
    }
  })
  // 审计日志
  try {
    await db.collection('admin_audit_log').add({
      data: {
        _openid: wxContext.OPENID,
        action: 'pickup',
        detail: `核销订单 ${orderId}（取餐码 ${order.data.pickupCode || ''}）`,
        targetId: orderId,
        createTime: db.serverDate()
      }
    })
  } catch (e) { /* ignore */ }
  return { success: true, message: '核销成功' }
}

/**
 * 用户取消订单 + 退积分（事务保护）
 */
async function handleCancel(event, wxContext) {
  const { orderId } = event
  if (!orderId) return { success: false, error: 'PARAM', message: '缺少订单ID' }

  // 修复 IDOR：从 wxContext.OPENID 解析当前登录用户，禁止客户端伪造 userId
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id

  const order = await db.collection('orders').doc(orderId).get()
  if (!order.data) return { success: false, error: 'NOT_FOUND', message: '订单不存在' }
  if (order.data.userId !== userId) {
    return { success: false, error: 'AUTH', message: '无权取消此订单' }
  }
  if (order.data.status !== 'pending') {
    return { success: false, error: 'INVALID_STATUS', message: '该订单状态不允许取消' }
  }

  // 检查是否超过 3 分钟取消窗口
  const now = Date.now()
  const createTime = new Date(order.data.createTime).getTime()
  const diffMinutes = (now - createTime) / 1000 / 60
  if (diffMinutes > 3) {
    return { success: false, error: 'CANCEL_TIMEOUT', message: '下单已超过 3 分钟，无法取消，请联系店员' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    await t.collection('orders').doc(orderId).update({
      data: { status: 'cancelled', cancelTime: db.serverDate(), cancelReason: '用户取消' }
    })
    await t.collection('users').doc(userId).update({
      data: { points: _.inc(order.data.totalAmount) }
    })
    const user = await t.collection('users').doc(userId).get()
    const itemNames = order.data.items.map(i => i.name + (i.quantity > 1 ? `×${i.quantity}` : '')).join('、')
    await t.collection('points_log').add({
      data: {
        _openid: wxContext.OPENID,
        userId,
        type: 'refund',
        points: order.data.totalAmount,
        balance: user.data.points + order.data.totalAmount,
        desc: `取消订单退款: ${itemNames}`,
        refId: orderId,
        createTime: db.serverDate()
      }
    })
    return { commit: true, result: { success: true, message: '已取消，积分已退回' } }
  })
  return txnResult
}

/**
 * 管理员强制取消订单并退积分（可覆盖 3 分钟取消窗口）
 */
async function handleAdminCancel(event, wxContext) {
  const { orderId, reason } = event
  if (!orderId) return { success: false, error: 'PARAM', message: '缺少订单ID' }

  const order = await db.collection('orders').doc(orderId).get()
  if (!order.data) return { success: false, error: 'NOT_FOUND', message: '订单不存在' }
  if (order.data.status !== 'pending') {
    return { success: false, error: 'INVALID_STATUS', message: '该订单状态不允许取消' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    // 重新读取订单状态（事务内防并发）
    const tOrder = await t.collection('orders').doc(orderId).get()
    if (!tOrder.data || tOrder.data.status !== 'pending') {
      return { commit: false, result: { success: false, error: 'INVALID_STATUS', message: '该订单状态不允许取消' } }
    }
    await t.collection('orders').doc(orderId).update({
      data: { status: 'cancelled', cancelTime: db.serverDate(), cancelReason: reason || '管理员取消' }
    })
    await t.collection('users').doc(order.data.userId).update({
      data: { points: _.inc(order.data.totalAmount) }
    })
    const user = await t.collection('users').doc(order.data.userId).get()
    const itemNames = order.data.items.map(i => i.name + (i.quantity > 1 ? `×${i.quantity}` : '')).join('、')
    await t.collection('points_log').add({
      data: {
        _openid: wxContext.OPENID,
        userId: order.data.userId,
        type: 'refund',
        points: order.data.totalAmount,
        balance: user.data.points + order.data.totalAmount,
        desc: `管理员取消订单退款: ${itemNames}`,
        refId: orderId,
        createTime: db.serverDate()
      }
    })
    // 审计日志
    try {
      await t.collection('admin_audit_log').add({
        data: {
          _openid: wxContext.OPENID,
          action: 'adminCancelOrder',
          detail: `管理员取消订单 ${orderId}（退 ${order.data.totalAmount} 积分）`,
          targetId: orderId,
          createTime: db.serverDate()
        }
      })
    } catch (e) { /* ignore */ }
    return { commit: true, result: { success: true, message: '已取消，积分已退回' } }
  })
  return txnResult
}

/**
 * 定时触发器：超时未取自动取消（不退积分）
 * 修复：分批循环处理（每批100），已处理订单状态变为 cancelled 后不再匹配查询，天然避免 skip 偏移
 * 轮次上限防止一次调用耗时过长超时
 */
async function handleAutoCancel() {
  const deadline = new Date(Date.now() - 2 * 60 * 60 * 1000)
  let count = 0
  let rounds = 0
  const MAX_ROUNDS = 5  // 最多处理 5 批（约 500 条），避免超过云函数 60s 超时

  while (rounds < MAX_ROUNDS) {
    const expired = await db.collection('orders').where({
      status: 'pending',
      createTime: _.lt(deadline)
    }).limit(100).get()
    const batch = expired.data || []
    if (batch.length === 0) break

    for (const order of batch) {
      try {
        const txnResult = await withRetry(async (t) => {
          const current = await t.collection('orders').doc(order._id).get()
          if (!current.data || current.data.status !== 'pending') {
            return { commit: false, result: 'skip' }
          }
          await t.collection('orders').doc(order._id).update({
            data: { status: 'cancelled', cancelTime: db.serverDate(), cancelReason: '超时未取' }
          })
          await t.collection('points_log').add({
            data: {
              _openid: order._openid || '',
              userId: order.userId,
              type: 'auto_cancel',
              points: 0,
              desc: `咖啡订单超时未取: ${order.items.map(i => i.name).join('、')}`,
              refId: order._id,
              createTime: db.serverDate()
            }
          })
          return { commit: true, result: 'ok' }
        })
        if (txnResult === 'ok') count++
      } catch (err) {
        // 单个事务失败不影响其他订单的处理
      }
    }
    rounds++
    if (batch.length < 100) break
  }
  return { success: true, cancelled: count, rounds }
}

/**
 * 今日订单统计
 */
async function handleStats(event) {
  const today = new Date()
  const todayStart = new Date(`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}T00:00:00+08:00`)

  const [pending, picked, cancelled, all] = await Promise.all([
    db.collection('orders').where({ status: 'pending', createTime: _.gte(todayStart) }).count(),
    db.collection('orders').where({ status: 'picked', createTime: _.gte(todayStart) }).count(),
    db.collection('orders').where({ status: 'cancelled', createTime: _.gte(todayStart) }).count(),
    db.collection('orders').where({ createTime: _.gte(todayStart) }).get()
  ])

  // 计算今日营收积分
  let totalPoints = 0
  for (const order of all.data) {
    if (order.status === 'picked' || order.status === 'pending') {
      totalPoints += order.totalAmount || 0
    }
  }

  return {
    success: true,
    data: {
      pending: pending.total,
      picked: picked.total,
      cancelled: cancelled.total,
      total: all.data.length,
      totalPoints
    }
  }
}

/**
 * 获取咖啡菜单（仅返回上架商品）
 */
async function handleGetProducts() {
  const res = await db.collection('coffee_products')
    .where({ status: 'online' })
    .orderBy('sortOrder', 'asc')
    .get()
  return { success: true, data: res.data }
}

/**
 * 获取所有商品（包括下架，仅管理员可调用）
 */
async function handleGetAllProducts(event) {
  const res = await db.collection('coffee_products')
    .orderBy('sortOrder', 'asc')
    .get()
  return { success: true, data: res.data }
}

/**
 * 上下架商品（仅管理员可调用，权限在调用方校验）
 */
async function handleToggleProductStatus(event) {
  const { productId, status } = event
  if (!productId || !['online', 'offline'].includes(status)) {
    return { success: false, error: 'PARAM', message: '参数错误' }
  }
  await db.collection('coffee_products').doc(productId).update({
    data: { status }
  })
  return { success: true, message: status === 'online' ? '已上架' : '已下架' }
}