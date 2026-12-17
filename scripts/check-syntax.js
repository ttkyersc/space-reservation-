/**
 * check-syntax.js — 批量检查所有 JS 文件语法
 * 用法: node scripts/check-syntax.js
 */
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
// 主项目 + cafe-module（独立打包的咖啡模块同样纳入语法检查）
const DIRS = ['miniprogram', 'cloudfunctions', 'tests', 'scripts', 'cafe-module']

function walk(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, ext, out)
    else if (entry.name.endsWith(ext)) out.push(full)
  }
  return out
}

let failed = 0
let checked = 0

for (const dir of DIRS) {
  const files = walk(path.join(ROOT, dir), '.js')
  for (const file of files) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
      checked++
    } catch (e) {
      failed++
      console.error(`❌ 语法错误: ${file}`)
      console.error(
        String(e.stderr || e.message)
          .split('\n')
          .slice(0, 4)
          .join('\n')
      )
    }
  }
}

console.log(`\n检查完成: ${checked} 个文件通过, ${failed} 个失败`)
if (failed > 0) process.exit(1)
console.log('✅ 所有 JS 文件语法正确')
