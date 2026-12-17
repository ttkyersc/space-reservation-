// announcementModal.js — 公告弹窗判定（每账户一天一次，同天新公告可再弹）
// 规则（B2 新公告可再弹）：
//   - 无公告 → 不弹
//   - 今天未弹过 → 弹最新（置顶优先）公告
//   - 今天弹过但公告 id 变化（运营发了新公告）→ 再弹一次新公告
//   - 今天弹过且是同一公告 → 不弹
const { getCache, setCache } = require('./cache')
const { shanghaiTodayStr } = require('./time')

const MODAL_CACHE_KEY = 'announceModal'

/**
 * 判定是否应弹公告弹窗
 * @param {Array} announcements - 公告列表（已按置顶→最新排序，取 data[0]）
 * @param {Object} [record] - 本地记录 {date, id}（可注入便于单元测试；缺省读缓存）
 * @returns {Object|null} { id, title, content } 或 null（不弹）
 */
function shouldShow(announcements, record) {
  if (!announcements || !announcements.length) return null
  const target = announcements[0]
  const today = shanghaiTodayStr()
  let rec = record
  if (!rec) {
    try {
      rec = getCache(MODAL_CACHE_KEY) || {}
    } catch (e) {
      rec = {}
    }
  }
  // 今天弹过同一条公告 → 不弹；其他情况（未弹过 / 同天新公告 / 跨天）→ 弹
  if (rec && rec.date === today && rec.id === target._id) return null
  return {
    id: target._id,
    title: target.title || '社区公告',
    content: target.content || ''
  }
}

/** 记录本次已弹（写入今天日期 + 公告 id） */
function markShown(id) {
  try {
    setCache(MODAL_CACHE_KEY, { date: shanghaiTodayStr(), id: id || '' })
  } catch (e) {
    /* 写入失败不影响主流程 */
  }
}

module.exports = { shouldShow, markShown, MODAL_CACHE_KEY }
