/**
 * scripts/check-template-sync.js — 订阅消息模板 ID 前后端一致性校验
 *
 * 模板 ID 在云函数与前端分别部署、无法共享模块，因此需要同步维护：
 *   - 前端：miniprogram/utils/config.js 的 CONFIG.templates.BOOKING_REMINDER
 *   - 云函数：cloudfunctions/bookingService/index.js 的 BOOKING_REMINDER_TEMPLATE_ID
 * 本脚本从源码中提取两处值并比对，出现不一致时退出码 1（供 CI 使用）。
 *
 * 用法: node scripts/check-template-sync.js
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const CONFIG_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram', 'utils', 'config.js'), 'utf-8')
const BOOKING_SERVICE_SRC = fs.readFileSync(
  path.join(ROOT, 'cloudfunctions', 'bookingService', 'index.js'),
  'utf-8'
)

/** 从源码提取字符串字面量：支持 `字段名: '值'`（对象）与 `字段名 = '值'`（const 赋值） */
function extractStringLiteral(src, fieldName) {
  const re = new RegExp(`${fieldName}\\s*[:=]\\s*['"]([^'"]+)['"]`)
  const m = re.exec(src)
  return m ? m[1] : null
}

const configTmpl = extractStringLiteral(CONFIG_SRC, 'BOOKING_REMINDER')
const serviceTmpl = extractStringLiteral(BOOKING_SERVICE_SRC, 'BOOKING_REMINDER_TEMPLATE_ID')

let failed = 0
if (!configTmpl) {
  console.error('❌ config.js 中未找到 templates.BOOKING_REMINDER')
  failed++
}
if (!serviceTmpl) {
  console.error('❌ bookingService 中未找到 BOOKING_REMINDER_TEMPLATE_ID')
  failed++
}
if (configTmpl && serviceTmpl && configTmpl !== serviceTmpl) {
  console.error(`❌ 模板 ID 不一致:
  config.js:         ${configTmpl}
  bookingService:    ${serviceTmpl}`)
  failed++
}
if (failed === 0) {
  console.log(`✅ 模板 ID 一致: ${configTmpl}`)
  process.exit(0)
}
process.exit(1)
