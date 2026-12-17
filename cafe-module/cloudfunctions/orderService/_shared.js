/**
 * cloudfunctions/common/index.js — 云函数公共模块（唯一来源）
 *
 * 微信云开发每个云函数独立部署，无法直接 require 兄弟目录。
 * 因此本文件由 scripts/sync-common.js 复制为每个云函数目录下的 _shared.js，
 * 修改此处后运行 `npm run sync:common` 即可同步全部云函数。
 *
 * 包含：
 *   - withRetry   事务重试包装器（自动重试冲突事务）
 *   - safeError   统一异常出口（日志记录真实错误，返回通用文案，避免泄露内部细节）
 *   - escapeRegExp 正则特殊字符转义
 *   - getBusinessConfig 业务规则配置中心（数据库 config 集合，带 60s 缓存与默认回退）
 */

/**
 * 事务重试包装器：自动重试冲突事务，最多重试 3 次
 * @param {Function} txnFn - 事务回调，接收 t 参数：
 *   返回 { commit: true, result } 则提交事务
 *   返回 { commit: false, result } 则回滚事务（业务校验失败，不重试）
 *   抛出非冲突异常则回滚并抛出
 * @returns {Promise<any>} result
 */
async function withRetry(db, txnFn) {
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
      // 仅事务冲突时重试，其他错误直接抛出
      if (isConflictError(err) && attempt < MAX_RETRIES - 1) {
        continue
      }
      throw err
    }
  }
  throw lastError
}

/** 判断是否为事务冲突类错误（需重试） */
function isConflictError(err) {
  if (!err) return false
  return Boolean(
    (err.message &&
      (err.message.toLowerCase().includes('conflict') ||
        err.message.toLowerCase().includes('transaction') ||
        err.message.toLowerCase().includes('lock') ||
        err.message.toLowerCase().includes('retry'))) ||
    String(err.code || '')
      .toLowerCase()
      .includes('conflict') ||
    String(err.name).toLowerCase().includes('transaction')
  )
}

/**
 * 统一异常出口：服务端记录真实错误，客户端只拿到通用文案（安全脱敏）
 * @param {Error} err - 原始错误
 * @param {string} logPrefix - 日志前缀，如 '[bookingService]'
 * @returns {{success: false, error: string, message: string}}
 */
function safeError(err, logPrefix = '') {
  console.error(logPrefix, err && err.message ? err.message : err)
  return { success: false, error: 'SYSTEM_ERROR', message: '系统繁忙，请稍后再试' }
}

/** 转义正则特殊字符，防止用户输入被当作正则表达式引擎处理（ReDoS/异常匹配） */
function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// ===== 业务规则配置中心（v2.6 配置化） =====
// 从数据库 `config` 集合（文档 _id: 'business_rules'）读取业务参数，
// 运营可自助调档（改数据库即生效，无需改代码重新部署）；未配置时使用下方默认值回退。
// ⚠️ 默认值与 miniprogram/utils/config.js 的 rules 注释保持一致的兜底，
//    云端配置优先级高于默认值。
const DEFAULT_BUSINESS_CONFIG = {
  // 预约时长阶梯（分钟）
  bookingTier: {
    baseDuration: 120, // 初始最长 2 小时
    stepMinutes: 30, // 每档 +30 分钟
    stepPoints: 40, // 每 40 积分升一档
    maxDuration: 240, // 封顶 4 小时
    physicalMax: 480, // 管理员物理上限 8 小时
    defaultDuration: 60, // 表单默认 1 小时
    minDuration: 30 // 最短 30 分钟
  },
  // 积分规则
  points: {
    checkIn: 5, // 预约签到
    noShow: -5, // 预约爽约
    invite: 1, // 邀请好友
    publish: 10, // 活动审核通过奖励
    participate: 5 // 活动参与奖励（结束统一发放）
  },
  // 发布活动限流（防刷屏霸榜）
  publishLimit: {
    daily: 5, // 每日最多
    intervalMinutes: 10 // 发布间隔（分钟）
  }
}

let _bizConfigCache = null
let _bizConfigTime = 0
const BIZ_CONFIG_TTL = 60 * 1000 // 60s 缓存，避免每次请求查库

/**
 * 获取业务规则配置（60s 内存缓存；数据库缺失时回退默认值）
 * @param {Object} db - 云数据库实例
 * @returns {Promise<Object>} 合并后的配置对象
 */
async function getBusinessConfig(db) {
  const now = Date.now()
  if (_bizConfigCache && now - _bizConfigTime < BIZ_CONFIG_TTL) {
    return _bizConfigCache
  }
  let cfg = {}
  try {
    const res = await db.collection('config').doc('business_rules').get()
    if (res.data) cfg = res.data
  } catch (e) {
    /* 集合/文档不存在时使用默认值 */
  }
  const merged = {
    bookingTier: { ...DEFAULT_BUSINESS_CONFIG.bookingTier, ...(cfg.bookingTier || {}) },
    points: { ...DEFAULT_BUSINESS_CONFIG.points, ...(cfg.points || {}) },
    publishLimit: { ...DEFAULT_BUSINESS_CONFIG.publishLimit, ...(cfg.publishLimit || {}) }
  }
  _bizConfigCache = merged
  _bizConfigTime = now
  return merged
}

module.exports = { withRetry, safeError, escapeRegExp, getBusinessConfig, DEFAULT_BUSINESS_CONFIG }
