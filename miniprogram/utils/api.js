// api.js — 云 API 统一出口（聚合入口）
//
// 历史版本为单文件 700+ 行，现已按业务域拆分为 utils/api/ 下的子模块：
//   user.js     用户 / 手机号 / 积分记录 / 数据导出 / 账户注销
//   booking.js  会议室 + 预约
//   event.js    活动 / 报名 / 评论
//   admin.js    公告 / 反馈 / 管理 / 统计
//   shared.js   共享基础设施（loading、缓存、用户信息同步）
//
// 本文件仅做再导出，页面引用方式不变：const api = require('../../utils/api')
//
// ⚠️ 咖啡模块（order.js）已拆分至项目根目录 cafe-module/，如后续需接入请参考该模块 README

const user = require('./api/user')
const booking = require('./api/booking')
const event = require('./api/event')
const admin = require('./api/admin')
const { clearBookingsCache, refreshUserInfo } = require('./api/shared')

module.exports = {
  // 用户
  ...user,
  // 会议室 + 预约
  ...booking,
  // 活动 / 报名 / 评论
  ...event,
  // 公告 / 反馈 / 管理 / 统计
  ...admin,
  // 共享
  clearBookingsCache,
  refreshUserInfo
}
