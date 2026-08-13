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
    const admin = await db.collection('users').where({ _openid: wxContext.OPENID, role: 'admin' }).get()
    if (admin.data.length === 0) return { success: false, error: 'AUTH', message: '仅管理员可操作' }
    switch (action) {
      case 'adjustPoints': return handleAdjustPoints(event, wxContext)
      case 'unfreezeUser': return handleUnfreezeUser(event, wxContext)
      case 'deleteEvent': return handleDeleteEvent(event, wxContext)
      case 'checkInEvent': return handleCheckInEvent(event, wxContext)
      case 'updateFeedbackStatus': return handleUpdateFeedbackStatus(event)
      case 'updateEvent': return handleUpdateEvent(event)
      case 'getUsers': return handleGetUsers(event)
      case 'getBookings': return handleGetBookings(event)
      case 'getFeedbacks': return handleGetFeedbacks(event)
      case 'statistics': return handleStatistics()
      case 'sendMessage': return handleSendMessage(event, wxContext)
      // 公告管理（管理员）
      case 'createAnnouncement': return handleCreateAnnouncement(event, wxContext)
      case 'updateAnnouncement': return handleUpdateAnnouncement(event)
      case 'deleteAnnouncement': return handleDeleteAnnouncement(event)
      // 评论管理（管理员）
      case 'deleteComment': return handleDeleteComment(event)
      default: return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) { return { success: false, error: 'SYSTEM_ERROR', message: err.message } }
}

// ===== 密码工具：SHA256 替代 MD5 =====
function hashPassword(password) {
  return crypto.createHash('sha256').update(password + 'QwPo_Salt_2024').digest('hex')
}

// ===== 行为审计日志（安全硬编码密码从源码移除后的管理员操作追踪） =====
async function logAudit(wxContext, action, detail, targetId) {
  try {
    await db.collection('admin_audit_log').add({
      data: {
        _openid: wxContext.OPENID,
        action,
        detail: String(detail || '').substring(0, 500),
        targetId: targetId || '',
        createTime: db.serverDate()
      }
    })
  } catch (e) { /* 审计日志失败不影响主流程 */ }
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
    return { success: false, error: 'SYSTEM_ERROR', message: err.message }
  }
  return { success: false, error: 'UNKNOWN_ACTION' }
}

// ===== 公告管理（读取公开，无需权限） =====
async function handleAnnouncementRead(action, event) {
  if (action === 'getAnnouncements') {
    const res = await db.collection('announcements')
      .orderBy('isTop', 'desc')
      .orderBy('createTime', 'desc')
      .limit(50).get()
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
  const res = await db.collection('announcements').add({
    data: {
      ...event.data,
      _openid: wxContext.OPENID,
      createTime: db.serverDate()
    }
  })
  return { success: true, data: { _id: res._id } }
}

async function handleUpdateAnnouncement(event) {
  await db.collection('announcements').doc(event.id).update({ data: event.data })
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
  const res = await db.collection('feedbacks').add({
    data: {
      _openid: wxContext.OPENID,
      ...event.data,
      status: 'pending',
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
  if (points > 5000) {
    return { success: false, error: 'PARAM', message: '单次调整不能超过 5000 积分' }
  }
  if (points < -5000) {
    return { success: false, error: 'PARAM', message: '单次调整不能低于 -5000 积分' }
  }

  if (points > 0) {
    if (!event.password) {
      return { success: false, error: 'PASSWORD_REQUIRED', message: '请输入管理密码' }
    }
    const config = await db.collection('cafe_config').doc('cafe_admin_config').get()
    if (!config.data) {
      return { success: false, error: 'CONFIG_NOT_FOUND', message: '系统未配置管理密码，请联系开发者' }
    }
    // SHA256 密码校验
    const inputHash = hashPassword(event.password)
    if (inputHash !== config.data.rechargePassword) {
      return { success: false, error: 'WRONG_PASSWORD', message: '管理密码错误' }
    }
  }

  await db.collection('users').doc(event.userId).update({ data: { points: _.inc(points) } })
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
  await db.collection('users').doc(event.userId).update({ data: { status: 'active', frozenUntil: null } })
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

async function handleCheckInEvent(event, wxContext) {
  const { eventId, userId } = event

  // 查活动创建者是否为管理员：仅管理员发布的活动，签到才加积分
  let givePoints = false
  try {
    const eventDoc = await db.collection('events').doc(eventId).get()
    const eventData = eventDoc.data
    if (eventData && eventData.createBy) {
      const creator = await db.collection('users').doc(eventData.createBy).get()
      if (creator.data && creator.data.role === 'admin') {
        givePoints = true
      }
    }
  } catch (e) { /* 查询失败则默认不加分 */ }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(async (t) => {
    const reg = await t.collection('registrations').where({ eventId, userId, status: 'active' }).get()
    if (reg.data.length === 0) return { commit: false, result: { success: false, error: 'NOT_FOUND', message: '未找到报名记录' } }
    const regId = reg.data[0]._id
    await t.collection('registrations').doc(regId).update({ data: { checkedIn: true, status: 'checkedIn' } })
    if (givePoints) {
      await t.collection('points_log').add({ data: { _openid: wxContext.OPENID, userId, type: 'event_checkin', points: 0.5, desc: '活动签到', createTime: db.serverDate() } })
      await t.collection('users').doc(userId).update({ data: { points: _.inc(0.5) } })
    }
    return { commit: true, result: { success: true, message: '签到成功' } }
  })
  return txnResult
}

async function handleUpdateEvent(event) {
  await db.collection('events').doc(event.eventId).update({ data: event.data })
  return { success: true, message: '活动已更新' }
}

async function handleUpdateFeedbackStatus(event) {
  await db.collection('feedbacks').doc(event.feedbackId).update({ data: { status: event.status } })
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
      q = q.where(_.or([{ nickName: db.RegExp({ regexp: keyword, options: 'i' }) }]))
    }
  }
  const page = event.page || 1; const size = Math.min(event.pageSize || 100, 200)
  const res = await q.skip((page - 1) * size).limit(size).field({ _id: true, nickName: true, avatar: true, points: true, status: true, role: true, frozenUntil: true }).get()
  return { success: true, data: res.data }
}
async function handleGetBookings(event) {
  const conditions = []
  if (event.filterDate) conditions.push({ date: event.filterDate })
  if (event.filterStatus) conditions.push({ status: event.filterStatus })

  const page = event.page || 1; const size = Math.min(event.pageSize || 100, 200)
  const base = conditions.length > 0 ? db.collection('bookings').where(_.and(conditions)) : db.collection('bookings')
  const res = await base.orderBy('date', 'desc').orderBy('startTime', 'desc').skip((page - 1) * size).limit(size).field({ _id: true, roomId: true, roomName: true, date: true, startTime: true, endTime: true, purpose: true, userId: true, userName: true, status: true, checkInTime: true, createTime: true }).get()
  // 修复：返回总数，供前端分页
  let countQuery = db.collection('bookings')
  if (conditions.length > 0) countQuery = countQuery.where(_.and(conditions))
  const countRes = await countQuery.count()
  return { success: true, data: res.data, total: countRes.total }
}
async function handleGetFeedbacks(event) {
  const page = event.page || 1; const size = Math.min(event.pageSize || 100, 200)
  const res = await db.collection('feedbacks').orderBy('createTime', 'desc').skip((page - 1) * size).limit(size).get()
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
  const [a,b,c,d,e,f,g,h] = await Promise.all([
    db.collection('users').count(), db.collection('bookings').count(), db.collection('events').count(),
    db.collection('feedbacks').count(), db.collection('users').where({ status: 'frozen' }).count(),
    db.collection('bookings').where({ status: 'completed' }).count(), db.collection('bookings').where({ status: 'noshow' }).count(),
    db.collection('feedbacks').where({ status: 'pending' }).count()
  ])
  _statsCache = { totalUsers: a.total, totalBookings: b.total, totalEvents: c.total, totalFeedbacks: d.total, frozenUsers: e.total, completedBookings: f.total, noshowBookings: g.total, pendingFeedbacks: h.total }
  _statsCacheTime = now
  return { success: true, data: _statsCache }
}
async function handleSendMessage(event, wxContext) {
  const r = await cloud.openapi.subscribeMessage.send({ touser: event.openid, templateId: event.templateId, page: event.page || 'pages/index/index', data: event.data })
  return { success: true, result: r }
}