/**
 * booking-validation.test.js — 预约校验逻辑单元测试
 * 测试服务端预约参数校验规则（模拟 cloud function 中的校验逻辑）
 */

let passed = 0
let failed = 0

function assert(condition, message) {
  if (condition) { passed++; console.log(`  ✓ ${message}`) }
  else { failed++; console.error(`  ✗ ${message}`) }
}

function assertEqual(actual, expected, message) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected)
  if (pass) { passed++; console.log(`  ✓ ${message}`) }
  else {
    failed++
    console.error(`  ✗ ${message}`)
    console.error(`    期望: ${JSON.stringify(expected)}`)
    console.error(`    实际: ${JSON.stringify(actual)}`)
  }
}

// ===== 模拟服务端校验逻辑（与 bookingService 中一致） =====
function validateBooking({ roomId, date, startTime, endTime, purpose, userId }) {
  if (!roomId || !date || !startTime || !endTime || !userId) {
    return { valid: false, error: '参数不完整' }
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
  const duration = (eh * 60 + em) - (sh * 60 + sm)
  if (duration < 30) {
    return { valid: false, error: '预约时长至少 30 分钟' }
  }
  if (duration > 480) {
    return { valid: false, error: '预约时长不能超过 8 小时' }
  }
  return { valid: true }
}

// ===== 模拟订单金额校验（v2: 与 orderService 新逻辑一致 — 服务端从 DB 查询价格） =====
// 模拟数据库商品
const MOCK_PRODUCTS = {
  'p1': { _id: 'p1', name: '冰美式', price: 25, addons: [{ name: '加浓缩', price: 3 }, { name: '换燕麦奶', price: 5 }] },
  'p2': { _id: 'p2', name: '拿铁', price: 30, addons: [{ name: '加浓缩', price: 3 }] },
  'p3': { _id: 'p3', name: '摩卡', price: 35, addons: [] }
}

function validateOrderItems(items) {
  if (!items || !items.length) return { valid: false, error: '商品不能为空' }
  if (items.length > 10) return { valid: false, error: '单次最多下单 10 件商品' }

  // 校验参数完整性
  for (const item of items) {
    if (!item.productId || !item.name || !item.quantity) {
      return { valid: false, error: '商品参数不完整' }
    }
    if (typeof item.quantity !== 'number' || item.quantity <= 0 || !Number.isInteger(item.quantity)) {
      return { valid: false, error: '商品数量无效' }
    }
  }

  // 服务端从 DB 查询价格并验证（模拟 orderService 新逻辑）
  let totalAmount = 0
  for (const item of items) {
    const product = MOCK_PRODUCTS[item.productId]
    if (!product) return { valid: false, error: `商品 ${item.name} 不存在或已下架` }
    if (item.name !== product.name) return { valid: false, error: '商品名称不匹配' }

    // 计算加料价格
    let addonPrice = 0
    const selectedAddons = item.specs?.addons || []
    if (product.addons) {
      for (const addonName of selectedAddons) {
        const addon = product.addons.find(a => a.name === addonName)
        if (addon) addonPrice += addon.price
      }
    }

    const realUnitPrice = product.price + addonPrice
    const realSubtotal = realUnitPrice * item.quantity
    // 验证客户端传入 subtotal 与服务端计算一致
    if (typeof item.subtotal !== 'number' || Math.abs(item.subtotal - realSubtotal) > 0.01) {
      return { valid: false, error: `商品 ${item.name} 价格异常` }
    }
    totalAmount += realSubtotal
  }

  if (totalAmount <= 0) return { valid: false, error: '订单金额无效' }
  return { valid: true, totalAmount }
}

// ===== 测试预约校验 =====
console.log('\n📋 预约校验测试:')

function testBookingValidation() {
  // 基础有效
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '09:00', endTime: '10:00',
    purpose: '组会', userId: 'u1'
  }), { valid: true }, '有效预约通过')

  // 缺少参数
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '09:00', endTime: '10:00',
    purpose: '组会', userId: undefined
  }).valid, false, '缺少 userId 校验失败')

  // 结束时间 <= 开始时间
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '10:00', endTime: '09:00',
    purpose: '组会', userId: 'u1'
  }).valid, false, '结束时间小于开始时间校验失败')

  // 超出运营时间
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '06:00', endTime: '07:00',
    purpose: '组会', userId: 'u1'
  }).valid, false, '开始时间早于 07:00 校验失败')

  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '22:00', endTime: '23:30',
    purpose: '组会', userId: 'u1'
  }).valid, false, '结束时间晚于 23:00 校验失败')

  // 时长下限
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '09:00', endTime: '09:20',
    purpose: '组会', userId: 'u1'
  }).valid, false, '时长不足 30 分钟校验失败')

  // 时长上限
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '07:00', endTime: '23:00',
    purpose: '组会', userId: 'u1'
  }).valid, false, '时长超过 8 小时校验失败')

  // 空 purpose
  assertEqual(validateBooking({
    roomId: 'r1', date: '2099-01-01',
    startTime: '09:00', endTime: '10:00',
    purpose: '   ', userId: 'u1'
  }).valid, false, '空白用途说明校验失败')
}

testBookingValidation()

// ===== 测试订单金额校验（v2: 服务端 DB 价格验证） =====
console.log('\n📋 订单金额校验测试（v2: 服务端 DB 价格验证）:')

function testOrderValidation() {
  // 有效商品（含加料）
  const validItems = [
    { productId: 'p1', name: '冰美式', quantity: 2, subtotal: 50, specs: { addons: [] } },
    { productId: 'p2', name: '拿铁', quantity: 1, subtotal: 30, specs: { addons: [] } },
    { productId: 'p1', name: '冰美式', quantity: 1, subtotal: 28, specs: { addons: ['加浓缩'] } }  // 25+3=28
  ]
  const result = validateOrderItems(validItems)
  assertEqual(result.valid, true, '有效商品通过（含加料）')
  assertEqual(result.totalAmount, 108, '总金额计算正确: 25*2 + 30*1 + 28*1 = 108')

  // 空数组
  assertEqual(validateOrderItems([]).valid, false, '空商品数组校验失败')

  // 超过 10 件
  const manyItems = Array.from({ length: 11 }, (_, i) => ({
    productId: 'p1', name: '冰美式', quantity: 1, subtotal: 25, specs: { addons: [] }
  }))
  assertEqual(validateOrderItems(manyItems).valid, false, '超过 10 件商品校验失败')

  // 价格篡改（客户端传入 subtotal 低于服务端计算值）
  assertEqual(validateOrderItems([{
    productId: 'p1', name: '冰美式', quantity: 1, subtotal: 1, specs: { addons: [] }
  }]).valid, false, '价格篡改校验失败（subtotal 过低）')

  // 商品不存在
  assertEqual(validateOrderItems([{
    productId: 'fake', name: '假商品', quantity: 1, subtotal: 10, specs: { addons: [] }
  }]).valid, false, '不存在的商品校验失败')

  // 非整数数量
  assertEqual(validateOrderItems([{
    productId: 'p1', name: '冰美式', quantity: 1.5, subtotal: 37.5, specs: { addons: [] }
  }]).valid, false, '非整数数量校验失败')

  // 零数量
  assertEqual(validateOrderItems([{
    productId: 'p1', name: '冰美式', quantity: 0, subtotal: 0, specs: { addons: [] }
  }]).valid, false, '零数量校验失败')

  // 商品名称不匹配（客户端篡改）
  assertEqual(validateOrderItems([{
    productId: 'p1', name: '虚假美式', quantity: 1, subtotal: 25, specs: { addons: [] }
  }]).valid, false, '商品名称不匹配校验失败')
}

testOrderValidation()

// ===== 总结 =====
console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)

process.exit(failed > 0 ? 1 : 0)