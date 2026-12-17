/**
 * health-check.js — 项目健康检查（v2.6 合并原 scan-project / scan-cloudfns / deadcode-check）
 * 一条命令输出全部静态检查：页面完整性 / 引用有效性 / 云函数 action / 死代码 / 定时器
 * 用法: node scripts/health-check.js
 * 退出码: 0 = 全部通过, 1 = 存在问题
 */
const fs = require('fs')
const path = require('path')
const ROOT = 'miniprogram'

let problems = 0
function ok(msg) {
  console.log(`  ✅ ${msg}`)
}
function warn(msg) {
  problems++
  console.log(`  ❌ ${msg}`)
}
function info(msg) {
  console.log(`  ${msg}`)
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name)
    if (e.isDirectory()) walk(f, out)
    else out.push(f)
  }
  return out
}
const rel = f => path.relative(ROOT, f).replace(/\\/g, '/')

// ========== 1. 页面注册与文件存在 ==========
info('\n===== 1. 页面完整性 =====')
const appJson = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'))
const pages = [...appJson.pages]
for (const sp of appJson.subPackages)
  for (const p of sp.pages) pages.push(path.posix.join(sp.root, p))
let pageOk = true
for (const p of pages) {
  const base = path.join(ROOT, p)
  const miss = ['.js', '.json', '.wxml', '.wxss'].filter(e => !fs.existsSync(base + e))
  if (miss.length) {
    pageOk = false
    warn(`${p} 缺 ${miss.join(',')}`)
  }
}
pageOk && ok(`${pages.length} 个注册页面 4 件套齐全`)

// ========== 2. require / WXML 事件 / api 调用 ==========
info('\n===== 2. 引用有效性 =====')
const allJs = walk(ROOT).filter(f => f.endsWith('.js'))
let reqBad = 0
for (const f of allJs) {
  fs.readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const t = line.trim()
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return
      const re = /require\(['"](\.[^'"]+)['"]\)/g
      let m
      while ((m = re.exec(line))) {
        const target = path.resolve(path.dirname(f), m[1])
        if (!fs.existsSync(target) && !fs.existsSync(target + '.js')) {
          reqBad++
          warn(`${rel(f)}:${i + 1} require 不存在: ${m[1]}`)
        }
      }
    })
}
reqBad === 0 && ok('require 路径全部有效')

// WXML 事件绑定
const allWxml = walk(ROOT).filter(f => f.endsWith('.wxml'))
let bindBad = 0
for (const f of allWxml) {
  const js = fs.readFileSync(f.replace(/\.wxml$/, '.js'), 'utf8')
  const wxml = fs.readFileSync(f, 'utf8')
  const binds = new Set()
  const re = /(?:bind|catch)[\w:-]*="([A-Za-z_$][\w$]*)"/g
  let m
  while ((m = re.exec(wxml))) binds.add(m[1])
  for (const name of binds) {
    const d1 = new RegExp(`(?:^|\\n)\\s*(?:async\\s+)?${name}\\s*\\([^)]*\\)\\s*\\{`)
    const d2 = new RegExp(`${name}\\s*:\\s*(?:async\\s*)?function`)
    if (!d1.test(js) && !d2.test(js)) {
      bindBad++
      warn(`${rel(f)} bind:${name} 未定义`)
    }
  }
}
bindBad === 0 && ok('WXML 事件绑定均有对应方法')

// api 导出 vs 调用
const exported = new Set()
for (const f of walk('miniprogram/utils/api')) {
  if (!f.endsWith('.js')) continue
  const src = fs.readFileSync(f, 'utf8')
  const re = /const\s+(\w+)\s*=\s*catchError|const\s+(\w+)\s*=\s*async/g
  let m
  while ((m = re.exec(src))) exported.add(m[1] || m[2])
}
const called = new Set()
for (const f of allJs) {
  if (f.includes('utils/api')) continue
  const re = /api\.(\w+)\s*\(/g
  let m
  while ((m = re.exec(fs.readFileSync(f, 'utf8')))) called.add(m[1])
}
// 排除咖啡模块还原依赖等有意项
const EXPECTED_DEAD = new Set(['bindPhone', 'decryptPhone'])
let apiBad = 0
for (const n of exported) {
  if (!called.has(n) && !EXPECTED_DEAD.has(n)) {
    apiBad++
    info(`  ⚠️ api.${n} 无页面调用（若为预留请忽略）`)
  }
}
apiBad === 0 && ok('api 导出均被调用')

// ========== 3. 云函数 ==========
info('\n===== 3. 云函数 action / 定时器 =====')
const fnDirs = fs
  .readdirSync('cloudfunctions')
  .filter(d => fs.statSync(path.join('cloudfunctions', d)).isDirectory())
const frontActions = new Set()
for (const f of allJs) {
  const re = /action:\s*['"](\w+)['"]/g
  let m
  while ((m = re.exec(fs.readFileSync(f, 'utf8')))) frontActions.add(m[1])
}
for (const d of fnDirs) {
  const idx = path.join('cloudfunctions', d, 'index.js')
  if (!fs.existsSync(idx)) continue
  const src = fs.readFileSync(idx, 'utf8')
  const cases = []
  const re = /case\s+['"](\w+)['"]:/g
  let m
  while ((m = re.exec(src))) cases.push(m[1])
  const uncalled = cases.filter(c => !frontActions.has(c))
  const cfg = path.join('cloudfunctions', d, 'config.json')
  let trigger = '无触发器'
  if (fs.existsSync(cfg)) {
    try {
      const j = JSON.parse(fs.readFileSync(cfg, 'utf8'))
      const ts = (j.triggers || []).map(t => t.name)
      trigger = ts.length ? `触发器: ${ts.join(', ')}` : '无触发器'
    } catch (e) {
      /* ignore */
    }
  }
  const shared = fs.existsSync(path.join('cloudfunctions', d, '_shared.js'))
  info(`  ${d}: ${trigger}${shared ? '' : ' | ⚠️ 缺 _shared.js'}`)
  if (d !== 'common' && uncalled.length)
    info(`    ⚠️ 预留 action（无前端调用）: ${uncalled.join(', ')}`)
}
const deployed = fnDirs.filter(d => d !== 'common')
info(`  可部署云函数 ${deployed.length} 个: ${deployed.join(', ')}`)

// ========== 4. 静态资源 ==========
info('\n===== 4. 图片 / 组件 =====')
const imgRefs = new Set()
for (const f of [...allJs, ...allWxml, ...walk(ROOT).filter(f => f.endsWith('.wxss'))]) {
  const re =
    /(?:iconPath|selectedIconPath|src|imageUrl|url)\s*[:="']\s*['"]?\s*([^'")\s]+\.(?:png|jpg|jpeg|gif|webp))/g
  let m
  while ((m = re.exec(fs.readFileSync(f, 'utf8')))) {
    const r = m[1].replace(/^\//, '')
    if (!r.startsWith('http') && !r.startsWith('data:')) imgRefs.add(r)
  }
}
const tabRe = /"(?:iconPath|selectedIconPath)"\s*:\s*"([^"]+\.(?:png|jpg))"/g
let tm
while ((tm = tabRe.exec(fs.readFileSync('miniprogram/app.json', 'utf8'))))
  imgRefs.add(tm[1].replace(/^\//, ''))
let imgBad = 0
for (const r of imgRefs)
  if (!fs.existsSync(path.join(ROOT, r))) {
    imgBad++
    warn(`缺图: ${r}`)
  }
imgBad === 0 && ok(`${imgRefs.size} 个图片引用均存在`)

// 组件注册
const allJson = walk(ROOT).filter(f => f.endsWith('.json'))
const compPaths = new Set()
for (const f of allJson) {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'))
  if (j.usingComponents) Object.values(j.usingComponents).forEach(v => compPaths.add(v))
}
let compBad = 0
for (const v of compPaths) {
  const p = path.join(ROOT, v.replace(/^\//, ''))
  if (!fs.existsSync(p + '.js') || !fs.existsSync(p + '.wxml')) {
    compBad++
    warn(`组件缺失: ${v}`)
  }
}
compBad === 0 && ok(`${compPaths.size} 个组件注册路径有效`)

// ========== 汇总 ==========
console.log(`\n${'='.repeat(46)}`)
if (problems === 0) {
  console.log('健康检查通过: 0 个问题 ✅')
} else {
  console.log(`健康检查发现 ${problems} 个问题 ❌`)
}
console.log(`${'='.repeat(46)}\n`)
process.exit(problems > 0 ? 1 : 0)
