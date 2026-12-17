/**
 * event-filter.test.js — 活动筛选逻辑单元测试（v2.10 修复）
 * 验证：缓存命中条件（timeStatus 必须绕过缓存）+ 时间状态本地兜底过滤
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

// ===== 模拟 api/event.js 的缓存命中条件（修复后含 timeStatus） =====
function shouldUseCache(filter, page, callerRole) {
  const f = filter || {}
  return !f.category && !f.keyword && !f.timeStatus && page === 1 && !callerRole
}

// ===== 模拟 events.js 的本地状态兜底过滤 =====
function filterByStatus(events, currentStatus) {
  const statusMap = { 全部: '', 进行中: 'active', 即将开始: 'upcoming', 已结束: 'ended' }
  const status = statusMap[currentStatus] || ''
  return status ? events.filter(e => e._status === status) : [...events]
}

console.log('\n📋 缓存命中条件测试（timeStatus 绕过缓存）:')

function testCache() {
  assertEqual(shouldUseCache({}, 1, ''), true, '无筛选第一页 → 可用缓存')
  assertEqual(
    shouldUseCache({ timeStatus: 'upcoming' }, 1, ''),
    false,
    '⭐ 时间筛选必须绕过缓存（修复点）'
  )
  assertEqual(shouldUseCache({ timeStatus: 'active' }, 1, ''), false, '进行中筛选绕过缓存')
  assertEqual(shouldUseCache({ timeStatus: 'ended' }, 1, ''), false, '已结束筛选绕过缓存')
  assertEqual(shouldUseCache({ category: '志愿' }, 1, ''), false, '分类筛选绕过缓存（历史兼容）')
  assertEqual(shouldUseCache({}, 2, ''), false, '分页第二页绕过缓存')
  assertEqual(shouldUseCache({}, 1, 'admin'), false, '管理端绕过缓存')
  assertEqual(
    shouldUseCache({ timeStatus: 'upcoming', category: '运动' }, 1, ''),
    false,
    '组合筛选绕过缓存'
  )
}

console.log('\n📋 时间状态本地兜底过滤测试:')

function testStatusFilter() {
  const nowStr = '2026-09-06 10:00'
  const mk = (id, start, end) => {
    let s = 'upcoming'
    if (start <= nowStr && end >= nowStr) s = 'active'
    else if (end < nowStr) s = 'ended'
    return { _id: id, _status: s }
  }
  const list = [
    mk('a', '2026-09-06 09:00', '2026-09-06 11:00'),
    mk('b', '2026-09-07 09:00', '2026-09-07 11:00'),
    mk('c', '2026-09-05 09:00', '2026-09-05 11:00')
  ]
  assertEqual(filterByStatus(list, '全部').length, 3, '全部返回所有')
  assertEqual(
    filterByStatus(list, '进行中')
      .map(x => x._id)
      .join(','),
    'a',
    '进行中只含 active'
  )
  assertEqual(
    filterByStatus(list, '即将开始')
      .map(x => x._id)
      .join(','),
    'b',
    '即将开始只含 upcoming'
  )
  assertEqual(
    filterByStatus(list, '已结束')
      .map(x => x._id)
      .join(','),
    'c',
    '已结束只含 ended'
  )
  assertEqual(filterByStatus([], '全部').length, 0, '空列表安全')
}

testCache()
testStatusFilter()

console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)
process.exit(failed > 0 ? 1 : 0)
