// checkinPrompt.js — 首页快捷签到弹窗判定（可签到预约筛选 + 当天提示记录）
const { getCache, setCache } = require('./cache')
const { shanghaiTodayStr, shanghaiDateTimeToTs } = require('./time')
const { CONFIG } = require('./config')

const PROMPT_CACHE_KEY = 'checkinPrompt'

// 统一从 config.js 读取签到窗口（与 bookingService/booking 页面保持一致，单一数据源）
const EARLY_MS = ((CONFIG.rules && CONFIG.rules.checkinEarlyMinutes) || 10) * 60 * 1000
const GRACE_MS = ((CONFIG.rules && CONFIG.rules.checkinGraceMinutes) || 30) * 60 * 1000

/**
 * 从我的预约中找出当前可签到的预约
 * 窗口与服务端一致：预约开始前 10 分钟 ~ 后 30 分钟（diff = now - startTs）
 * @param {Array} bookings - getMyBookings 返回的预约列表
 * @param {Date} [now] - 可注入当前时间（便于单元测试）
 * @returns {Object|null} 可签到预约（取最早开始的一条）或 null
 */
function findCheckinable(bookings, now) {
  if (!bookings || !bookings.length) return null
  const t = now || new Date()
  const today = shanghaiTodayStr()
  const list = bookings
    .filter(b => b.status === 'active' && b.date === today && b.startTime && b.endTime)
    .map(b => {
      // 东八区 wall-clock 构造，避免非东八区设备时区偏差
      const startTs = shanghaiDateTimeToTs(b.date, b.startTime)
      return { ...b, _startTs: startTs }
    })
    .filter(b => !isNaN(b._startTs))
    .filter(b => {
      const diffMs = t.getTime() - b._startTs
      // 可提前 / 可迟到（与 bookingService 窗口一致，数值来自 config.js rules）
      return diffMs >= -EARLY_MS && diffMs <= GRACE_MS
    })
    .sort((a, b) => a._startTs - b._startTs)
  return list.length ? list[0] : null
}

/** 今天是否已提示过该预约（避免每次回首页重复弹） */
function wasPrompted(bookingId) {
  try {
    const rec = getCache(PROMPT_CACHE_KEY) || {}
    const ids = rec && rec.date === shanghaiTodayStr() && Array.isArray(rec.ids) ? rec.ids : []
    return ids.indexOf(bookingId) !== -1
  } catch (e) {
    return false
  }
}

/** 记录今天已提示过该预约 */
function markPrompted(bookingId) {
  try {
    const rec = getCache(PROMPT_CACHE_KEY) || {}
    const ids = rec && rec.date === shanghaiTodayStr() && Array.isArray(rec.ids) ? rec.ids : []
    if (ids.indexOf(bookingId) === -1) ids.push(bookingId)
    setCache(PROMPT_CACHE_KEY, { date: shanghaiTodayStr(), ids })
  } catch (e) {
    /* 写入失败不影响主流程 */
  }
}

module.exports = { findCheckinable, wasPrompted, markPrompted, PROMPT_CACHE_KEY }
