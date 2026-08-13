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
    const booked = idx < sorted.length && time >= sorted[idx].startTime && time < sorted[idx].endTime
      ? sorted[idx]
      : null
    return {
      time,
      status: booked ? 'booked' : 'free',
      userName: booked ? (booked.userName && booked.userName !== 'undefined' && booked.userName !== 'null' ? booked.userName : '') : '',
      purpose: booked ? (booked.purpose && booked.purpose !== 'undefined' ? booked.purpose : '') : ''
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
  } catch { return String(date) }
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

module.exports = { generateTimeSlots, formatDate, formatTime, formatTimeDisplay, isExpired, isOverlap, buildTimeSlotStatus, buildBookingBars }