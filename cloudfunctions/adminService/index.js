/**
 * adminService - 合并云函数：管理服务
 * 包含：adminAction, getAdminData, statistics, sendMessage
 *       公告CRUD, 评论管理, 反馈管理
 * v3.2 修复：移除冗余的 cancelRegistration（已由 eventService 统一处理）
 */
process.env.TZ = 'Asia/Shanghai'
const cloud = require('wx-server-sdk')
const crypto = require('crypto')
cloud.init()
const db = cloud.database()
const _ = db.command
const { withRetry, safeError, escapeRegExp, getBusinessConfig } = require('./_shared')

exports.main = async event => {
  if (event._warmup) return { success: true, _warmup: true }
  const wxContext = cloud.getWXContext()
  const { action } = event
  try {
    // 公告/会议室读取操作（不需要管理员权限）
    if (action === 'getAnnouncements' || action === 'getAnnouncementById') {
      return handleAnnouncementRead(action, event)
    }
    if (action === 'getRooms' || action === 'getRoomById') {
      return handleRoomRead(action, event)
    }
    // 反馈提交（不需要管理员权限）
    if (action === 'submitFeedback') {
      return handleSubmitFeedback(event, wxContext)
    }
    // 所有其他操作均校验管理员身份
    const admin = await db
      .collection('users')
      .where({ _openid: wxContext.OPENID, role: 'admin' })
      .get()
    if (admin.data.length === 0) return { success: false, error: 'AUTH', message: '仅管理员可操作' }
    switch (action) {
      case 'adjustPoints':
        return handleAdjustPoints(event, wxContext)
      case 'unfreezeUser':
        return handleUnfreezeUser(event, wxContext)
      case 'deleteEvent':
        return handleDeleteEvent(event, wxContext)
      case 'checkInEvent':
        return handleCheckInEvent(event, wxContext)
      case 'updateFeedbackStatus':
        return handleUpdateFeedbackStatus(event)
      case 'updateEvent':
        return handleUpdateEvent(event)
      case 'reviewEvent':
        return handleReviewEvent(event, wxContext)
      case 'getUsers':
        return handleGetUsers(event)
      case 'getBookings':
        return handleGetBookings(event)
      case 'getFeedbacks':
        return handleGetFeedbacks(event)
      case 'statistics':
        return handleStatistics()
      case 'sendMessage':
        return handleSendMessage(event)
      // 公告管理（管理员）
      case 'createAnnouncement':
        return handleCreateAnnouncement(event, wxContext)
      case 'updateAnnouncement':
        return handleUpdateAnnouncement(event)
      case 'deleteAnnouncement':
        return handleDeleteAnnouncement(event)
      // 评论管理（管理员）
      case 'deleteComment':
        return handleDeleteComment(event)
      default:
        return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) {
    return safeError(err, '[adminService]')
  }
}

// ===== 密码工具：SHA256 替代 MD5 =====
function hashPassword(password) {
  return crypto.createHash('sha256').update(`${password}QwPo_Salt_2024`).digest('hex')
}

/**
 * 订阅消息模板 ID 白名单（与 miniprogram/utils/config.js 的 CONFIG.templates 保持同步）
 * 仅收录已配置的真实模板 ID；占位符（'模板ID_x'）不会通过校验。
 * 云函数独立部署，无法 require 前端配置，故此处维护常量副本。
 */
const SUBSCRIBE_TEMPLATE_WHITELIST = [
  'n2Tq6cTP_Z6zwZVMzlMWrZHFyTwE8oA4U681cdI3tjE' // BOOKING_REMINDER 预约开始提醒（真实模板）
]

/** 判断模板 ID 是否为未配置的占位符 */
function isPlaceholderTemplate(templateId) {
  return (
    !templateId || String(templateId).startsWith('模板ID') || String(templateId).includes('环境ID')
  )
}

// ===== 行为审计日志（安全硬编码密码从源码移除后的管理员操作追踪） =====
async function logAudit(wxContext, action, detail, targetId) {
  try {
    await db.collection('audit_logs').add({
      data: {
        _openid: wxContext.OPENID,
        action,
        detail: String(detail || '').substring(0, 500),
        targetId: targetId || '',
        createTime: db.serverDate()
      }
    })
  } catch (e) {
    /* 审计日志失败不影响主流程 */
  }
}

// ===== 会议室读取（公开，无需权限） =====
async function handleRoomRead(action, event) {
  try {
    if (action === 'getRooms') {
      const res = await db.collection('rooms').orderBy('sortOrder', 'asc').get()
      return { success: true, data: res.data }
    }
    if (action === 'getRoomById') {
      const res = await db.collection('rooms').doc(event.roomId).get()
      return { success: true, data: res.data || null }
    }
  } catch (err) {
    return safeError(err, '[adminService]')
  }
  return { success: false, error: 'UNKNOWN_ACTION' }
}

// ===== 公告管理（读取公开，无需权限） =====
async function handleAnnouncementRead(action, event) {
  if (action === 'getAnnouncements') {
    const res = await db
      .collection('announcements')
      .orderBy('isTop', 'desc')
      .orderBy('createTime', 'desc')
      .limit(50)
      .get()
    return { success: true, data: res.data }
  }
  if (action === 'getAnnouncementById') {
    const res = await db.collection('announcements').doc(event.id).get()
    return { success: true, data: res.data }
  }
  return { success: false, error: 'UNKNOWN_ACTION' }
}

// ===== 公告管理（管理员） =====
async function handleCreateAnnouncement(event, wxContext) {
  // ⭐ 服务端权威校验：非空 + 长度限制（防改包刷库）
  const raw = event.data || {}
  const title = String(raw.title || '').trim()
  const content = String(raw.content || '').trim()
  if (!title) return { success: false, error: 'PARAM', message: '公告标题不能为空' }
  if (title.length > 50) return { success: false, error: 'PARAM', message: '标题不能超过50字' }
  if (!content) return { success: false, error: 'PARAM', message: '公告内容不能为空' }
  if (content.length > 5000)
    return { success: false, error: 'PARAM', message: '内容不能超过5000字' }
  const res = await db.collection('announcements').add({
    data: {
      title,
      content,
      isTop: !!raw.isTop,
      _openid: wxContext.OPENID,
      createTime: db.serverDate()
    }
  })
  return { success: true, data: { _id: res._id } }
}

async function handleUpdateAnnouncement(event) {
  // ⭐ 服务端权威校验（与创建一致，仅校验传入的字段）
  const data = event.data || {}
  if (data.title !== undefined) {
    const title = String(data.title || '').trim()
    if (!title) return { success: false, error: 'PARAM', message: '公告标题不能为空' }
    if (title.length > 50) return { success: false, error: 'PARAM', message: '标题不能超过50字' }
    data.title = title
  }
  if (data.content !== undefined) {
    const content = String(data.content || '').trim()
    if (!content) return { success: false, error: 'PARAM', message: '公告内容不能为空' }
    if (content.length > 5000)
      return { success: false, error: 'PARAM', message: '内容不能超过5000字' }
    data.content = content
  }
  await db.collection('announcements').doc(event.id).update({ data })
  return { success: true, message: '已更新' }
}

async function handleDeleteAnnouncement(event) {
  await db.collection('announcements').doc(event.id).remove()
  return { success: true, message: '已删除' }
}

// ===== 评论管理 =====
async function handleDeleteComment(event) {
  await db.collection('comments').doc(event.commentId).remove()
  return { success: true, message: '评论已删除' }
}

// ===== 反馈提交（公开） =====
async function handleSubmitFeedback(event, wxContext) {
  // 安全加固：字段白名单 + 长度限制，防止绕过前端校验提交超大内容/伪造字段
  const data = event.data || {}
  const content = String(data.content || '')
    .trim()
    .substring(0, 2000)
  if (!content) return { success: false, error: 'PARAM', message: '反馈内容不能为空' }
  // ⭐ 频控：同一用户 5 分钟最多 1 条反馈，防刷库
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000)
  const recent = await db
    .collection('feedbacks')
    .where({ _openid: wxContext.OPENID, createTime: _.gte(fiveMinAgo) })
    .count()
  if (recent.total > 0) {
    return { success: false, error: 'RATE_LIMIT', message: '反馈提交过于频繁，请稍后再试' }
  }
  const validTypes = ['suggestion', 'bug', 'complaint', 'other']
  const type = validTypes.includes(data.type) ? data.type : 'suggestion'
  const res = await db.collection('feedbacks').add({
    data: {
      _openid: wxContext.OPENID,
      type,
      content,
      contact: String(data.contact || '').substring(0, 100),
      status: 'pending', // 强制初始状态，防止客户端伪造
      reply: '',
      createTime: db.serverDate()
    }
  })
  return { success: true, data: { _id: res._id } }
}

// ===== 积分调整（密码校验用 SHA256，含金额上下限保护） =====
async function handleAdjustPoints(event, wxContext) {
  // 校验积分值范围
  const points = parseInt(event.points) || 0
  if (points === 0) {
    return { success: false, error: 'PARAM', message: '积分值不能为0' }
  }
  if (Math.abs(points) > 5000) {
    return { success: false, error: 'PARAM', message: '单次调整不能超过 5000 积分' }
  }

  // 修复：加分与扣分统一校验管理密码（防止误操作/被盗 admin 账号任意改分）
  if (!event.password) {
    return { success: false, error: 'PASSWORD_REQUIRED', message: '请输入管理密码' }
  }
  const config = await db.collection('cafe_config').doc('cafe_admin_config').get()
  if (!config.data) {
    return {
      success: false,
      error: 'CONFIG_NOT_FOUND',
      message: '系统未配置管理密码，请联系开发者'
    }
  }
  // SHA256 密码校验
  const inputHash = hashPassword(event.password)
  if (inputHash !== config.data.rechargePassword) {
    return { success: false, error: 'WRONG_PASSWORD', message: '管理密码错误' }
  }

  await db
    .collection('users')
    .doc(event.userId)
    .update({ data: { points: _.inc(points) } })
  await db.collection('points_log').add({
    data: {
      _openid: wxContext.OPENID,
      userId: event.userId,
      type: points > 0 ? 'recharge' : 'adjust',
      points: points,
      desc: event.reason || (points > 0 ? '线下充值' : '管理员调整'),
      operatorId: event.operatorId || '',
      createTime: db.serverDate()
    }
  })
  await logAudit(wxContext, 'adjustPoints', `调整用户 ${event.userId} 积分 ${points}`, event.userId)
  return { success: true, message: '积分已调整' }
}

async function handleUnfreezeUser(event, wxContext) {
  await db
    .collection('users')
    .doc(event.userId)
    .update({ data: { status: 'active', frozenUntil: null } })
  await logAudit(wxContext, 'unfreezeUser', `解冻用户 ${event.userId}`, event.userId)
  return { success: true, message: '用户已解冻' }
}
async function handleDeleteEvent(event, wxContext) {
  await db.collection('events').doc(event.eventId).remove()
  const regs = await db.collection('registrations').where({ eventId: event.eventId }).get()
  await Promise.all(regs.data.map(r => db.collection('registrations').doc(r._id).remove()))
  const cmts = await db.collection('comments').where({ eventId: event.eventId }).get()
  await Promise.all(cmts.data.map(c => db.collection('comments').doc(c._id).remove()))
  await logAudit(wxContext, 'deleteEvent', `删除活动 ${event.eventId}`, event.eventId)
  return { success: true, message: '已删除' }
}

async function handleCheckInEvent(event) {
  const { eventId, userId } = event

  // ⭐ 参与者奖励已改为「活动结束统一发放 +5」（eventService.settleRewards），
  // 现场签到仅保留验票标记（checkedIn），不再加分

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
      .update({ data: { checkedIn: true, status: 'checkedIn' } })
    return { commit: true, result: { success: true, message: '签到成功' } }
  })
  return txnResult
}

/**
 * 活动发布审核（管理员）
 * - approve：标记已通过，发布者 +10 积分（事务，防重复发放）
 * - reject：标记已拒绝，不加分（活动保留，用户端不可见不可报名）
 */
async function handleReviewEvent(event, wxContext) {
  const { eventId, reviewAction } = event
  if (!eventId || !['approve', 'reject'].includes(reviewAction)) {
    return { success: false, error: 'PARAM', message: '参数错误' }
  }
  // 审核通过奖励（规则来自数据库 config，默认 +10）
  const bizCfg = await getBusinessConfig(db)
  const publishPoints = (bizCfg.points && bizCfg.points.publish) || 10

  const txnResult = await withRetry(db, async t => {
    const ev = (await t.collection('events').doc(eventId).get()).data
    if (!ev)
      return {
        commit: false,
        result: { success: false, error: 'NOT_FOUND', message: '活动不存在' }
      }
    // 防重复审核（防止并发重复发放 +10 积分）
    if (ev.reviewStatus === 'approved' || ev.reviewStatus === 'rejected') {
      return {
        commit: false,
        result: { success: false, error: 'ALREADY_REVIEWED', message: '该活动已审核' }
      }
    }

    if (reviewAction === 'approve' && ev.createBy) {
      // 发布者奖励（审核通过后到账，数值来自 config）
      await t
        .collection('users')
        .doc(ev.createBy)
        .update({ data: { points: _.inc(publishPoints) } })
      await t.collection('points_log').add({
        data: {
          _openid: wxContext.OPENID,
          userId: ev.createBy,
          type: 'publish',
          points: publishPoints,
          desc: '活动审核通过奖励',
          createTime: db.serverDate()
        }
      })
    }

    await t
      .collection('events')
      .doc(eventId)
      .update({
        data: {
          reviewStatus: reviewAction,
          reviewedAt: db.serverDate(),
          reviewedBy: wxContext.OPENID
        }
      })
    return {
      commit: true,
      result: {
        success: true,
        message: reviewAction === 'approve' ? '已通过，发布者 +10 积分' : '已拒绝',
        action: reviewAction
      }
    }
  })

  // 审计留痕（事务外，尽力而为）
  if (txnResult && txnResult.success) {
    await logAudit(
      wxContext,
      reviewAction === 'approve' ? 'approveEvent' : 'rejectEvent',
      `审核${reviewAction === 'approve' ? '通过' : '拒绝'}活动 ${eventId}`,
      eventId
    )
  }
  return txnResult
}

async function handleUpdateEvent(event) {
  // ⭐ 字段白名单：仅允许编辑展示/报名类字段，禁止篡改 createBy/reviewStatus/registrations/settled 等
  const ALLOWED = [
    'title',
    'startTime',
    'endTime',
    'location',
    'description',
    'quota',
    'category',
    'tags'
  ]
  const raw = event.data || {}
  const updateData = {}
  for (const key of Object.keys(raw)) {
    if (ALLOWED.includes(key)) updateData[key] = raw[key]
  }
  if (Object.keys(updateData).length === 0) {
    return { success: false, error: 'PARAM', message: '没有可更新的字段' }
  }
  await db.collection('events').doc(event.eventId).update({ data: updateData })
  return { success: true, message: '活动已更新' }
}

async function handleUpdateFeedbackStatus(event) {
  // ⭐ 状态白名单：仅允许 pending/resolved，防止客户端写入任意状态值
  if (!['pending', 'resolved'].includes(event.status)) {
    return { success: false, error: 'PARAM', message: '状态不合法' }
  }
  await db
    .collection('feedbacks')
    .doc(event.feedbackId)
    .update({ data: { status: event.status } })
  return { success: true, message: '状态已更新' }
}
async function handleGetUsers(event) {
  let q = db.collection('users')
  if (event.keyword) {
    // 修复：同时支持昵称和手机号搜索
    const keyword = event.keyword
    const isPhoneSearch = /^1[3-9]\d{9}$/.test(keyword)
    if (isPhoneSearch) {
      q = q.where({ phone: keyword })
    } else {
      // 安全加固：转义正则特殊字符，防止用户输入 .* [ ] 等引发异常匹配
      q = q.where(_.or([{ nickName: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' }) }]))
    }
  }
  const page = event.page || 1
  const size = Math.min(event.pageSize || 100, 200)
  const res = await q
    .skip((page - 1) * size)
    .limit(size)
    .field({
      _id: true,
      nickName: true,
      avatar: true,
      points: true,
      status: true,
      role: true,
      frozenUntil: true
    })
    .get()
  return { success: true, data: res.data }
}
async function handleGetBookings(event) {
  const conditions = []
  if (event.filterDate) conditions.push({ date: event.filterDate })
  if (event.filterStatus) conditions.push({ status: event.filterStatus })

  const page = event.page || 1
  const size = Math.min(event.pageSize || 100, 200)
  const base =
    conditions.length > 0
      ? db.collection('bookings').where(_.and(conditions))
      : db.collection('bookings')
  const res = await base
    .orderBy('date', 'desc')
    .orderBy('startTime', 'desc')
    .skip((page - 1) * size)
    .limit(size)
    .field({
      _id: true,
      roomId: true,
      roomName: true,
      date: true,
      startTime: true,
      endTime: true,
      purpose: true,
      userId: true,
      userName: true,
      status: true,
      checkInTime: true,
      createTime: true
    })
    .get()
  // 修复：返回总数，供前端分页
  let countQuery = db.collection('bookings')
  if (conditions.length > 0) countQuery = countQuery.where(_.and(conditions))
  const countRes = await countQuery.count()
  return { success: true, data: res.data, total: countRes.total }
}
async function handleGetFeedbacks(event) {
  const page = event.page || 1
  const size = Math.min(event.pageSize || 100, 200)
  const res = await db
    .collection('feedbacks')
    .orderBy('createTime', 'desc')
    .skip((page - 1) * size)
    .limit(size)
    .get()
  return { success: true, data: res.data }
}
// 统计结果内存缓存（TTL 60s，云函数温容器内生效）
let _statsCache = null
let _statsCacheTime = 0
const STATS_CACHE_TTL = 60 * 1000

async function handleStatistics() {
  const now = Date.now()
  if (_statsCache && now - _statsCacheTime < STATS_CACHE_TTL) {
    return { success: true, data: _statsCache, fromCache: true }
  }
  const [a, b, c, d, e, f, g, h] = await Promise.all([
    db.collection('users').count(),
    db.collection('bookings').count(),
    db.collection('events').count(),
    db.collection('feedbacks').count(),
    db.collection('users').where({ status: 'frozen' }).count(),
    db.collection('bookings').where({ status: 'completed' }).count(),
    db.collection('bookings').where({ status: 'noshow' }).count(),
    db.collection('feedbacks').where({ status: 'pending' }).count()
  ])
  // 活动室数量（rooms 集合缺失时计 0，不应阻塞整个统计）
  let roomCount = 0
  try {
    roomCount = (await db.collection('rooms').count()).total
  } catch (err) {
    roomCount = 0
  }
  _statsCache = {
    totalUsers: a.total,
    totalBookings: b.total,
    totalEvents: c.total,
    totalFeedbacks: d.total,
    frozenUsers: e.total,
    completedBookings: f.total,
    noshowBookings: g.total,
    pendingFeedbacks: h.total,
    roomCount
  }
  _statsCacheTime = now
  return { success: true, data: _statsCache }
}
async function handleSendMessage(event) {
  const { openid, templateId, page, data } = event
  // 安全加固：仅允许发送白名单内的真实模板，拒绝占位符/任意模板 ID
  if (isPlaceholderTemplate(templateId) || !SUBSCRIBE_TEMPLATE_WHITELIST.includes(templateId)) {
    return { success: false, error: 'INVALID_TEMPLATE', message: '模板ID未配置或不在白名单内' }
  }
  if (!openid) {
    return { success: false, error: 'PARAM', message: '缺少接收用户 openid' }
  }
  if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
    return { success: false, error: 'PARAM', message: '订阅消息内容不能为空' }
  }
  const r = await cloud.openapi.subscribeMessage.send({
    touser: openid,
    templateId,
    page: page || 'pages/index/index',
    data
  })
  return { success: true, result: r }
}
