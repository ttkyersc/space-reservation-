/**
 * eventService - 合并云函数：活动服务
 * v4.0 修复：
 *   - 修复刷分漏洞：createEvent 强制使用当前登录用户，并加发布频率限制
 *   - 新增用户自助取消报名（无需管理员）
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
      case 'createEvent': return handleCreateEvent(event, wxContext)
      case 'registerEvent': return handleRegisterEvent(event, wxContext)
      case 'cancelRegistration': return handleCancelRegistration(event, wxContext)
      case 'getMyRegistrations': return handleGetMyRegistrations(event, wxContext)
      case 'getEventDetail': return handleGetEventDetail(event, wxContext)
      case 'getEvents': return handleGetEvents(event)
      // 评论操作
      case 'addComment': return handleAddComment(event, wxContext)
      case 'getComments': return handleGetComments(event)
      default: return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) { return { success: false, error: 'SYSTEM_ERROR', message: err.message } }
}

/** 转义正则特殊字符，防止用户输入被当作正则表达式引擎处理（ReDoS/异常匹配） */
function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function handleCreateEvent(event, wxContext) {
  const { title, startTime, endTime, location, description, quota, category, tags } = event

  // 修复刷分漏洞：强制使用当前登录用户，禁止客户端伪造 createBy
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const createBy = currentUser.data[0]._id
  const creatorRole = currentUser.data[0].role

  // 参数校验
  if (!title || !String(title).trim()) return { success: false, error: 'PARAM', message: '请填写活动标题' }
  if (!startTime || !endTime) return { success: false, error: 'PARAM', message: '请填写活动时间' }
  if (String(title).trim().length > 50) return { success: false, error: 'PARAM', message: '标题不能超过50字' }
  if (String(description || '').length > 2000) return { success: false, error: 'PARAM', message: '描述不能超过2000字' }

  // 限流：同一用户 1 小时内最多创建 3 个活动，防止刷分
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000)
  const recentCount = await db.collection('events').where({
    createBy,
    createTime: _.gte(hourAgo)
  }).count()
  if (recentCount.total >= 3) {
    return { success: false, error: 'RATE_LIMIT', message: '发布活动过于频繁，请稍后再试' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    const r = await t.collection('events').add({ data: { _openid: wxContext.OPENID, title: String(title).trim(), startTime, endTime, location, description, quota: parseInt(quota) || 20, category: category || '其他', registrations: 0, tags: tags || [], createBy, createTime: db.serverDate() } })
    if (creatorRole === 'admin') {
      await t.collection('points_log').add({ data: { _openid: wxContext.OPENID, userId: createBy, type: 'publish', points: 0.5, desc: '发布活动', createTime: db.serverDate() } })
      await t.collection('users').doc(createBy).update({ data: { points: _.inc(0.5) } })
    }
    return { commit: true, result: { success: true, data: { _id: r._id } } }
  })
  return txnResult
}

/**
 * 用户自助取消报名（校验归属，本人或管理员可取消）
 */
async function handleCancelRegistration(event, wxContext) {
  const { eventId, userId } = event
  if (!eventId || !userId) return { success: false, error: 'PARAM', message: '参数不完整' }

  // 校验操作人是本人或管理员
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) return { success: false, error: 'AUTH', message: '用户未找到' }
  const currentUserId = currentUser.data[0]._id
  const isAdmin = currentUser.data[0].role === 'admin'
  if (!isAdmin && currentUserId !== userId) {
    return { success: false, error: 'AUTH', message: '无权取消该报名' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    const reg = await t.collection('registrations').where({ eventId, userId, status: 'active' }).get()
    if (reg.data.length === 0) return { commit: false, result: { success: false, error: 'NOT_FOUND', message: '未找到报名记录' } }
    const regId = reg.data[0]._id
    await t.collection('registrations').doc(regId).update({ data: { status: 'cancelled' } })
    await t.collection('events').doc(eventId).update({ data: { registrations: _.inc(-1) } })
    return { commit: true, result: { success: true, message: '已取消报名' } }
  })
  return txnResult
}

async function handleRegisterEvent(event, wxContext) {
  const { eventId } = event

  // 修复 IDOR：强制使用当前登录用户，禁止客户端伪造 userId
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id

  // 修复：限流 — 同一用户 1 小时内最多报名 10 个活动
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000)
  const recentCount = await db.collection('registrations').where({
    userId,
    createTime: _.gte(hourAgo)
  }).count()
  if (recentCount.total >= 10) {
    return { success: false, error: 'RATE_LIMIT', message: '报名过于频繁，请稍后再试' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    const ev = (await t.collection('events').doc(eventId).get()).data
    if (!ev) return { commit: false, result: { success: false, error: 'NOT_FOUND', message: '活动不存在' } }
    if (ev.registrations >= ev.quota) return { commit: false, result: { success: false, error: 'FULL', message: '名额已满' } }
    const dup = await t.collection('registrations').where({ eventId, userId, status: 'active' }).get()
    if (dup.data.length > 0) return { commit: false, result: { success: false, error: 'DUPLICATE', message: '已报名' } }
    await t.collection('registrations').add({ data: { _openid: wxContext.OPENID, eventId, userId, checkedIn: false, status: 'active', createTime: db.serverDate() } })
    await t.collection('events').doc(eventId).update({ data: { registrations: _.inc(1) } })
    return { commit: true, result: { success: true } }
  })
  return txnResult
}

/**
 * 获取用户的所有报名记录
 */
async function handleGetMyRegistrations(event, wxContext) {
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) return { success: false, error: 'AUTH', message: '用户未找到' }
  const userId = currentUser.data[0]._id
  const { page = 1, pageSize = 20 } = event
  const safePageSize = Math.min(pageSize, 100)

  const query = db.collection('registrations')
    .where({ userId, status: 'active' })
    .orderBy('createTime', 'desc')

  const countRes = await query.count()
  const skip = (page - 1) * safePageSize
  const res = await query.skip(skip).limit(safePageSize).get()

  // 获取对应活动信息
  const registrations = res.data || []
  const eventIds = [...new Set(registrations.map(r => r.eventId))]
  const events = eventIds.length > 0
    ? await db.collection('events').where({ _id: _.in(eventIds) }).field({
        _id: true, title: true, startTime: true, endTime: true, location: true, category: true
      }).get()
    : { data: [] }
  const eventMap = {}
  for (const ev of events.data) { eventMap[ev._id] = ev }

  const data = registrations.map(r => ({
    ...r,
    event: eventMap[r.eventId] || null
  }))

  return { success: true, data, total: countRes.total }
}

/**
 * 服务端活动列表筛选（支持同时按 category + keyword + status 筛选）
 * 修复：category 和 keyword 不再互斥
 */
async function handleGetEvents(event) {
  const { filter = {}, page = 1, pageSize = 20 } = event
  const safePageSize = Math.min(pageSize, 100)
  let conditions = []

  if (filter.category) {
    conditions.push({ category: filter.category })
  }
  if (filter.keyword) {
    conditions.push({ title: db.RegExp({ regexp: escapeRegExp(filter.keyword), options: 'i' }) })
  }
  // 修复：服务端按时间状态筛选，避免客户端逐页过滤的性能问题
  if (filter.timeStatus) {
    const now = new Date()
    const pad = n => String(n).padStart(2, '0')
    const nowStr = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    if (filter.timeStatus === 'active') {
      conditions.push({ startTime: _.lte(nowStr), endTime: _.gte(nowStr) })
    } else if (filter.timeStatus === 'upcoming') {
      conditions.push({ startTime: _.gt(nowStr) })
    } else if (filter.timeStatus === 'ended') {
      conditions.push({ endTime: _.lt(nowStr) })
    }
  }

  let q = db.collection('events')
  if (conditions.length > 0) {
    q = q.where(_.and(conditions))
  }

  const res = await q.orderBy('createTime', 'desc')
    .skip((page - 1) * safePageSize)
    .limit(safePageSize)
    .get()

  // 修复：返回总数，供前端分页
  let countQuery = db.collection('events')
  if (conditions.length > 0) countQuery = countQuery.where(_.and(conditions))
  const countRes = await countQuery.count()

  return { success: true, data: res.data, total: countRes.total }
}

async function handleGetEventDetail(event, wxContext) {
  // 查询当前登录用户信息，用于标记 isCurrentUser
  let currentUserId = null
  try {
    const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
    if (currentUser.data.length) {
      currentUserId = currentUser.data[0]._id
    }
  } catch (e) { /* ignore */ }

  const [e, r, c] = await Promise.all([
    db.collection('events').doc(event.eventId).get(),
    // 修复：报名记录最多返回 500 条，避免大数据量性能问题（原 100 条对大型活动不完整）
    db.collection('registrations').where({ eventId: event.eventId, status: _.neq('cancelled') }).limit(500).get(),
    // 修复：评论支持分页，只返回最近 50 条
    db.collection('comments').where({ eventId: event.eventId }).orderBy('createTime', 'desc').limit(50).get()
  ])
  // 修复：脱敏 registrations 中的 userId，保护用户隐私
  // 同时标记 isCurrentUser，让前端知道当前用户是否已报名
  const registrations = (r.data || []).map(reg => {
    const isCurrentUser = currentUserId && reg.userId === currentUserId
    const maskedUserId = reg.userId ? reg.userId.substring(0, 4) + '…' : ''
    return {
      ...reg,
      userId: maskedUserId,
      _userIdMasked: maskedUserId,
      isCurrentUser: !!isCurrentUser
    }
  })
  return {
    success: true,
    data: {
      event: e.data || null,
      registrations,
      comments: c.data || []
    }
  }
}

// ===== 评论操作 =====
async function handleAddComment(event, wxContext) {
  const { eventId, content } = event
  const trimmed = (content || '').trim()
  if (!trimmed) {
    return { success: false, error: 'PARAM', message: '评论内容不能为空' }
  }
  // 修复：限制评论长度，防止恶意超大内容
  if (trimmed.length > 1000) {
    return { success: false, error: 'PARAM', message: '评论内容不能超过1000字' }
  }
  // 修复 IDOR：强制使用当前登录用户，禁止客户端伪造 userId/nickName
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id
  const nickName = currentUser.data[0].nickName || '匿名'
  const res = await db.collection('comments').add({
    data: {
      _openid: wxContext.OPENID,
      eventId,
      content: trimmed,
      userId,
      nickName,
      createTime: db.serverDate()
    }
  })
  return { success: true, data: { _id: res._id } }
}

async function handleGetComments(event) {
  const res = await db.collection('comments')
    .where({ eventId: event.eventId })
    .orderBy('createTime', 'desc').get()
  return { success: true, data: res.data }
}