/**
 * checkin-prompt.test.js — 首页快捷签到弹窗判定单元测试
 * 验证 findCheckinable（可签到窗口筛选）与提示记录逻辑
 */

let passed = 0
let failed = 0

function assertEqual(actual, expected, message) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected)
  if (pass) {
    passed++
    console.log(`  ✓ ${message}`)
  } else {
    failed++
    console.error(`  ✗ ${message}`)
    console.error(`    期望: ${JSON.stringify(expected)}`)
    console.error(`    实际: ${JSON.stringify(actual)}`)
  }
}

// ===== 复刻 findCheckinable 判定逻辑（独立模拟，避免依赖 Storage） =====
function findCheckinable(bookings, now) {
  if (!bookings || !bookings.length) return null
  const t = now || new Date()
  const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  const list = bookings
    .filter(b => b.status === 'active' && b.date === today && b.startTime && b.endTime)
    .map(b => {
      const [cy, cm, cd] = String(b.date).split('-').map(Number)
      const [ch, cmin] = String(b.startTime).split(':').map(Number)
      return { ...b, _startTs: new Date(cy, cm - 1, cd, ch, cmin, 0, 0).getTime() }
    })
    .filter(b => !isNaN(b._startTs))
    .filter(b => {
      const diffMs = t.getTime() - b._startTs
      return diffMs >= -10 * 60 * 1000 && diffMs <= 30 * 60 * 1000
    })
    .sort((a, b) => a._startTs - b._startTs)
  return list.length ? list[0] : null
}

// 构造"今天某时刻"的测试时间（东八区本地，测试环境时区通常即本地）
function atTime(h, m) {
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d
}
function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const TODAY = todayStr()

const mk = (id, start, end, status = 'active', date = TODAY) => ({
  _id: id,
  roomName: '会议室A',
  date,
  startTime: start,
  endTime: end,
  status
})

console.log('\n📋 快捷签到判定测试:')

// 无预约 / 空数据
assertEqual(findCheckinable([], atTime(10, 0)), null, '空列表不提示')
assertEqual(findCheckinable(null, atTime(10, 0)), null, 'null 不提示')

// 窗口内（开始前 10 分钟 ~ 后 30 分钟）
assertEqual(
  (findCheckinable([mk('b1', '10:00', '11:00')], atTime(9, 50)) || {})._id,
  'b1',
  '开始前10分钟可签'
)
assertEqual(
  (findCheckinable([mk('b1', '10:00', '11:00')], atTime(10, 13)) || {})._id,
  'b1',
  '开始后13分钟可签'
)
assertEqual(
  (findCheckinable([mk('b1', '10:00', '11:00')], atTime(10, 30)) || {})._id,
  'b1',
  '开始后30分钟(边界)可签'
)

// 窗口外
assertEqual(
  findCheckinable([mk('b1', '10:00', '11:00')], atTime(9, 49)),
  null,
  '开始前9分59秒不可签'
)
assertEqual(
  findCheckinable([mk('b1', '10:00', '11:00')], atTime(10, 31)),
  null,
  '开始后31分钟不可签(超窗)'
)

// 非 active / 非今天
assertEqual(
  findCheckinable([mk('b1', '10:00', '11:00', 'completed')], atTime(10, 13)),
  null,
  '已签到/已完成不提示'
)
assertEqual(
  findCheckinable([mk('b1', '10:00', '11:00', 'active', '2099-01-01')], atTime(10, 13)),
  null,
  '非今天不提示'
)

// 多条取最早开始的
const two = [mk('b2', '11:00', '12:00'), mk('b1', '10:00', '11:00')]
assertEqual((findCheckinable(two, atTime(10, 13)) || {})._id, 'b1', '多条时取最早开始的预约')

console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)
process.exit(failed > 0 ? 1 : 0)
