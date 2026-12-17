/**
 * announcement-modal.test.js — 公告弹窗判定逻辑单元测试
 * 规则：置顶优先弹 data[0]；每账户一天一次，同天新公告（id 变化）可再弹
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

// ===== 复刻 shouldShow 判定逻辑（避免依赖小程序 Storage，独立模拟） =====
function shouldShow(announcements, record, todayStr) {
  if (!announcements || !announcements.length) return null
  const target = announcements[0]
  const rec = record || {}
  if (rec.date === todayStr && rec.id === target._id) return null
  return { id: target._id, title: target.title || '社区公告', content: target.content || '' }
}

const TODAY = '2026-08-10'
const announcements = [
  { _id: 'a1', title: '置顶公告', content: '内容1', isTop: true },
  { _id: 'a2', title: '新公告', content: '内容2', isTop: false }
]

console.log('\n📋 公告弹窗判定测试:')

// 无公告 → 不弹
assertEqual(shouldShow([], null, TODAY), null, '无公告不弹')
assertEqual(shouldShow(null, null, TODAY), null, '空数据不弹')

// 今天未弹过 → 弹第一条（置顶优先）
const r1 = shouldShow(announcements, null, TODAY)
assertEqual(r1 && r1.id, 'a1', '未弹过时弹置顶公告(a1)')

// 今天弹过同一条 → 不弹
assertEqual(shouldShow(announcements, { date: TODAY, id: 'a1' }, TODAY), null, '同天同公告不重复弹')

// 同天新公告（id 变化）→ 再弹：模拟运营把置顶换成新公告 b1
const r2b = shouldShow(
  [{ _id: 'b1', title: '运营新发', content: 'x' }],
  { date: TODAY, id: 'a1' },
  TODAY
)
assertEqual(r2b && r2b.id, 'b1', '同天新公告(新id)可再弹')

// 跨天 → 再弹
assertEqual(
  (shouldShow(announcements, { date: '2026-08-09', id: 'a1' }, TODAY) || {}).id,
  'a1',
  '跨天后重新弹'
)

// 正常弹窗返回内容
const r3 = shouldShow(announcements, { date: '2026-08-09', id: 'a1' }, TODAY)
assertEqual(r3.title, '置顶公告', '返回公告标题')
assertEqual(r3.content, '内容1', '返回公告内容')

console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)
process.exit(failed > 0 ? 1 : 0)
