// time.js — 时间格式化、时段生成、冲突检测

/**
 * 生成时间槽列表（默认 07:00~23:00，每30分钟）
 * @param {number} startHour - 开始小时（默认7）
 * @param {number} endHour - 结束小时（默认23）
 * @param {number} step - 间隔分钟（默认30）
 * @returns {string[]} 时间字符串数组 ['09:00', '09:30', ...]
 */
function generateTimeSlots(startHour = 7, endHour = 23, step = 30) {
  const slots = []
  for (let h = startHour; h < endHour; h++) {
    for (let m = 0; m < 60; m += step) {
      slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
    }
  }
  return slots
}

/**
 * 格式化日期为 YYYY-MM-DD
 * @param {Date|string} date - 日期对象或字符串
 * @returns {string}
 */
function formatDate(date) {
  const d = new Date(date)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatTime(date) {
  const d = new Date(date)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function isExpired(dateStr) {
  return new Date(dateStr) < new Date()
}

function isOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart
}

/**
 * 构建时间槽状态（空闲/已预约）
 * 优化：bookings 按 startTime 排序后，用游标扫描代替 O(n×m) 的 find 查找
 * @param {Array} bookings - 预约列表 [{startTime, endTime, userName, roomId}]
 * @param {string[]} timeSlots - 时间槽列表 ['09:00', '09:30', ...]
 * @returns {Array<{time: string, status: string, userName: string, purpose: string}>}
 */
function buildTimeSlotStatus(bookings, timeSlots) {
  if (!bookings || bookings.length === 0) {
    return timeSlots.map(time => ({ time, status: 'free', userName: '', purpose: '' }))
  }
  // 按 startTime 排序，游标扫描
  const sorted = [...bookings].sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))
  let idx = 0
  return timeSlots.map(time => {
    // 跳过已结束的预约
    while (idx < sorted.length && sorted[idx].endTime && sorted[idx].endTime <= time) {
      idx++
    }
    const booked =
      idx < sorted.length && time >= sorted[idx].startTime && time < sorted[idx].endTime
        ? sorted[idx]
        : null
    return {
      time,
      status: booked ? 'booked' : 'free',
      userName: booked
        ? booked.userName && booked.userName !== 'undefined' && booked.userName !== 'null'
          ? booked.userName
          : ''
        : '',
      purpose: booked
        ? booked.purpose && booked.purpose !== 'undefined'
          ? booked.purpose
          : ''
        : ''
    }
  })
}

// 修复：格式化时间戳为友好字符串（处理 serverDate 对象）
function formatTimeDisplay(date) {
  if (!date) return ''
  try {
    const d = new Date(date)
    if (isNaN(d.getTime())) return String(date)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    const h = String(d.getHours()).padStart(2, '0')
    const min = String(d.getMinutes()).padStart(2, '0')
    return `${y}-${m}-${day} ${h}:${min}`
  } catch {
    return String(date)
  }
}

/**
 * 东八区（Asia/Shanghai）日期工具
 * 云函数统一 process.env.TZ='Asia/Shanghai'，前端“今天/明天/后天”必须用东八区墙钟，
 * 避免用户手机时区非东八区（如 UTC/美西）时与服务端偏差 1 天。
 */
function shanghaiDateStr(days) {
  const now = new Date()
  const sh = new Date(now.getTime() + 8 * 60 * 60 * 1000 + (days || 0) * 24 * 60 * 60 * 1000)
  const pad = n => String(n).padStart(2, '0')
  return `${sh.getUTCFullYear()}-${pad(sh.getUTCMonth() + 1)}-${pad(sh.getUTCDate())}`
}
function shanghaiTodayStr() {
  return shanghaiDateStr(0)
}

/**
 * 东八区 wall-clock 日期时间 → 绝对时间戳
 * 与服务端 process.env.TZ='Asia/Shanghai' 下 new Date(y,m,d,h,min) 的语义一致；
 * 前端在任意时区（含非东八区）构造预约开始时刻时均应使用本函数，避免差 1 天/1 小时。
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {string} timeStr - 'HH:mm'
 * @returns {number} 时间戳（毫秒），无效输入返回 NaN
 */
function shanghaiDateTimeToTs(dateStr, timeStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr))
  const t = /^(\d{2}):(\d{2})$/.exec(String(timeStr))
  if (!m || !t) return NaN
  const ts = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0)
  return ts - 8 * 60 * 60 * 1000 // UTC 减 8h = 东八区墙钟对应的绝对时刻
}

/**
 * 构建持续条数据（精确到分钟的连续色块，不依赖30分钟槽位）
 * @param {Array} bookings - 预约列表 [{startTime, endTime, userName, purpose}]
 * @param {number} slotWidth - 每个30分钟槽位的像素宽度（默认52）
 * @param {number} minutesPerSlot - 每槽分钟数（默认30）
 * @param {number} startHour - 运营起始小时（默认7）
 * @returns {Array<{left: number, width: number, userName: string, purpose: string, startTime: string, endTime: string}>}
 */
function buildBookingBars(bookings, slotWidth = 52, minutesPerSlot = 30, startHour = 7) {
  const startMinutes = startHour * 60
  return (bookings || []).map(b => {
    const [bH, bM] = (b.startTime || '00:00').split(':').map(Number)
    const [eH, eM] = (b.endTime || '00:00').split(':').map(Number)
    const bMins = bH * 60 + bM - startMinutes
    const eMins = eH * 60 + eM - startMinutes
    const left = (bMins / minutesPerSlot) * slotWidth
    const width = ((eMins - bMins) / minutesPerSlot) * slotWidth
    return {
      left,
      width: Math.max(width, 4), // 最小4px确保可见
      userName: b.userName && b.userName !== 'undefined' && b.userName !== 'null' ? b.userName : '',
      purpose: b.purpose || '',
      startTime: b.startTime,
      endTime: b.endTime
    }
  })
}

module.exports = {
  generateTimeSlots,
  formatDate,
  formatTime,
  formatTimeDisplay,
  shanghaiTodayStr,
  shanghaiDateStr,
  shanghaiDateTimeToTs,
  isExpired,
  isOverlap,
  buildTimeSlotStatus,
  buildBookingBars
}
