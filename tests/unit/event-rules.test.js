/**
 * event-rules.test.js — 活动审核/限流/奖励结算规则单元测试
 * 模拟 eventService 的校验逻辑（发布审核制 v2.4.0）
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

// ===== 模拟：报名前活动审核状态校验（与 handleRegisterEvent 一致） =====
function checkRegisterable(ev) {
  if (!ev) return { ok: false, error: 'NOT_FOUND' }
  // ⭐ 方案B（发布即见）：仅 rejected 不可报名，pending/approved 均可
  if (ev.reviewStatus === 'rejected') {
    return { ok: false, error: 'EVENT_NOT_APPROVED', message: '活动未通过审核，无法报名' }
  }
  if (ev.endTime) {
    const endTs = new Date(`${String(ev.endTime).replace(' ', 'T')}+08:00`).getTime()
    if (!isNaN(endTs) && endTs <= Date.now()) return { ok: false, error: 'EVENT_ENDED' }
  }
  if (ev.registrations >= ev.quota) return { ok: false, error: 'FULL' }
  return { ok: true }
}

// ===== 模拟：发布限流（每日 5 个 + 间隔 10 分钟） =====
function checkPublishLimit(todayCount, lastCreateMsAgo) {
  if (todayCount >= 5) return { ok: false, error: 'RATE_LIMIT', message: '今日发布已达上限（5个）' }
  if (lastCreateMsAgo < 10 * 60 * 1000) {
    return { ok: false, error: 'RATE_LIMIT', message: '发布过于频繁，请10分钟后再试' }
  }
  return { ok: true }
}

// ===== 模拟：结算发放防重复（rewarded 标记） =====
function shouldReward(reg, eventCreateBy) {
  if (!reg || reg.rewarded) return false // 已发放过 → 跳过
  if (eventCreateBy && reg.userId === eventCreateBy) return false // 发布者本人不发
  return true
}

console.log('\n📋 活动发布审核测试:')

function testReview() {
  const approved = { reviewStatus: 'approved', quota: 10, registrations: 0 }
  const pending = { reviewStatus: 'pending', quota: 10, registrations: 0 }
  const rejected = { reviewStatus: 'rejected', quota: 10, registrations: 0 }
  const legacy = { quota: 10, registrations: 0 } // 老数据无 reviewStatus → 视为已通过
  const ended = {
    reviewStatus: 'approved',
    quota: 10,
    registrations: 0,
    endTime: '2020-01-01 00:00'
  }
  const full = { reviewStatus: 'approved', quota: 2, registrations: 2 }

  assertEqual(checkRegisterable(approved).ok, true, '已通过活动可报名')
  assertEqual(checkRegisterable(legacy).ok, true, '老数据（无审核字段）可报名')
  assertEqual(checkRegisterable(pending).ok, true, '审核中(pending)可报名（发布即见）')
  assertEqual(checkRegisterable(rejected).ok, false, '已拒绝不可报名')
  assertEqual(
    checkRegisterable(rejected).error,
    'EVENT_NOT_APPROVED',
    '已拒绝返回 EVENT_NOT_APPROVED'
  )
  assertEqual(checkRegisterable(ended).ok, false, '已结束不可报名')
  assertEqual(checkRegisterable(full).ok, false, '名额已满不可报名')
  assertEqual(checkRegisterable(null).ok, false, '活动不存在不可报名')
}

console.log('\n📋 发布限流测试:')

function testRateLimit() {
  // 每日上限
  assertEqual(checkPublishLimit(5, 60 * 60 * 1000).ok, false, '当日第5个后拒绝')
  assertEqual(checkPublishLimit(4, 60 * 60 * 1000).ok, true, '当日第4个允许')
  // 间隔限制
  assertEqual(checkPublishLimit(0, 9 * 60 * 1000).ok, false, '间隔不足10分钟拒绝')
  assertEqual(checkPublishLimit(0, 10 * 60 * 1000).ok, true, '间隔满10分钟允许')
  assertEqual(checkPublishLimit(0, 0).ok, false, '连续发布拒绝')
}

console.log('\n📋 结算发放防重复测试:')

function testSettle() {
  const reg = { _id: 'r1', userId: 'u2', rewarded: false }
  const rewarded = { _id: 'r2', userId: 'u3', rewarded: true }
  assertEqual(shouldReward(reg, 'u1'), true, '未发放的有效报名者发放')
  assertEqual(shouldReward(reg, 'u2'), false, '发布者本人报名自己的活动不发')
  assertEqual(shouldReward(rewarded, 'u1'), false, '已发放（rewarded）跳过防重复')
  assertEqual(shouldReward(null, 'u1'), false, '无效记录跳过')
}

testReview()
testRateLimit()
testSettle()

// ===== 总结 =====
console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)

process.exit(failed > 0 ? 1 : 0)
