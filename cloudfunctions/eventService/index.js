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
const { withRetry, safeError, escapeRegExp, getBusinessConfig } = require('./_shared')

exports.main = async event => {
  if (event._warmup) return { success: true, _warmup: true }
  const wxContext = cloud.getWXContext()
  const { action } = event
  // 定时器入口：无 action 时执行参与者奖励结算（活动结束统一发放 +5 积分）
  if (!action) {
    return handleSettleRewards()
  }
  try {
    switch (action) {
      case 'createEvent':
        return handleCreateEvent(event, wxContext)
      case 'registerEvent':
        return handleRegisterEvent(event, wxContext)
      case 'cancelRegistration':
        return handleCancelRegistration(event, wxContext)
      case 'getMyRegistrations':
        return handleGetMyRegistrations(event, wxContext)
      case 'getMyEvents':
        return handleGetMyEvents(event, wxContext)
      case 'getEventDetail':
        return handleGetEventDetail(event, wxContext)
      case 'getEvents':
        return handleGetEvents(event)
      // 评论操作
      case 'addComment':
        return handleAddComment(event, wxContext)
      case 'getComments':
        return handleGetComments(event)
      default:
        return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) {
    return safeError(err, '[eventService]')
  }
}

/** 东八区墙钟时间字符串（YYYY-MM-DD HH:mm，与列表时间筛选一致） */
function nowStr() {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
}

async function handleCreateEvent(event, wxContext) {
  const { title, startTime, endTime, location, description, quota, category, tags } = event

  // 修复刷分漏洞：强制使用当前登录用户，禁止客户端伪造 createBy
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const createBy = currentUser.data[0]._id

  // 参数校验
  if (!title || !String(title).trim())
    return { success: false, error: 'PARAM', message: '请填写活动标题' }
  if (!startTime || !endTime) return { success: false, error: 'PARAM', message: '请填写活动时间' }
  if (String(title).trim().length > 50)
    return { success: false, error: 'PARAM', message: '标题不能超过50字' }
  if (String(description || '').length > 2000)
    return { success: false, error: 'PARAM', message: '描述不能超过2000字' }

  // ⭐ 服务端权威校验时间与名额（防改包绕过前端校验）
  const startTs = new Date(`${String(startTime).replace(' ', 'T')}+08:00`).getTime()
  const endTs = new Date(`${String(endTime).replace(' ', 'T')}+08:00`).getTime()
  if (isNaN(startTs) || isNaN(endTs)) {
    return { success: false, error: 'PARAM', message: '活动时间格式不正确' }
  }
  if (endTs <= startTs) {
    return { success: false, error: 'PARAM', message: '结束时间必须晚于开始时间' }
  }
  if (startTs <= Date.now()) {
    return { success: false, error: 'PARAM', message: '活动时间必须在未来' }
  }
  const quotaNum = parseInt(quota) || 20
  if (quotaNum < 1 || quotaNum > 999) {
    return { success: false, error: 'PARAM', message: '报名名额需在 1-999 之间' }
  }

  // ⭐ 防刷屏霸榜：每日上限 + 发布间隔（规则来自数据库 config，默认每日 5 个 + 间隔 10 分钟）
  const bizCfg = await getBusinessConfig(db)
  const limit = bizCfg.publishLimit || {}
  const dailyLimit = limit.daily || 5
  const intervalMinutes = limit.intervalMinutes || 10
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayCount = await db
    .collection('events')
    .where({ createBy, createTime: _.gte(todayStart) })
    .count()
  if (todayCount.total >= dailyLimit) {
    return {
      success: false,
      error: 'RATE_LIMIT',
      message: `今日发布已达上限（${dailyLimit}个）`
    }
  }
  const intervalAgo = new Date(Date.now() - intervalMinutes * 60 * 1000)
  const lastCount = await db
    .collection('events')
    .where({ createBy, createTime: _.gte(intervalAgo) })
    .count()
  if (lastCount.total > 0) {
    return {
      success: false,
      error: 'RATE_LIMIT',
      message: `发布过于频繁，请${intervalMinutes}分钟后再试`
    }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(db, async t => {
    const r = await t.collection('events').add({
      data: {
        _openid: wxContext.OPENID,
        title: String(title).trim(),
        startTime,
        endTime,
        location,
        description,
        quota: quotaNum,
        category: category || '其他',
        registrations: 0,
        tags: tags || [],
        createBy,
        // ⭐ 发布审核：任何用户发布后均需管理员后台审核（通过后 +10 积分）
        reviewStatus: 'pending',
        reviewedAt: null,
        reviewedBy: '',
        settled: false,
        createTime: db.serverDate()
      }
    })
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
  const txnResult = await withRetry(db, async t => {
    const reg = await t
      .collection('registrations')
      .where({ eventId, userId, status: 'active' })
      .get()
    if (reg.data.length === 0)
      return {
        commit: false,
        result: { success: false, error: 'NOT_FOUND', message: '未找到报名记录' }
      }
    const regId = reg.data[0]._id
    await t
      .collection('registrations')
      .doc(regId)
      .update({ data: { status: 'cancelled' } })
    await t
      .collection('events')
      .doc(eventId)
      .update({ data: { registrations: _.inc(-1) } })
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
  const recentCount = await db
    .collection('registrations')
    .where({
      userId,
      createTime: _.gte(hourAgo)
    })
    .count()
  if (recentCount.total >= 10) {
    return { success: false, error: 'RATE_LIMIT', message: '报名过于频繁，请稍后再试' }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(db, async t => {
    const ev = (await t.collection('events').doc(eventId).get()).data
    if (!ev)
      return {
        commit: false,
        result: { success: false, error: 'NOT_FOUND', message: '活动不存在' }
      }
    // ⭐ 审核状态（方案B）：pending 可正常报名（发布即见），仅 rejected 不可报名
    if (ev.reviewStatus === 'rejected') {
      return {
        commit: false,
        result: {
          success: false,
          error: 'EVENT_NOT_APPROVED',
          message: '活动未通过审核，无法报名'
        }
      }
    }
    // ⭐ 活动已结束不可报名（服务端权威校验，防改包绕过前端禁用）
    if (ev.endTime) {
      const endTs = new Date(`${String(ev.endTime).replace(' ', 'T')}+08:00`).getTime()
      if (!isNaN(endTs) && endTs <= Date.now()) {
        return {
          commit: false,
          result: { success: false, error: 'EVENT_ENDED', message: '活动已结束，无法报名' }
        }
      }
    }
    if (ev.registrations >= ev.quota)
      return { commit: false, result: { success: false, error: 'FULL', message: '名额已满' } }
    const dup = await t
      .collection('registrations')
      .where({ eventId, userId, status: 'active' })
      .get()
    if (dup.data.length > 0)
      return { commit: false, result: { success: false, error: 'DUPLICATE', message: '已报名' } }
    await t.collection('registrations').add({
      data: {
        _openid: wxContext.OPENID,
        eventId,
        userId,
        checkedIn: false,
        status: 'active',
        createTime: db.serverDate()
      }
    })
    await t
      .collection('events')
      .doc(eventId)
      .update({ data: { registrations: _.inc(1) } })
    return { commit: true, result: { success: true } }
  })
  return txnResult
}

/**
 * 获取当前用户发布的活动（含审核状态，供「我的发布」页展示）
 */
async function handleGetMyEvents(event, wxContext) {
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) return { success: false, error: 'AUTH', message: '用户未找到' }
  const userId = currentUser.data[0]._id
  const { page = 1, pageSize = 20 } = event
  const safePageSize = Math.min(pageSize, 100)

  const query = db.collection('events').where({ createBy: userId }).orderBy('createTime', 'desc')
  const countRes = await query.count()
  const res = await query
    .skip((page - 1) * safePageSize)
    .limit(safePageSize)
    .get()
  return { success: true, data: res.data, total: countRes.total }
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

  const query = db
    .collection('registrations')
    .where({ userId, status: 'active' })
    .orderBy('createTime', 'desc')

  const countRes = await query.count()
  const skip = (page - 1) * safePageSize
  const res = await query.skip(skip).limit(safePageSize).get()

  // 获取对应活动信息
  const registrations = res.data || []
  const eventIds = [...new Set(registrations.map(r => r.eventId))]
  const events =
    eventIds.length > 0
      ? await db
          .collection('events')
          .where({ _id: _.in(eventIds) })
          .field({
            _id: true,
            title: true,
            startTime: true,
            endTime: true,
            location: true,
            category: true,
            reviewStatus: true // 供报名列表展示活动审核状态
          })
          .get()
      : { data: [] }
  const eventMap = {}
  for (const ev of events.data) {
    eventMap[ev._id] = ev
  }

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
  const { filter = {}, page = 1, pageSize = 20, callerRole } = event
  const safePageSize = Math.min(pageSize, 100)
  const conditions = []

  // ⭐ 审核过滤：普通用户仅看已通过的活动（兼容无 reviewStatus 的老数据）；管理后台看全部
  let isAdmin = false
  if (callerRole === 'admin') {
    try {
      const wxContext = cloud.getWXContext()
      const admin = await db
        .collection('users')
        .where({ _openid: wxContext.OPENID, role: 'admin' })
        .get()
      isAdmin = admin.data.length > 0
    } catch (e) {
      /* ignore */
    }
  }
  if (!isAdmin) {
    // ⭐ 方案B（发布即见）：仅排除 rejected，pending/approved 均展示（老数据无字段视为可见）
    conditions.push({ reviewStatus: _.neq('rejected') })
  }

  if (filter.category) {
    conditions.push({ category: filter.category })
  }
  if (filter.keyword) {
    // 性能防护：搜索词至少 2 字符，避免单字符正则全表扫描
    const keyword = String(filter.keyword).trim()
    if (keyword.length < 2) {
      return {
        success: true,
        data: [],
        total: 0,
        keywordTooShort: true
      }
    }
    conditions.push({ title: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' }) })
  }
  // 修复：服务端按时间状态筛选，避免客户端逐页过滤的性能问题
  if (filter.timeStatus) {
    const now = new Date()
    const pad = n => String(n).padStart(2, '0')
    const nowStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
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

  const res = await q
    .orderBy('createTime', 'desc')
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
  } catch (e) {
    /* ignore */
  }

  const [e, r, c, regCount] = await Promise.all([
    db.collection('events').doc(event.eventId).get(),
    // 修复：报名记录最多返回 500 条，避免大数据量性能问题（原 100 条对大型活动不完整）
    db
      .collection('registrations')
      .where({ eventId: event.eventId, status: _.neq('cancelled') })
      .limit(500)
      .get(),
    // 修复：评论支持分页，只返回最近 50 条
    db
      .collection('comments')
      .where({ eventId: event.eventId })
      .orderBy('createTime', 'desc')
      .limit(50)
      .get(),
    // 修复：返回真实报名总数（不受 limit 500 截断影响）
    db
      .collection('registrations')
      .where({ eventId: event.eventId, status: _.neq('cancelled') })
      .count()
  ])
  // 修复：脱敏 registrations 中的 userId，保护用户隐私
  // 同时标记 isCurrentUser，让前端知道当前用户是否已报名
  const registrations = (r.data || []).map(reg => {
    const isCurrentUser = currentUserId && reg.userId === currentUserId
    const maskedUserId = reg.userId ? `${reg.userId.substring(0, 4)}…` : ''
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
      registrationCount: regCount.total || 0,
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

  // 修复：评论频控 — 同一用户 1 分钟内最多 5 条评论，防止刷屏
  const minuteAgo = new Date(Date.now() - 60 * 1000)
  const recentComments = await db
    .collection('comments')
    .where({ userId, createTime: _.gte(minuteAgo) })
    .count()
  if (recentComments.total >= 5) {
    return { success: false, error: 'RATE_LIMIT', message: '评论过于频繁，请稍后再试' }
  }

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
  const res = await db
    .collection('comments')
    .where({ eventId: event.eventId })
    .orderBy('createTime', 'desc')
    .get()
  return { success: true, data: res.data }
}

/**
 * 活动结束统一发放参与者奖励（定时器每 5 分钟执行）
 * 规则：审核通过的活动结束后，给「仍有效报名」的参与者 +5 积分（type: event_reward）
 *      ——无需现场签到；发布者本人报名自己的活动不发（防自刷）
 * 防重复：registration.rewarded 标记 + withRetry 事务；活动标记 settled 后不再扫描
 * 说明：单条发放失败不阻塞其他参与者；活动结算标记在整批处理完成后写入（漏发可人工补）
 */
async function handleSettleRewards() {
  const bizCfg = await getBusinessConfig(db)
  const PARTICIPATE_POINTS = (bizCfg.points && bizCfg.points.participate) || 5
  const MAX_ROUNDS = 5
  let rewardedCount = 0
  let rounds = 0
  try {
    while (rounds < MAX_ROUNDS) {
      // 非拒绝状态（方案B：pending/approved 均可参与结算，审核只影响发布者 +10）且未结算且已结束的活动
      const ended = await db
        .collection('events')
        .where(
          _.and([
            { reviewStatus: _.neq('rejected') },
            { settled: _.neq(true) },
            { endTime: _.lt(nowStr()) }
          ])
        )
        .limit(50)
        .get()
      const batch = ended.data || []
      if (batch.length === 0) break

      for (const ev of batch) {
        // ⭐ 分批取报名者（每批 500，防 >500 人大活动漏发；安全上限 2000 防云函数超时）
        let skip = 0
        let batchRegs = []
        do {
          const regRes = await db
            .collection('registrations')
            .where({ eventId: ev._id, status: 'active' })
            .skip(skip)
            .limit(500)
            .get()
          batchRegs = regRes.data || []
          for (const reg of batchRegs) {
            // 排除发布者本人报名自己的活动（防自刷）
            if (ev.createBy && reg.userId === ev.createBy) continue
            try {
              const txnResult = await withRetry(db, async t => {
                const cur = await t.collection('registrations').doc(reg._id).get()
                if (!cur.data || cur.data.rewarded) return { commit: false, result: 'skip' }
                await t
                  .collection('registrations')
                  .doc(reg._id)
                  .update({ data: { rewarded: true, rewardedAt: db.serverDate() } })
                await t.collection('points_log').add({
                  data: {
                    _openid: reg._openid || '',
                    userId: reg.userId,
                    type: 'event_reward',
                    points: PARTICIPATE_POINTS,
                    desc: '活动参与奖励',
                    createTime: db.serverDate()
                  }
                })
                await t
                  .collection('users')
                  .doc(reg.userId)
                  .update({ data: { points: _.inc(PARTICIPATE_POINTS) } })
                return { commit: true, result: 'ok' }
              })
              if (txnResult === 'ok') rewardedCount++
            } catch (e) {
              /* 单条失败不影响其他参与者 */
            }
          }
          skip += batchRegs.length
          if (skip >= 2000) break
        } while (batchRegs.length === 500)
        // 整批处理完成后再标记活动已结算（下次轮次不再扫描）
        await db
          .collection('events')
          .doc(ev._id)
          .update({ data: { settled: true, settledAt: db.serverDate() } })
      }
      rounds++
      if (batch.length < 50) break
    }
    return { success: true, rewardedCount, rounds }
  } catch (err) {
    return { success: false, error: err.message }
  }
}
