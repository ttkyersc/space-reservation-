/**
 * config.js — 青年社区统一配置
 * 所有环境变量、常量、模板ID集中管理
 */

const CONFIG = {
  // ===== 环境配置 =====
  // ⚠️ 重要：部署到生产环境前，请替换以下配置
  env: {
    // 云开发环境 ID
    development: 'YOUR_ENV_ID',
    // ⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️
    // 部署前必须替换为真实的云开发生产环境ID！
    // 当前为占位符，切换 current='production' 将导致 getEnvId() 抛出错误
    // ⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️⚠️
    production: 'prod-环境ID',
    // 当前使用的环境（上线前改为 'production'）
    current: 'development'
  },

  // ===== 云函数预热 =====
  prewarm: {
    cloudFunctions: ['bookingService', 'userService', 'orderService']
  },

  // ===== 缓存策略 =====
  cache: {
    prefix: 'youth_cache_',
    ttl: {
      userInfo: 2 * 60 * 60 * 1000,       // 2h
      rooms: 24 * 60 * 60 * 1000,          // 24h
      announcements: 60 * 60 * 1000,       // 1h
      events: 30 * 60 * 1000,              // 30min
      guideShown: -1,                       // 永久
      themePreference: -1                   // 永久
    }
  },

  // ===== 全局内存缓存 TTL（单一数据源，app.js initCache 读取此配置） =====
  memoryCache: {
    rooms: 24 * 60 * 60 * 1000,          // 24h，几乎不变
    bookings: 30 * 1000,                  // 30s，按日期索引
    events: 10 * 60 * 1000,              // 10min
    announcements: 30 * 60 * 1000,       // 30min
    coffee_products: 10 * 60 * 1000      // 10min，咖啡菜单
  },

  // ===== 订阅消息模板ID =====
  // ⚠️ 在微信公众平台 -> 功能 -> 订阅消息 中申请，替换为真实模板ID
  templates: {
    BOOKING_SUCCESS: '模板ID_1',    // ⚠️ 预约成功通知
    EVENT_REMINDER: '模板ID_2',     // ⚠️ 活动提醒通知
    BOOKING_CANCEL: '模板ID_3',     // ⚠️ 预约取消通知
    PENALTY_NOTICE: '模板ID_4',     // ⚠️ 爽约提醒通知
    ANNOUNCEMENT: '模板ID_5',       // ⚠️ 公告通知
    BOOKING_REMINDER: 'n2Tq6cTP_Z6zwZVMzlMWrZHFyTwE8oA4U681cdI3tjE',    // 预约开始提醒（提前10分钟，定时器触发，与 bookingService 常量同步）
    ORDER_NEW: '模板ID_6'         // ⚠️ 新订单通知（咖啡），部署前替换为真实模板ID
  },

  // ===== 业务规则 =====
  rules: {
    bookingMinDuration: 30,      // 最短预约时长（分钟）
    bookingMaxDuration: 480,     // 最长预约时长（分钟）
    bookingStartHour: 7,         // 可预约开始时间
    bookingEndHour: 23,          // 可预约结束时间
    pointsCheckIn: 0.5,          // 签到积分（实际值在云函数硬编码，修改请到 bookingService/adminService）
    checkinEarlyMinutes: 10,     // 签到可提前分钟数（预约开始前）
    checkinGraceMinutes: 30,     // 签到可迟到分钟数（预约开始后），超时视为爽约
    pointsPublish: 0.5,           // 发布活动积分（实际值在 eventService 硬编码）
    pointsNoShow: -1,             // 爽约扣分（实际值在 userService 硬编码）
    pointsInvite: 1,              // 邀请积分（实际值在 userService 硬编码）
    maxPageStack: 8,             // 页面栈最大深度
    pageSize: 20,                // 默认分页大小
    adminPageSize: 50            // 管理后台分页大小
  },

  // ===== 咖啡业务规则 =====
  cafe: {
    pickupCodeLength: 4,
    pickupCodeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    cancelTimeoutMinutes: 3,
    autoCancelHours: 2,
    businessHours: { start: '08:00', end: '22:00' },
    maxItemsPerOrder: 10,
    maxPendingOrders: 5,
    minRecharge: 1,
    maxRecharge: 5000
  },

  // ===== Feature Flags =====
  features: {
    enableDarkMode: true,
    enableShare: true,
    enableFeedback: true,
    enableAnnouncement: true
  }
}

// 获取当前环境ID
function getEnvId() {
  const envId = CONFIG.env[CONFIG.env.current]
  // 修复：检测到占位符时抛出清晰错误，避免部署后静默使用无效 ID
  if (!envId || envId.includes('环境ID')) {
    const err = new Error('[Config] 当前环境(' + CONFIG.env.current + ')未配置有效的环境ID！请在 utils/config.js 中替换')
    console.error(err.message)
    // 若仍在使用 development 且未配置，直接抛错避免静默错连
    throw err
  }
  return envId
}

// 获取模板ID
function getTemplateId(name) {
  return CONFIG.templates[name] || ''
}

module.exports = {
  CONFIG,
  getEnvId,
  getTemplateId
}
