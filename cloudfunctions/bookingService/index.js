/**
 * bookingService - 合并云函数：预约服务
 * v5.1 修复：
 *   - 修复 IDOR：getMyBookings 强制使用当前登录用户，禁止查看他人预约
 *   - 隐私保护：getByDate 对非管理员脱敏预约用途（purpose）
 *   - 修复 skipNotify：未来日期预约通知不再被错误跳过
 *   - 修复爽约定时器 points_log 缺少 _openid
 *   - 修复事务重试机制，高并发场景下自动重试
 *   - 统一时区为 Asia/Shanghai，避免预约提醒/爽约标记偏差
 */
process.env.TZ = 'Asia/Shanghai'
const cloud = require('wx-server-sdk')
cloud.init()
const db = cloud.database()
const _ = db.command
const { withRetry, safeError, getBusinessConfig } = require('./_shared')

/**
 * 预约开始提醒模板ID（与 miniprogram/utils/config.js 的 BOOKING_REMINDER 保持一致）
 * 云函数与前端分别部署，无法共享模块，改这里时请同步更新 config.js
 */
const BOOKING_REMINDER_TEMPLATE_ID = 'n2Tq6cTP_Z6zwZVMzlMWrZHFyTwE8oA4U681cdI3tjE'

// ===== 预约时长阶梯（v2.6 已配置化：从数据库 config 集合读取，见 _shared.getBusinessConfig） =====
// 公式：maxDuration = min(maxDuration, baseDuration + floor(points / stepPoints) * stepMinutes)
// 默认：初始 2 小时，每 40 积分 +30 分钟，200 积分封顶 4 小时；管理员固定 physicalMax（8 小时）

/** 按用户积分与角色计算最大可预约时长（分钟） */
function getMaxDurationByPoints(points, role, tier) {
  const t = tier || {}
  if (role === 'admin') return t.physicalMax || 480
  const p = Math.max(0, Math.floor(points || 0))
  return Math.min(
    t.maxDuration || 240,
    (t.baseDuration || 120) + Math.floor(p / (t.stepPoints || 40)) * (t.stepMinutes || 30)
  )
}

// 日期/时间格式化辅助（与前端 time.js 保持一致）
function pad(n) {
  return String(n).padStart(2, '0')
}
function formatDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function formatTime(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

exports.main = async event => {
  if (event._warmup) return { success: true, _warmup: true }

  if (!event.action) {
    // 修复：定时器同时处理预约提醒 + 服务端爽约标记兜底（用户关闭小程序时前端无法触发）
    const [reminder, noShow] = await Promise.all([
      handleBookingReminder(),
      handleCheckAndMarkNoShowAll()
    ])
    return { ...reminder, noShow }
  }

  const wxContext = cloud.getWXContext()
  const { action } = event
  try {
    switch (action) {
      case 'create':
        return handleCreate(event, wxContext)
      case 'cancel':
        return handleCancel(event, wxContext)
      case 'checkIn':
        return handleCheckIn(event, wxContext)
      case 'getByDate':
        return handleGetByDate(event, wxContext)
      case 'getMyBookings':
        return handleGetMyBookings(event, wxContext)
      default:
        return { success: false, error: 'UNKNOWN_ACTION', message: '未知操作' }
    }
  } catch (err) {
    return safeError(err, '[bookingService]')
  }
}

async function handleCreate(event, wxContext) {
  const { roomId, date, startTime, endTime, purpose, userName } = event

  // 修复 IDOR：从 wxContext.OPENID 解析当前登录用户，禁止客户端伪造 userId
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id

  // 服务端参数校验
  if (!roomId || !date || !startTime || !endTime || !userId) {
    return { success: false, error: 'PARAM', message: '参数不完整' }
  }
  // 格式校验（防改包脏数据，前端 picker 已保证格式）
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { success: false, error: 'PARAM', message: '日期格式不正确' }
  }
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
    return { success: false, error: 'PARAM', message: '时间格式不正确' }
  }
  if (!purpose || !purpose.trim()) {
    return { success: false, error: 'PARAM', message: '请填写用途说明' }
  }
  if (purpose.trim().length > 200) {
    return { success: false, error: 'PARAM', message: '用途说明不能超过200字' }
  }
  if (startTime >= endTime) {
    return { success: false, error: 'PARAM', message: '结束时间必须晚于开始时间' }
  }
  if (startTime < '07:00' || endTime > '23:00') {
    return { success: false, error: 'PARAM', message: '预约时间必须在 07:00-23:00 之间' }
  }
  // 计算时长（分钟）
  const [sh, sm] = startTime.split(':').map(Number)
  const [eh, em] = endTime.split(':').map(Number)
  const duration = eh * 60 + em - (sh * 60 + sm)
  if (duration < 30) {
    return { success: false, error: 'PARAM', message: '预约时长至少 30 分钟' }
  }
  // ⭐ 阶梯时长上限：按用户积分计算（管理员保持物理上限；规则来自数据库 config，运营可自助调档）
  // 防篡改：服务端重新读取 users.points，客户端传参不可信
  const bizCfg = await getBusinessConfig(db)
  const maxDuration = getMaxDurationByPoints(
    currentUser.data[0].points || 0,
    currentUser.data[0].role || 'user',
    bizCfg.bookingTier
  )
  if (duration > maxDuration) {
    return {
      success: false,
      error: 'DURATION_LIMIT',
      message: `当前积分等级最多可预约 ${maxDuration / 60} 小时`
    }
  }

  // 禁止预约过去时间
  const now = new Date()
  const today = formatDate(now)
  if (date < today) {
    return { success: false, error: 'PARAM', message: '不能预约过去的时间' }
  }
  // ⭐ 禁止预约未来超过 3 天（与前端可约日期范围一致，防改包绕过前端限制）
  const maxDate = new Date()
  maxDate.setDate(maxDate.getDate() + 2)
  const maxDateStr = formatDate(maxDate)
  if (date > maxDateStr) {
    return { success: false, error: 'PARAM', message: '最多可预约未来3天内的时段' }
  }
  if (date === today) {
    const currentTime = formatTime(now)
    if (startTime <= currentTime) {
      return { success: false, error: 'PARAM', message: '不能预约当前时间之前' }
    }
  }

  // 修复：使用 withRetry 包装事务，高并发冲突时自动重试
  const txnResult = await withRetry(db, async t => {
    // 冲突检测仅检查 active 状态，排除已完成的预约
    const conflict = await t
      .collection('bookings')
      .where({
        roomId,
        date,
        status: 'active',
        startTime: _.lt(endTime),
        endTime: _.gt(startTime)
      })
      .count()
    if (conflict.total > 0)
      return {
        commit: false,
        result: { success: false, error: 'CONFLICT', message: '该时段已被预约' }
      }

    // 自动获取 roomName 并存储，确保订阅消息正确显示
    let roomName = ''
    try {
      const room = await t.collection('rooms').doc(roomId).get()
      roomName = room.data?.name || '活动室'
    } catch (e) {
      roomName = '活动室'
    }

    // 用预约实际日期构建 bookingDate，避免未来日期预约的 skipNotify 计算错误
    const now = new Date()
    const [sh, sm] = startTime.split(':').map(Number)
    const [bookY, bookM, bookD] = date.split('-').map(Number)
    const bookingDate = new Date(bookY, bookM - 1, bookD, sh, sm, 0, 0)
    const diffMinutes = (bookingDate - now) / 60000
    const skipNotify = diffMinutes <= 15

    await t.collection('bookings').add({
      data: {
        _openid: wxContext.OPENID,
        roomId,
        roomName,
        date,
        startTime,
        endTime,
        purpose,
        userId,
        userName,
        status: 'active',
        checkInTime: null,
        createTime: db.serverDate(),
        notified: skipNotify,
        notifiedTime: skipNotify ? db.serverDate() : null,
        // ⭐ 时长阶梯快照：记录下单时的积分与批准上限，便于审计/纠纷回溯（积分变动不回溯）
        tier: {
          points: currentUser.data[0].points || 0,
          maxDuration
        }
      }
    })
    return { commit: true, result: { success: true, roomName } }
  })
  return txnResult
}

async function handleCancel(event, wxContext) {
  const { bookingId } = event
  // 修复：从 wxContext.OPENID 解析当前登录用户，防止伪造 userId 越权取消
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  const callerId = currentUser.data.length ? currentUser.data[0]._id : null
  const isAdmin = currentUser.data.length > 0 && currentUser.data[0].role === 'admin'

  const txnResult = await withRetry(db, async t => {
    const book = (await t.collection('bookings').doc(bookingId).get()).data
    if (!book)
      return {
        commit: false,
        result: { success: false, error: 'NOT_FOUND', message: '预约不存在' }
      }
    // 仅本人或管理员可取消
    if (book.userId !== callerId && !isAdmin)
      return { commit: false, result: { success: false, error: 'AUTH', message: '无权取消' } }
    if (book.status !== 'active')
      return {
        commit: false,
        result: { success: false, error: 'INVALID_STATUS', message: '状态不允许取消' }
      }
    await t
      .collection('bookings')
      .doc(bookingId)
      .update({ data: { status: 'cancelled' } })
    return { commit: true, result: { success: true, message: '已取消' } }
  })
  return txnResult
}

async function handleCheckIn(event, wxContext) {
  const { bookingId } = event
  const bizCfg = await getBusinessConfig(db)
  const checkInPoints = (bizCfg.points && bizCfg.points.checkIn) || 5
  // 修复：从 wxContext.OPENID 解析当前登录用户，防止伪造 userId 代签刷积分
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  const callerId = currentUser.data.length ? currentUser.data[0]._id : null
  const isAdmin = currentUser.data.length > 0 && currentUser.data[0].role === 'admin'

  const txnResult = await withRetry(db, async t => {
    const book = (await t.collection('bookings').doc(bookingId).get()).data
    if (!book)
      return {
        commit: false,
        result: { success: false, error: 'NOT_FOUND', message: '预约不存在' }
      }
    if (book.status !== 'active')
      return {
        commit: false,
        result: { success: false, error: 'INVALID_STATUS', message: '状态不允许签到' }
      }
    // 仅本人或管理员可签到
    if (book.userId !== callerId && !isAdmin)
      return { commit: false, result: { success: false, error: 'AUTH', message: '无权签到该预约' } }

    // ⚠️ 签到时间窗口校验：预约开始时间前 10 分钟 ~ 后 30 分钟内可签到
    // 过早 → 提示未在规定范围内；超时 → 视为爽约（由爽约定时器标记 noshow）
    const nowTs = Date.now()
    const [cy, cm, cd] = (book.date || '').split('-').map(Number)
    const [ch, cmin] = (book.startTime || '').split(':').map(Number)
    const bookingStartTs = new Date(cy, cm - 1, cd, ch, cmin, 0, 0).getTime()
    const CHECKIN_EARLY_MS = 10 * 60 * 1000 // 可提前 10 分钟
    const CHECKIN_GRACE_MS = 30 * 60 * 1000 // 可迟到 30 分钟
    if (!bookingStartTs || isNaN(bookingStartTs)) {
      return {
        commit: false,
        result: { success: false, error: 'NO_TIME', message: '预约时间无效' }
      }
    }
    const diffMs = nowTs - bookingStartTs
    if (diffMs < -CHECKIN_EARLY_MS) {
      return {
        commit: false,
        result: { success: false, error: 'NOT_IN_WINDOW', message: '未在规定范围内打卡' }
      }
    }
    if (diffMs > CHECKIN_GRACE_MS) {
      return {
        commit: false,
        result: { success: false, error: 'CHECKIN_TIMEOUT', message: '已超过签到时限，视为爽约' }
      }
    }

    await t
      .collection('bookings')
      .doc(bookingId)
      .update({ data: { status: 'completed', checkInTime: db.serverDate() } })
    await t.collection('points_log').add({
      data: {
        _openid: wxContext.OPENID,
        userId: book.userId,
        type: 'booking',
        points: checkInPoints,
        desc: '签到',
        createTime: db.serverDate()
      }
    })
    await t
      .collection('users')
      .doc(book.userId)
      .update({ data: { points: _.inc(checkInPoints) } })
    return { commit: true, result: { success: true, message: '签到成功' } }
  })
  return txnResult
}

async function handleGetByDate(event, wxContext) {
  // 修复：支持分页（默认 100，上限 500），避免单日预约过多时截断
  const page = event.page || 1
  const pageSize = Math.min(event.pageSize || 100, 500)
  const base = db
    .collection('bookings')
    .where({ date: event.date, status: _.in(['active', 'completed']) })
  const res = await base
    .orderBy('startTime', 'asc')
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .get()
  const countRes = await base.count()

  // 隐私保护：非管理员用户看到的预约用途脱敏，userName 也脱敏（管理员可见完整）
  // 性能优化：普通用户路径不再额外查 users 集合判 admin；仅当客户端声称是管理员时才查库复核
  let isAdmin = false
  if (event.callerRole === 'admin' || event.isAdmin === true) {
    try {
      const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
      if (currentUser.data.length && currentUser.data[0].role === 'admin') isAdmin = true
    } catch (e) {
      /* ignore */
    }
  }

  const data = res.data.map(b => {
    if (!isAdmin) {
      // 修复：非管理员同时脱敏 purpose 和 userName，保护隐私
      return {
        ...b,
        purpose:
          b.purpose && b.purpose.length > 2 ? `${b.purpose.substring(0, 2)}…` : b.purpose || '',
        userName: b.userName && b.userName !== 'undefined' ? `${b.userName.substring(0, 1)}…` : ''
      }
    }
    return b
  })
  return { success: true, data, total: countRes.total }
}

async function handleGetMyBookings(event, wxContext) {
  // 修复 IDOR：强制使用当前登录用户的真实 userId，覆盖客户端传入
  const currentUser = await db.collection('users').where({ _openid: wxContext.OPENID }).get()
  if (!currentUser.data.length) {
    return { success: false, error: 'AUTH', message: '用户未找到' }
  }
  const userId = currentUser.data[0]._id
  const { page = 1, pageSize = 20 } = event
  const safePageSize = Math.min(pageSize, 100)
  const query = db
    .collection('bookings')
    .where({ userId })
    .orderBy('date', 'desc')
    .orderBy('startTime', 'desc')

  const skip = (page - 1) * safePageSize
  const countRes = await query.count()
  const res = await query.skip(skip).limit(safePageSize).get()
  return { success: true, data: res.data, total: countRes.total }
}

/**
 * 预约提醒定时器（每5分钟执行一次）
 * 修复：使用 BOOKING_REMINDER_TEMPLATE_ID 常量（与前端 config.js 同步）
 */
async function handleBookingReminder() {
  const now = new Date()
  const today = formatDate(now)
  const tomorrow = formatDate(new Date(now.getTime() + 24 * 60 * 60 * 1000))

  const start = new Date(now.getTime() + 5 * 60 * 1000)
  const end = new Date(now.getTime() + 15 * 60 * 1000)
  const startTime = formatTime(start)
  const endTime = formatTime(end)

  try {
    // 白天场景：查询今天在提醒窗口内的预约
    const dayBookings = await db
      .collection('bookings')
      .where({
        date: today,
        status: 'active',
        notified: _.neq(true),
        startTime: _.gte(startTime).and(_.lte(endTime))
      })
      .get()

    // 跨天场景：若提醒窗口已跨过 0 点（如 23:55 执行），还需检查次日 00:00~00:10 的预约
    let nextDayBookings = { data: [] }
    if (formatDate(start) !== today) {
      nextDayBookings = await db
        .collection('bookings')
        .where({
          date: tomorrow,
          status: 'active',
          notified: _.neq(true),
          startTime: _.gte(startTime).and(_.lte(endTime))
        })
        .get()
    }

    const bookings = { data: (dayBookings.data || []).concat(nextDayBookings.data || []) }

    let sentCount = 0
    for (const booking of bookings.data || []) {
      const user = await db.collection('users').doc(booking.userId).get()
      if (!user.data || !user.data._openid) continue
      try {
        await cloud.openapi.subscribeMessage.send({
          touser: user.data._openid,
          templateId: BOOKING_REMINDER_TEMPLATE_ID,
          page: 'pages/index/index',
          data: {
            date2: { value: `${booking.date} ${booking.startTime}-${booking.endTime}` },
            // 修复：thing 字段限 20 字符，超长会导致发送失败（errcode），先截断再发送
            thing1: {
              value: `「${booking.roomName || '活动室'}」${booking.purpose || '已预约'}`.substring(
                0,
                20
              )
            }
          }
        })
        await db
          .collection('bookings')
          .doc(booking._id)
          .update({
            data: { notified: true, notifiedTime: db.serverDate() }
          })
        sentCount++
      } catch (e) {
        /* 静默失败 */
      }
    }
    return {
      success: true,
      range: `${startTime}~${endTime}`,
      checked: bookings.data.length,
      sent: sentCount
    }
  } catch (err) {
    return { success: false, error: err.message }
  }
}

/**
 * 服务端爽约标记兜底（每5分钟定时器执行）
 * 修复：用户关闭小程序时无法触发前端 checkAndMarkNoShow，此函数保证爽约最终被标记
 * 使用事务防止并发重复扣分
 */
async function handleCheckAndMarkNoShowAll() {
  const now = new Date()
  const today = formatDate(now)
  const bizCfg = await getBusinessConfig(db)
  const noShowPoints = (bizCfg.points && bizCfg.points.noShow) || -5
  // 签到窗口为开始时间后 30 分钟，超时即视为爽约
  const cutoff = new Date(now.getTime() - 30 * 60 * 1000)
  const cutoffTime = formatTime(cutoff)

  let markedCount = 0
  let rounds = 0
  const MAX_ROUNDS = 5 // 最多处理 5 批（约 500 条），避免超过云函数 60s 超时

  try {
    while (rounds < MAX_ROUNDS) {
      // 查询所有已过期但仍 active 的预约：date<today 或 date=今天且 startTime+30min<=now
      const expired = await db
        .collection('bookings')
        .where(
          _.and([
            { status: 'active' },
            _.or([{ date: _.lt(today) }, { date: today, startTime: _.lte(cutoffTime) }])
          ])
        )
        .limit(100)
        .get()
      const batch = expired.data || []
      if (batch.length === 0) break

      for (const b of batch) {
        // 使用 withRetry 事务：确认状态仍是 active 才扣分，避免与前端的 checkAndMarkNoShow 并发重复扣分
        try {
          const txnResult = await withRetry(db, async t => {
            const current = await t.collection('bookings').doc(b._id).get()
            if (!current.data || current.data.status !== 'active') {
              return { commit: false, result: 'skip' }
            }
            await t
              .collection('bookings')
              .doc(b._id)
              .update({
                data: { status: 'noshow', noshowMarkedAt: db.serverDate() }
              })
            await t.collection('points_log').add({
              data: {
                _openid: b._openid || '',
                userId: b.userId,
                type: 'noshow',
                points: noShowPoints,
                desc: '预约未签到（系统自动标记）',
                createTime: db.serverDate()
              }
            })
            await t
              .collection('users')
              .doc(b.userId)
              .update({
                data: { points: _.inc(noShowPoints) }
              })
            return { commit: true, result: 'ok' }
          })
          if (txnResult === 'ok') markedCount++
        } catch (err) {
          // 单个事务失败不影响其他预约的处理
        }
      }
      rounds++
      if (batch.length < 100) break
    }
    return { success: true, markedCount, rounds }
  } catch (err) {
    return { success: false, error: err.message }
  }
}
