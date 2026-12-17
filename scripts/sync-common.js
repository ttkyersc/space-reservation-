/**
 * scripts/sync-common.js — 同步云函数公共模块
 *
 * 将 cloudfunctions/common/index.js 复制为每个云函数目录下的 _shared.js，
 * 保证各云函数独立部署时仍可 require 公共代码。
 *
 * 用法:
 *   npm run sync:common        # 写入各云函数的 _shared.js
 *   node scripts/sync-common.js --check   # 仅检查是否最新（CI 用），有差异则退出码 1
 */
const fs = require('fs')
const path = require('path')

const CHECK = process.argv.includes('--check')
const ROOT = path.resolve(__dirname, '..')
const COMMON_SRC = path.join(ROOT, 'cloudfunctions', 'common', 'index.js')
// 主项目 + cafe-module 两处云函数目录（cafe 独立打包后需保持 _shared 与主 common 一致，便于统一维护/回迁）
const CLOUDFNS_DIRS = [
  path.join(ROOT, 'cloudfunctions'),
  path.join(ROOT, 'cafe-module', 'cloudfunctions')
]

const source = fs.readFileSync(COMMON_SRC, 'utf-8')

// 收集所有云函数目录（含 index.js 的顶层子目录）
const targets = []
for (const CLOUDFNS of CLOUDFNS_DIRS) {
  if (!fs.existsSync(CLOUDFNS)) continue
  for (const entry of fs.readdirSync(CLOUDFNS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (entry.name === 'common') continue
    const fnDir = path.join(CLOUDFNS, entry.name)
    if (fs.existsSync(path.join(fnDir, 'index.js'))) {
      targets.push({ name: entry.name, dest: path.join(fnDir, '_shared.js') })
    }
  }
}

let changed = 0
for (const { name, dest } of targets) {
  if (fs.existsSync(dest) && fs.readFileSync(dest, 'utf-8') === source) continue
  if (CHECK) {
    console.error(`❌ ${name}/_shared.js 与 cloudfunctions/common/index.js 不一致`)
    changed++
    continue
  }
  fs.writeFileSync(dest, source, 'utf-8')
  changed++
  console.log(`✅ 同步 ${name}/_shared.js`)
}

if (CHECK) {
  if (changed > 0) {
    console.error(`\n请运行 npm run sync:common 后重新提交（${changed} 个云函数待同步）`)
    process.exit(1)
  }
  console.log(`✅ ${targets.length} 个云函数的 _shared.js 全部与 common/index.js 一致`)
  process.exit(0)
}

console.log(`\n完成: ${targets.length} 个云函数, ${changed} 个已更新`)
if (changed === 0) console.log('（全部已是最新）')
