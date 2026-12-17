/**
 * scripts/check-deploy.js — 部署前检查（上生产前必跑）
 *
 * 检查会静默导致线上不可用/功能残缺的占位符配置：
 *   1. utils/config.js 生产环境 ID 是否仍为占位符
 *   2. 订阅消息模板 ID 是否为占位符（'模板ID_x'）
 *   3. cafe-module orderService 的 ORDER_NEW 模板是否为占位符
 *
 * 任意占位符存在 → 退出码 1（提示部署前必须替换）。
 * 用法: npm run predeploy
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf-8')
}

let problems = 0
function fail(msg) {
  problems++
  console.error(`  ❌ ${msg}`)
}
function ok(msg) {
  console.log(`  ✅ ${msg}`)
}

console.log('===== 部署前检查（占位符/必要配置） =====\n')

// 1. 生产环境 ID
try {
  const configSrc = read('miniprogram/utils/config.js')
  const hasProduction = /production\s*:\s*'([^']+)'/.exec(configSrc)
  const prodId = hasProduction ? hasProduction[1] : ''
  if (!prodId || prodId.includes('环境ID')) {
    fail('utils/config.js 的 env.production 仍是占位符，上线前必须替换为真实云环境 ID')
  } else {
    ok(`生产环境 ID 已配置: ${prodId}`)
  }
} catch (e) {
  fail('无法读取 utils/config.js')
}

// 2. 订阅消息模板 ID（前端）
try {
  const configSrc = read('miniprogram/utils/config.js')
  const tmplBlock = /templates\s*:\s*\{([\s\S]*?)\n\s*\}/.exec(configSrc)
  const placeholders = []
  if (tmplBlock) {
    const re = /(\w+)\s*:\s*'([^']+)'/g
    let m
    while ((m = re.exec(tmplBlock[1]))) {
      const val = m[2]
      if (val.startsWith('模板ID') || val.includes('环境ID')) {
        placeholders.push(`${m[1]}='${val}'`)
      }
    }
  }
  if (placeholders.length) {
    fail(`订阅消息模板存在占位符（${placeholders.length} 个）: ${placeholders.join(', ')}`)
  } else {
    ok('前端订阅消息模板均已配置真实 ID')
  }
} catch (e) {
  fail('无法读取 utils/config.js 模板配置')
}

// 3. cafe 模块订单通知模板
try {
  const cafeSrc = read('cafe-module/cloudfunctions/orderService/index.js')
  const m = /ORDER_NEW_TEMPLATE_ID\s*=\s*'([^']+)'/.exec(cafeSrc)
  const val = m ? m[1] : ''
  if (!val || val.startsWith('模板ID')) {
    fail('cafe-module orderService 的 ORDER_NEW_TEMPLATE_ID 仍是占位符')
  } else {
    ok('cafe-module 订单通知模板已配置真实 ID')
  }
} catch (e) {
  // cafe-module 缺失时不影响主项目部署（模块为独立打包档案）
  ok('cafe-module 不存在（跳过，模块为独立打包档案）')
}

// 4. 数据库索引提醒（文档检查不影响退出码）
try {
  if (fs.existsSync(path.join(ROOT, 'DATABASE_INDEXES.md'))) {
    console.log('\n   ℹ️ 请确认已按 DATABASE_INDEXES.md 创建数据库索引（文档存在）')
  }
} catch (e) {
  /* ignore */
}

console.log(`\n${'='.repeat(50)}`)
if (problems === 0) {
  console.log('部署前检查通过 ✅')
  process.exit(0)
}
console.log(`发现 ${problems} 个问题，请在上线前修复 ❌`)
process.exit(1)
