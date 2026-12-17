/**
 * cleanupService — 日志数据清理服务
 *
 * 定时清理以下集合的过期数据，防止无限增长拖慢查询：
 *   - error_logs        保留 30 天（错误日志，短期排查用）
 *   - audit_logs       保留 90 天（审计日志，中长期追溯）
 *   - points_log        保留 180 天（积分流水，含导出/追溯需求）
 *
 * 通过 config.json 的触发器每天 04:00 执行一次（定时器调用时 event 无 action）。
 */
process.env.TZ = 'Asia/Shanghai'
const cloud = require('wx-server-sdk')
cloud.init()
const db = cloud.database()
const _ = db.command

// 各集合保留天数
const RETENTION_DAYS = {
  error_logs: 30,
  audit_logs: 90,
  points_log: 180
}

const MAX_BATCH = 100 // 每批删除条数
const MAX_ROUNDS = 20 // 每集合最多处理批数（防止单次执行超时）

exports.main = async event => {
  if (event._warmup) return { success: true }

  const results = {}
  for (const [collection, days] of Object.entries(RETENTION_DAYS)) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    results[collection] = await cleanCollection(collection, cutoff)
  }
  return { success: true, cleaned: results }
}

/**
 * 分批清理单个集合的过期记录
 * 修复：先 count 判断是否达到清理阈值再逐批删除，避免无数据时浪费调用
 */
async function cleanCollection(collection, cutoff) {
  let removed = 0
  let rounds = 0
  try {
    // 先看是否有过期数据（避免记录很少时每轮都空查）
    const countRes = await db
      .collection(collection)
      .where({ createTime: _.lt(cutoff) })
      .count()
    if (!countRes.total) return { removed: 0, skipped: true }

    while (rounds < MAX_ROUNDS) {
      // 拉取一批过期记录（仅取 _id，减小传输）
      const res = await db
        .collection(collection)
        .where({ createTime: _.lt(cutoff) })
        .field({ _id: true })
        .limit(MAX_BATCH)
        .get()
      const batch = res.data || []
      if (batch.length === 0) break
      // 逐条删除（云数据库无批量 remove，只能按 doc 删）
      await Promise.all(
        batch.map(doc =>
          db
            .collection(collection)
            .doc(doc._id)
            .remove()
            .catch(() => {})
        )
      )
      removed += batch.length
      rounds++
      if (batch.length < MAX_BATCH) break
    }
    return { removed, rounds }
  } catch (err) {
    // 单个集合失败不影响其他集合
    console.error(`[cleanupService] ${collection} 清理失败:`, err.message)
    return { removed, error: err.message }
  }
}
