/**
 * scripts/restore-cafe.js — 将 cafe-module 还原回主小程序
 *
 * 替代 README 第四节的 8 步手工操作（文件移动部分全自动，配置/入口部分自动打补丁 + 提示）。
 * 安全设计：
 *   - 采用「拷贝」而非移动，cafe-module 原样保留可反复还原
 *   - 目标已存在时跳过（幂等），不会覆盖现有文件
 *   - --check 模式只打印将要执行的动作，不落盘
 *
 * 用法:
 *   node scripts/restore-cafe.js --check          # 预览
 *   node scripts/restore-cafe.js                  # 执行（拷贝文件 + 打 config/api 补丁）
 *
 * 剩余手动步骤（脚本会打印）：app.json 页面注册 / tabBar / profile 与 admin 入口。
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const CHECK = process.argv.includes('--check')

const SRCS = [
  // 用户端 6 页
  'cafe-module/miniprogram/pages/cafe/cafe',
  'cafe-module/miniprogram/pages/cafe/productDetail',
  'cafe-module/miniprogram/pages/cafe/checkout',
  'cafe-module/miniprogram/pages/cafe/success',
  'cafe-module/miniprogram/pages/cafe/bindPhone',
  'cafe-module/miniprogram/pages/cafe/myOrders',
  // 管理端 2 页
  'cafe-module/miniprogram/pages/admin/adminOrders',
  'cafe-module/miniprogram/pages/admin/adminProducts'
]

const FILES = [
  ['cafe-module/miniprogram/utils/api/order.js', 'miniprogram/utils/api/order.js'],
  ['cafe-module/miniprogram/images/tab_cafe.png', 'miniprogram/images/tab_cafe.png'],
  ['cafe-module/miniprogram/images/tab_cafe_active.png', 'miniprogram/images/tab_cafe_active.png']
]

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else if (!fs.existsSync(d)) fs.copyFileSync(s, d)
  }
}

function execFns() {
  const list = []
  // 页面目录
  for (const rel of SRCS) {
    list.push([
      'copyDir',
      path.join(ROOT, rel),
      path.join(ROOT, 'miniprogram', 'pages', destOf(rel))
    ])
  }
  // 云函数目录
  list.push([
    'copyDir',
    path.join(ROOT, 'cafe-module/cloudfunctions/orderService'),
    path.join(ROOT, 'cloudfunctions/orderService')
  ])
  // 单文件
  for (const [srcRel, destRel] of FILES) {
    list.push(['copy', path.join(ROOT, srcRel), path.join(ROOT, destRel)])
  }
  return list
}

function destOf(rel) {
  // 'cafe-module/miniprogram/pages/cafe/cafe' → 'cafe/cafe'（相对 miniprogram/pages）
  return rel.replace('cafe-module/miniprogram/pages/', '')
}

/** 补丁：utils/config.js 增加 cafe 配置段（幂等：已存在则跳过） */
function patchConfig() {
  const configPath = path.join(ROOT, 'miniprogram/utils/config.js')
  let src = fs.readFileSync(configPath, 'utf-8')
  let changed = false

  // feature flags 前插入 cafe 段（若没有）
  if (!src.includes('// ===== Cafe（咖啡模块） ====')) {
    const anchor = '  // ===== Feature Flags ====='
    const cafeBlock = `  // ===== Cafe（咖啡模块） =====
  // ⚠️ 由 scripts/restore-cafe.js 自动补入；还原 cafe 模块后按需调整
  cafe: {
    cancelTimeoutMinutes: 3
  },

`
    if (src.includes(anchor)) {
      src = src.replace(anchor, cafeBlock + anchor)
      changed = true
    }
  }
  // templates 增加 ORDER_NEW
  if (!src.includes('ORDER_NEW')) {
    const anchor = 'BOOKING_REMINDER:'
    if (src.includes(anchor)) {
      src = src.replace(
        /(BOOKING_REMINDER[^\n]*\n)/,
        `$1    ORDER_NEW: '模板ID_6', // ⚠️ 咖啡新订单通知模板，申请后替换（与 orderService 常量同步）\n`
      )
      changed = true
    }
  }
  // memoryCache 增加 coffee_products
  if (!src.includes('coffee_products')) {
    const anchor = '    announcements: 30 * 60 * 1000 // 30min'
    if (src.includes(anchor)) {
      src = src.replace(
        anchor,
        `${anchor}\n    coffee_products: 10 * 60 * 1000 // 10min（咖啡菜单）`
      )
      changed = true
    }
  }
  // prewarm 增加 orderService
  if (!src.includes("'orderService'")) {
    const anchor = "'eventService'"
    if (src.includes(anchor)) {
      src = src.replace(anchor, `${anchor},\n      'orderService'`)
      changed = true
    }
  }

  if (changed) {
    if (CHECK) return console.log('  将修改 miniprogram/utils/config.js（补 cafe 配置段）')
    fs.writeFileSync(configPath, src, 'utf-8')
    console.log('  ✅ 已修改 config.js（cafe 段 / ORDER_NEW / coffee_products 缓存 / prewarm）')
  } else {
    console.log('  ⏭️  config.js 已包含 cafe 配置，跳过')
  }
}

/** 补丁：utils/api.js 增加咖啡域导出（幂等） */
function patchApiEntry() {
  const apiPath = path.join(ROOT, 'miniprogram/utils/api.js')
  let src = fs.readFileSync(apiPath, 'utf-8')
  // 精确判断：已 require 咖啡域模块才视为已补丁（注释中的“order”字样不参与判断）
  if (!src.includes("require('./api/order')")) {
    if (CHECK) return console.log('  将修改 miniprogram/utils/api.js（导出咖啡域 API）')
    src = src.replace(
      "const admin = require('./api/admin')",
      "const admin = require('./api/admin')\nconst order = require('./api/order')"
    )
    src = src.replace(
      '  // 共享\n  clearBookingsCache,',
      '  // 共享\n  clearBookingsCache,\n  // 咖啡模块\n  ...order,'
    )
    fs.writeFileSync(apiPath, src, 'utf-8')
    console.log('  ✅ 已修改 api.js（导出咖啡域 API）')
  } else {
    console.log('  ⏭️  api.js 已包含咖啡域导出，跳过')
  }
}

/** 补丁：utils/api/shared.js 增加 cloudFn.order（幂等） */
function patchShared() {
  const sharedPath = path.join(ROOT, 'miniprogram/utils/api/shared.js')
  let src = fs.readFileSync(sharedPath, 'utf-8')
  if (!src.includes("order: 'orderService'")) {
    if (CHECK) return console.log('  将修改 miniprogram/utils/api/shared.js（cloudFn.order）')
    src = src.replace(
      "  admin: 'adminService'",
      "  admin: 'adminService',\n  order: 'orderService'"
    )
    fs.writeFileSync(sharedPath, src, 'utf-8')
    console.log('  ✅ 已修改 shared.js（cloudFn.order）')
  } else {
    console.log('  ⏭️  shared.js 已包含 cloudFn.order，跳过')
  }
}

function main() {
  console.log(
    CHECK ? '===== 还原预览（--check，不落盘） =====\n' : '===== 还原 cafe 模块到主小程序 =====\n'
  )

  // 1. 文件拷贝
  console.log('--- 1. 文件拷贝 ---')
  const ops = execFns()
  for (const [kind, src, dest] of ops) {
    const exists = fs.existsSync(dest)
    if (kind === 'copyDir') {
      const label = path.relative(ROOT, src)
      const destLabel = path.relative(ROOT, dest)
      if (CHECK) {
        console.log(
          `  · 将拷贝目录 ${label} → ${destLabel}${fs.existsSync(dest) ? '（已存在，跳过已存在子项）' : ''}`
        )
      } else if (!fs.existsSync(dest)) {
        copyDir(src, dest)
        console.log(`  ✅ 拷贝目录 ${label} → ${destLabel}`)
      } else {
        console.log(`  ⏭️  目录已存在，跳过: ${destLabel}`)
      }
    } else {
      const label = path.relative(ROOT, src)
      const destLabel = path.relative(ROOT, dest)
      if (CHECK) {
        console.log(`  · 将拷贝 ${label} → ${destLabel}${exists ? '（已存在，跳过）' : ''}`)
      } else if (!exists) {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.copyFileSync(src, dest)
        console.log(`  ✅ 拷贝 ${label} → ${destLabel}`)
      } else {
        console.log(`  ⏭️  文件已存在，跳过: ${destLabel}`)
      }
    }
  }

  // 2. 配置补丁
  console.log('\n--- 2. 配置补丁 ---')
  patchConfig()
  patchApiEntry()
  patchShared()
  patchSyncCommon()

  // 3. 剩余手动步骤
  console.log('\n--- 3. 剩余手动步骤（脚本无法安全自动完成，请按 README 第四节执行） ---')
  console.log(`  · miniprogram/app.json：pages 增加 6 个 cafe 页面；admin 子包增加 adminOrders/adminProducts
  · tabBar：增加咖啡 tab（path: pages/cafe/cafe/cafe，图标 images/tab_cafe*.png）
  · preloadRule：增加 cafe 规则
  · profile.wxml：咖啡订单 / 绑定手机号入口；admin.wxml：订单管理 / 商品管理入口
  · 重新上传部署 cloudfunctions/orderService（含 config.json 定时触发器）
  · 按 DATABASE_INDEXES.md 创建 orders / coffee_products 索引
  · 申请真实 ORDER_NEW 模板 ID 并替换 config.js 中的 '模板ID_6'（cafe-module 内常量同步）`)
  console.log('\n完成')
}

/** 补丁：让 sync-common 认可 cafe 的 _shared（脚本本身已支持，这里仅提示） */
function patchSyncCommon() {
  // 无实际补丁：sync-common.js 已支持 cafe-module，直接提示
  console.log('  ℹ️  scripts/sync-common.js 已支持 cafe-module（无需操作）')
}

main()
