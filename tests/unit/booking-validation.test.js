/**
 * booking-validation.test.js — 预约校验逻辑单元测试
 * 测试服务端预约参数校验规则（模拟 cloud function 中的校验逻辑）
 *
 * ⚠️ 咖啡订单金额校验测试已随咖啡模块拆分至 cafe-module/tests/order-validation.test.js
 */

// ===== 动态测试日期（避免固定 2099 年日期在未来3天上限校验下失效） =====
function offsetDate(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const FUTURE_DATE = offsetDate(1) // 明天（未来3天内，正常可约）
const YESTERDAY = offsetDate(-1) // 昨天（过去，禁止）
const FAR_FUTURE = offsetDate(3) // 后天+1（未来第4天，超过3天上限）

let passed = 0
let failed = 0

function assert(condition, message) {
  if (condition) {
    passed++
    console.log(`  ✓ ${message}`)
  } else {
    failed++
    console.error(`  ✗ ${message}`)
  }
}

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

// ===== 模拟服务端校验逻辑（与 bookingService 中一致） =====

// ⭐ 时长阶梯：与 bookingService.getMaxDurationByPoints 一致
// 公式：min(240, 120 + floor(points/40)*30)；管理员 480（8小时物理上限）
function getMaxDurationByPoints(points, role) {
  if (role === 'admin') return 480
  const p = Math.max(0, Math.floor(points || 0))
  return Math.min(240, 120 + Math.floor(p / 40) * 30)
}

function validateBooking({
  roomId,
  date,
  startTime,
  endTime,
  purpose,
  userId,
  points = 0,
  role = 'user'
}) {
  if (!roomId || !date || !startTime || !endTime || !userId) {
    return { valid: false, error: '参数不完整' }
  }
  // ⭐ 禁止过去时间（与服务端 handleCreate 一致）
  if (date < offsetDate(0)) {
    return { valid: false, error: '不能预约过去的时间' }
  }
  // ⭐ 禁止未来超过 3 天（防改包绕过前端限制）
  if (date > offsetDate(2)) {
    return { valid: false, error: '最多可预约未来3天内的时段' }
  }
  if (!purpose || !purpose.trim()) {
    return { valid: false, error: '请填写用途说明' }
  }
  if (startTime >= endTime) {
    return { valid: false, error: '结束时间必须晚于开始时间' }
  }
  if (startTime < '07:00' || endTime > '23:00') {
    return { valid: false, error: '预约时间必须在 07:00-23:00 之间' }
  }
  const [sh, sm] = startTime.split(':').map(Number)
  const [eh, em] = endTime.split(':').map(Number)
  const duration = eh * 60 + em - (sh * 60 + sm)
  if (duration < 30) {
    return { valid: false, error: '预约时长至少 30 分钟' }
  }
  // ⭐ 阶梯时长上限（按积分；管理员免阶梯）
  const maxDuration = getMaxDurationByPoints(points, role)
  if (duration > maxDuration) {
    return { valid: false, error: `当前积分等级最多可预约 ${maxDuration / 60} 小时` }
  }
  return { valid: true }
}

// ===== 测试预约校验 =====
console.log('\n📋 预约校验测试:')

function testBookingValidation() {
  // 基础有效
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '09:00',
      endTime: '10:00',
      purpose: '组会',
      userId: 'u1'
    }),
    { valid: true },
    '有效预约通过'
  )

  // 缺少参数
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '09:00',
      endTime: '10:00',
      purpose: '组会',
      userId: undefined
    }).valid,
    false,
    '缺少 userId 校验失败'
  )

  // 结束时间 <= 开始时间
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '10:00',
      endTime: '09:00',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '结束时间小于开始时间校验失败'
  )

  // 超出运营时间
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '06:00',
      endTime: '07:00',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '开始时间早于 07:00 校验失败'
  )

  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '22:00',
      endTime: '23:30',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '结束时间晚于 23:00 校验失败'
  )

  // 时长下限
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '09:00',
      endTime: '09:20',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '时长不足 30 分钟校验失败'
  )

  // 时长上限
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '07:00',
      endTime: '23:00',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '时长超过 8 小时校验失败'
  )

  // 空 purpose
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FUTURE_DATE,
      startTime: '09:00',
      endTime: '10:00',
      purpose: '   ',
      userId: 'u1'
    }).valid,
    false,
    '空白用途说明校验失败'
  )

  // 过去日期（防改包）
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: YESTERDAY,
      startTime: '09:00',
      endTime: '10:00',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '过去日期被拒'
  )

  // 未来第 4 天（超过 3 天上限）
  assertEqual(
    validateBooking({
      roomId: 'r1',
      date: FAR_FUTURE,
      startTime: '09:00',
      endTime: '10:00',
      purpose: '组会',
      userId: 'u1'
    }).valid,
    false,
    '未来第4天被拒（最多3天）'
  )
}

testBookingValidation()

// ===== 测试时长阶梯（积分成长） =====
console.log('\n📋 时长阶梯测试:')

function testTierValidation() {
  const base = {
    roomId: 'r1',
    date: FUTURE_DATE,
    purpose: '组会',
    userId: 'u1'
  }

  // 默认 0 积分 → 2 小时（所有用户初始最长 2 小时）
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '11:00', points: 0 }).valid,
    true,
    '0积分可预约2小时'
  )
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '11:30', points: 0 }).valid,
    false,
    '0积分预约2.5小时被拒'
  )

  // 40 积分 → 2.5 小时
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '11:30', points: 40 }).valid,
    true,
    '40积分可预约2.5小时'
  )

  // 100 积分 → 3 小时
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '12:00', points: 100 }).valid,
    true,
    '100积分可预约3小时'
  )
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '12:30', points: 100 }).valid,
    false,
    '100积分预约3.5小时被拒'
  )

  // 200 积分 → 4 小时封顶
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '13:00', points: 200 }).valid,
    true,
    '200积分可预约4小时'
  )
  assertEqual(
    validateBooking({ ...base, startTime: '09:00', endTime: '13:30', points: 500 }).valid,
    false,
    '积分再高也封顶4小时'
  )

  // 管理员免阶梯（8 小时物理上限）
  assertEqual(
    validateBooking({ ...base, startTime: '07:00', endTime: '15:00', points: 0, role: 'admin' })
      .valid,
    true,
    '管理员可预约8小时'
  )
}

testTierValidation()

// ===== 总结 =====
console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)

process.exit(failed > 0 ? 1 : 0)
