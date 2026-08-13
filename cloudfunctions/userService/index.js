/**
 * userService - 合并云函数：用户服务
 * v3.0 修复：
 *   - 修复 IDOR：getPointsLog 强制校验归属
 *   - 修复安全漏洞：createUser 强制使用 wxContext.OPENID，禁止客户端伪造
 *   - 修复安全漏洞：updateUser 移除 phone 白名单，手机号只能通过 bindPhone 绑定
 *   - 统一时区为 Asia/Shanghai
 */
process.env.TZ = 'Asia/Shanghai'
const cloud = require('wx-server-sdk')
cloud.init()
const db = cloud.database()
const _ = db.command

/**
 * 事务重试包装器：自动重试冲突事务，最多重试 3 次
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
      if (isConflict && attempt < MAX_RETRIES - 1) continue
      throw err
    }
  }
  throw lastError
}

exports.main = async (event) => {
  if (event._warmup) return { success: true, _warmup: true }
  const wxContext = cloud.getWXContext()
  const { action } = event
  try {
    switch (action) {
      case 'getOpenid':
        return { openid: wxContext.OPENID, unionid: wxContext.UNIONID || '' }
      case 'getUserByOpenid':
        return handleGetUserByOpenid(event, wxContext)
      case 'createUser':
        return handleCreateUser(event, wxContext)
      case 'updateUser':
        return handleUpdateUser(event, wxContext)
      case 'handleInviteReward':
        return handleInviteReward(event, wxContext)
      case 'checkAndMarkNoShow':
        return handleCheckAndMarkNoShow(event, wxContext)
      case 'bindPhone':
        return handleBindPhone(event, wxContext)
      case 'decryptPhone':
        return handleDecryptPhone(event, wxContext)
      case 'getPointsLog':
        return handleGetPointsLog(event, wxContext)
      case 'exportMyData':
        return handleExportMyData(event, wxContext)
      case 'deleteMyAccount':
        return handleDeleteMyAccount(event, wxContext)
      default:
        return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) {
    return { success: false, error: 'SYSTEM_ERROR', message: err.message }
  }
}
async function handleGetUserByOpenid(event, wxContext) {
  // 仅允许查询本人
  if (event.openid !== wxContext.OPENID) {
    return { success: false, error: 'AUTH', message: '仅可查询本人信息' }
  }
  const res = await db.collection('users').where({ openid: event.openid }).get()
  return { success: true, data: res.data[0] || null }
}
async function handleCreateUser(event, wxContext) {
  // 修复安全漏洞：强制使用 wxContext.OPENID，禁止客户端伪造 openid
  const openid = wxContext.OPENID
  const { nickName, avatar, phone, inviterOpenid } = event
  const exist = await db.collection('users').where({ openid }).get()
  if (exist.data.length > 0) return { success: false, error: 'DUPLICATE', message: '用户已存在' }

  // 修复：创建用户 + 邀请奖励放入同一事务，杜绝并发下重复发放邀请积分
  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    const result = await t.collection('users').add({ data: { _openid: wxContext.OPENID, openid, nickName, avatar: avatar || '', phone: phone || '', points: 0, role: 'user', status: 'active', frozenUntil: null, invitedBy: inviterOpenid || '', inviteRewarded: !!inviterOpenid, createTime: db.serverDate() } })
    if (inviterOpenid) {
      const inv = await t.collection('users').where({ openid: inviterOpenid }).get()
      if (inv.data.length > 0) {
        await t.collection('users').doc(inv.data[0]._id).update({ data: { points: _.inc(1) } })
        await t.collection('points_log').add({ data: { _openid: inviterOpenid, userId: inv.data[0]._id, type: 'invite', points: 1, desc: '邀请好友注册', createTime: db.serverDate() } })
      }
    }
    return { commit: true, result: { success: true, data: { _id: result._id } } }
  })
  return txnResult
}
async function handleUpdateUser(event, wxContext) {
  const { userId, data } = event
  if (!userId || !data || typeof data !== 'object') {
    return { success: false, error: 'PARAM', message: '参数不完整' }
  }

  // 读取目标用户，校验操作权限
  const target = await db.collection('users').doc(userId).get()
  if (!target.data) return { success: false, error: 'NOT_FOUND', message: '用户不存在' }

  // 仅允许本人或管理员修改
  const isSelf = target.data._openid === wxContext.OPENID
  const admin = await db.collection('users').where({ _openid: wxContext.OPENID, role: 'admin' }).get()
  if (!isSelf && admin.data.length === 0) {
    return { success: false, error: 'AUTH', message: '无权修改该用户' }
  }

  // 普通用户仅允许更新白名单字段，禁止修改 points/role/status/phone 等敏感字段
  // phone 已从白名单移除，手机号只能通过 bindPhone/decryptPhone 流程绑定
  const ALLOWED_SELF_FIELDS = ['nickName', 'avatar', 'avatarUrl']
  let updateData = {}
  if (isSelf && admin.data.length === 0) {
    for (const key of Object.keys(data)) {
      if (!ALLOWED_SELF_FIELDS.includes(key)) {
        return { success: false, error: 'AUTH', message: '不允许修改该字段' }
      }
      updateData[key] = data[key]
    }
  } else {
    // 管理员可修改，但也过滤掉危险字段（points 通过 adjustPoints 走密码校验）
    const FORBIDDEN = ['_openid', 'openid', 'points']
    for (const key of Object.keys(data)) {
      if (FORBIDDEN.includes(key)) continue
      updateData[key] = data[key]
    }
  }

  if (Object.keys(updateData).length === 0) {
    return { success: false, error: 'PARAM', message: '没有可更新的字段' }
  }

  await db.collection('users').doc(userId).update({ data: updateData })
  return { success: true, data: updateData }
}

/**
 * 处理邀请奖励
 * 被邀请用户首次使用时，给邀请者加分
 */
async function handleInviteReward(event, wxContext) {
  const { userId, inviterOpenid } = event
  if (!inviterOpenid) return { success: false, error: 'PARAM', message: '缺少邀请人信息' }
  if (!userId) return { success: false, error: 'PARAM', message: '缺少用户ID' }

  // 修复并发重复发放：使用 withRetry 保护事务原子性
  const txnResult = await withRetry(async (t) => {
    // 防重复：若该用户已在注册时发放过邀请奖励，则跳过
    const user = await t.collection('users').doc(userId).get()
    if (user.data && user.data.inviteRewarded) {
      return { commit: false, result: { success: true, message: '奖励已发放过' } }
    }

    const inv = await t.collection('users').where({ openid: inviterOpenid }).get()
    if (inv.data.length === 0) return { commit: false, result: { success: false, error: 'NOT_FOUND', message: '邀请人不存在' } }
    const inviter = inv.data[0]
    // 标记已发放，防止重复
    await t.collection('users').doc(userId).update({ data: { inviteRewarded: true } })
    await t.collection('users').doc(inviter._id).update({ data: { points: _.inc(1) } })
    await t.collection('points_log').add({ data: { _openid: inviterOpenid, userId: inviter._id, type: 'invite', points: 1, desc: '邀请好友注册', createTime: db.serverDate() } })
    return { commit: true, result: { success: true, message: '奖励已发放' } }
  })
  return txnResult
}

/**
 * 绑定手机号
 */
/**
 * 解密微信手机号（通过 open-type="getPhoneNumber" 返回的 code 或 encryptedData/iv）
 * 优先使用 code 方案（推荐），失败时回退到 encryptedData/iv 方案
 * 参考：https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/getPhoneNumber.html
 */
async function handleDecryptPhone(event, wxContext) {
  const { code, encryptedData, iv } = event

  // 方案一：code 方案（推荐，基础库 2.21.2+）
  if (code) {
    try {
      const result = await cloud.openapi.phonenumber.getPhoneNumber({ code })
      // 微信 API 返回 snake_case，部分 wx-server-sdk 版本自动转 camelCase，兼容两种格式
      const phoneInfo = result.phone_info || result.phoneInfo || {}
      const phoneNumber = phoneInfo.phoneNumber || phoneInfo.phone_number || ''
      if (phoneNumber) {
        return { success: true, phone: phoneNumber }
      }
      if (result.errcode) {
        console.error('[decryptPhone] code 方案 API 错误:', result.errcode, result.errmsg)
      }
    } catch (err) {
      console.error('[decryptPhone] code 方案异常:', err.message)
      // 如果是 API 不存在 / 方法未找到，尝试降级方案
      if (err.message && err.message.includes('not found')) {
        console.warn('[decryptPhone] phonenumber.getPhoneNumber 不可用，降级到 decrypt 方案')
      } else {
        // 其他错误直接返回
        return { success: false, error: 'DECRYPT_ERROR', message: err.message }
      }
    }
  }

  // 方案二：encryptedData + iv 方案（旧版本兼容）
  if (encryptedData && iv) {
    try {
      const result = await cloud.openapi.decrypt({ encryptedData, iv, type: 'phone' })
      const phoneNumber = result.phoneNumber || result.phone_number || ''
      if (phoneNumber) {
        return { success: true, phone: phoneNumber }
      }
    } catch (err) {
      console.error('[decryptPhone] decrypt 方案异常:', err.message)
      return { success: false, error: 'DECRYPT_ERROR', message: err.message }
    }
  }

  return { success: false, error: 'PARAM', message: '缺少有效的手机号授权数据，请重新授权' }
}

async function handleBindPhone(event, wxContext) {
  const { phone } = event
  if (!/^1[3-9]\d{9}$/.test(phone)) {
    return { success: false, error: 'INVALID_PHONE', message: '手机号格式不正确' }
  }
  // 修复 IDOR：强制使用当前登录用户，忽略客户端传入的 userId
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id
  // 检查手机号是否已被其他用户绑定
  const exist = await db.collection('users').where({ phone, _id: _.neq(userId) }).get()
  if (exist.data.length > 0) {
    return { success: false, error: 'PHONE_EXISTS', message: '该手机号已被其他账号绑定' }
  }
  await db.collection('users').doc(userId).update({ data: { phone } })
  return { success: true, message: '绑定成功' }
}

/**
 * 导出用户数据（用于 GDPR/个保法合规）
 */
async function handleExportMyData(event, wxContext) {
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) return { success: false, error: 'AUTH', message: '用户未找到' }
  const userId = currentUser.data[0]._id

  const [user, bookings, orders, pointsLogs, registrations, feedbacks] = await Promise.all([
    db.collection('users').doc(userId).get(),
    db.collection('bookings').where({ userId }).get(),
    db.collection('orders').where({ userId }).get(),
    db.collection('points_log').where({ userId }).orderBy('createTime', 'desc').limit(500).get(),
    db.collection('registrations').where({ userId }).get(),
    db.collection('feedbacks').where({ userId: userId }).get()
  ])

  return {
    success: true,
    data: {
      exportTime: new Date().toISOString(),
      user: user.data || null,
      bookings: bookings.data || [],
      orders: orders.data || [],
      pointsLogs: pointsLogs.data || [],
      registrations: registrations.data || [],
      feedbacks: feedbacks.data || []
    }
  }
}

/**
 * 注销账户（匿名化处理，保留数据完整性但清除个人身份信息）
 */
async function handleDeleteMyAccount(event, wxContext) {
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) return { success: false, error: 'AUTH', message: '用户未找到' }
  const userId = currentUser.data[0]._id
  const userDoc = currentUser.data[0]

  // 检查是否有未完成订单
  const pendingOrders = await db.collection('orders').where({ userId, status: 'pending' }).count()
  if (pendingOrders.total > 0) {
    return { success: false, error: 'HAS_PENDING_ORDERS', message: '您有未取餐的订单，请先取餐或取消后再注销' }
  }

  // 检查是否有未完成的预约
  const activeBookings = await db.collection('bookings').where({ userId, status: 'active' }).count()
  if (activeBookings.total > 0) {
    return { success: false, error: 'HAS_ACTIVE_BOOKINGS', message: '您有未完成的预约，请先取消后再注销' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    // 匿名化用户记录
    await t.collection('users').doc(userId).update({
      data: {
        nickName: '已注销用户',
        avatar: '',
        phone: '',
        openid: 'DELETED_' + userDoc.openid.substring(0, 8),
        status: 'deleted',
        points: 0
      }
    })
    // 匿名化订单中的用户名
    const userOrders = await t.collection('orders').where({ userId }).get()
    for (const order of userOrders.data) {
      await t.collection('orders').doc(order._id).update({ data: { userName: '已注销用户' } })
    }
    // 匿名化预约中的用户名
    const userBookings = await t.collection('bookings').where({ userId }).get()
    for (const booking of userBookings.data) {
      await t.collection('bookings').doc(booking._id).update({ data: { userName: '已注销用户' } })
    }
    // 匿名化评论中的昵称
    const userComments = await t.collection('comments').where({ userId }).get()
    for (const comment of userComments.data) {
      await t.collection('comments').doc(comment._id).update({ data: { nickName: '已注销用户', content: '该评论已被删除' } })
    }
    // 匿名化反馈记录
    const userFeedbacks = await t.collection('feedbacks').where({ userId }).get()
    for (const fb of userFeedbacks.data) {
      await t.collection('feedbacks').doc(fb._id).update({ data: { content: '该用户已注销', contact: '' } })
    }
    return { commit: true, result: { success: true, message: '账户已注销' } }
  })
  return txnResult
}

/**
 * 获取用户积分记录
 * 修复 IDOR：强制使用当前登录用户的 userId
 */
async function handleGetPointsLog(event, wxContext) {
  // 获取当前登录用户的真实 _id，覆盖客户端传入
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id
  const res = await db.collection('points_log')
    .where({ userId })
    .orderBy('createTime', 'desc')
    .limit(200)
    .get()
  return { success: true, data: res.data }
}

async function handleCheckAndMarkNoShow(event, wxContext) {
  // 修复 IDOR：强制使用当前登录用户，禁止客户端伪造 userId
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id

  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
  // 签到窗口为开始时间后 30 分钟，超时即视为爽约
  const cutoff = new Date(now.getTime() - 30 * 60 * 1000)
  const cutoffTime = `${String(cutoff.getHours()).padStart(2,'0')}:${String(cutoff.getMinutes()).padStart(2,'0')}`

  // 用 DB 查询匹配过期预约（date < today，或 date=今天且 startTime+30min<=now）
  const expired = await db.collection('bookings').where(_.and([
    { userId, status: 'active' },
    _.or([
      { date: _.lt(today) },
      { date: today, startTime: _.lte(cutoffTime) }
    ])
  ])).get()

  let markedCount = 0
  for (const b of expired.data || []) {
    // 修复：使用 withRetry 事务防止与前端的定时器并发重复扣分
    try {
      const txnResult = await withRetry(async (t) => {
        const current = await t.collection('bookings').doc(b._id).get()
        if (!current.data || current.data.status !== 'active') {
          return { commit: false, result: 'skip' }
        }
        await t.collection('bookings').doc(b._id).update({ data: { status: 'noshow' } })
        await t.collection('points_log').add({
          data: {
            _openid: wxContext.OPENID,
            userId,
            type: 'noshow',
            points: -1,
            desc: '预约未签到',
            createTime: db.serverDate()
          }
        })
        await t.collection('users').doc(userId).update({ data: { points: _.inc(-1) } })
        return { commit: true, result: 'ok' }
      })
      if (txnResult === 'ok') markedCount++
    } catch (err) {
      // 单个事务失败不影响其他预约的处理
    }
  }
  return { success: true, markedCount }
}