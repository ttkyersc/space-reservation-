/**
 * time.js 单元测试
 * 测试时间格式化、时段生成、冲突检测等工具函数
 */

// 模拟微信小程序环境
global.wx = { cloud: {} }

// 加载待测试模块
const {
  generateTimeSlots,
  formatDate,
  formatTime,
  formatTimeDisplay,
  isExpired,
  isOverlap,
  buildTimeSlotStatus,
  buildBookingBars
} = require('../../miniprogram/utils/time')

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

// ===== 测试 generateTimeSlots =====
console.log('\n📋 generateTimeSlots 测试:')

function testGenerateTimeSlots() {
  const slots = generateTimeSlots(7, 10, 30)
  assertEqual(slots, ['07:00', '07:30', '08:00', '08:30', '09:00', '09:30'], '生成 07:00~10:00 每30分钟时段')
  
  const singleSlot = generateTimeSlots(8, 9, 60)
  assertEqual(singleSlot, ['08:00'], '生成 08:00~09:00 每60分钟时段')
  
  const emptySlots = generateTimeSlots(10, 10, 30)
  assertEqual(emptySlots, [], '开始时间等于结束时间时返回空数组')
}

testGenerateTimeSlots()

// ===== 测试 formatDate =====
console.log('\n📋 formatDate 测试:')

function testFormatDate() {
  const d = new Date('2026-08-05')
  assertEqual(formatDate(d), '2026-08-05', '格式化 Date 对象')
  
  const str = '2026-08-05'
  assertEqual(formatDate(str), '2026-08-05', '格式化日期字符串')
}

testFormatDate()

// ===== 测试 isOverlap =====
console.log('\n📋 isOverlap 冲突检测测试:')

function testIsOverlap() {
  assert(isOverlap('09:00', '10:00', '09:30', '10:30'), '时段部分重叠')
  assert(isOverlap('09:00', '10:00', '08:00', '09:30'), '时段部分重叠（反向）')
  assert(!isOverlap('09:00', '10:00', '10:00', '11:00'), '时段刚好相邻不重叠')
  assert(!isOverlap('09:00', '10:00', '08:00', '09:00'), '时段刚好相邻不重叠（反向）')
  assert(isOverlap('09:00', '11:00', '09:30', '10:00'), '一个时段完全包含另一个')
  assert(!isOverlap('09:00', '10:00', '10:30', '11:00'), '时段完全分离')
}

testIsOverlap()

// ===== 测试 buildTimeSlotStatus =====
console.log('\n📋 buildTimeSlotStatus 测试:')

function testBuildTimeSlotStatus() {
  const timeSlots = ['09:00', '09:30', '10:00', '10:30']
  const bookings = [
    { startTime: '09:00', endTime: '10:00', userName: '张三', purpose: '组会' }
  ]
  const result = buildTimeSlotStatus(bookings, timeSlots)
  assertEqual(result[0].status, 'booked', '09:00 被预约')
  assertEqual(result[0].userName, '张三', '09:00 预约人: 张三')
  assertEqual(result[1].status, 'booked', '09:30 被预约（在09:00-10:00范围内）')
  assertEqual(result[2].status, 'free', '10:00 空闲')
  assertEqual(result[3].status, 'free', '10:30 空闲')
}

testBuildTimeSlotStatus()

// ===== 测试 buildBookingBars =====
console.log('\n📋 buildBookingBars 测试:')

function testBuildBookingBars() {
  const bookings = [
    { startTime: '09:00', endTime: '10:00', userName: '张三', purpose: '组会' }
  ]
  const bars = buildBookingBars(bookings, 52, 30, 7)
  // 09:00 = (9*60 - 7*60) = 120分钟, 120/30*52 = 208px
  // 10:00 - 09:00 = 60分钟, 60/30*52 = 104px
  assertEqual(bars.length, 1, '生成1个预约条')
  assertEqual(bars[0].left, 208, '预约条 left 位置正确')
  assertEqual(bars[0].width, 104, '预约条 width 正确')
  assertEqual(bars[0].userName, '张三', '预约条用户名正确')
}

testBuildBookingBars()

// ===== 测试 formatTimeDisplay =====
console.log('\n📋 formatTimeDisplay 测试:')

function testFormatTimeDisplay() {
  const result = formatTimeDisplay('2026-08-05T10:30:00')
  assert(!result.includes('Invalid') && result.length > 0, '格式化时间字符串不返回 Invalid')
  
  const emptyResult = formatTimeDisplay(null)
  assertEqual(emptyResult, '', 'null 输入返回空字符串')
  
  const emptyResult2 = formatTimeDisplay('')
  assertEqual(emptyResult2, '', '空字符串输入返回空字符串')
}

testFormatTimeDisplay()

// ===== 总结 =====
console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)

process.exit(failed > 0 ? 1 : 0)