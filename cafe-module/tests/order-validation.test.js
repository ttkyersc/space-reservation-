/**
 * order-validation.test.js — 咖啡订单金额校验逻辑单元测试
 * 从主项目 tests/unit/booking-validation.test.js 提取（咖啡模块拆分后独立维护）
 * 测试 orderService 的订单参数与价格校验规则（模拟云函数逻辑）
 */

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

// ===== 模拟订单金额校验（与 orderService 新逻辑一致 — 服务端从 DB 查询价格） =====
// 模拟数据库商品
const MOCK_PRODUCTS = {
  p1: {
    _id: 'p1',
    name: '冰美式',
    price: 25,
    addons: [
      { name: '加浓缩', price: 3 },
      { name: '换燕麦奶', price: 5 }
    ]
  },
  p2: { _id: 'p2', name: '拿铁', price: 30, addons: [{ name: '加浓缩', price: 3 }] },
  p3: { _id: 'p3', name: '摩卡', price: 35, addons: [] }
}

function validateOrderItems(items) {
  if (!items || !items.length) return { valid: false, error: '商品不能为空' }
  if (items.length > 10) return { valid: false, error: '单次最多下单 10 件商品' }

  // 校验参数完整性
  for (const item of items) {
    if (!item.productId || !item.name || !item.quantity) {
      return { valid: false, error: '商品参数不完整' }
    }
    if (
      typeof item.quantity !== 'number' ||
      item.quantity <= 0 ||
      !Number.isInteger(item.quantity)
    ) {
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

// ===== 测试订单金额校验（服务端 DB 价格验证） =====
console.log('\n📋 订单金额校验测试（服务端 DB 价格验证）:')

function testOrderValidation() {
  // 有效商品（含加料）
  const validItems = [
    { productId: 'p1', name: '冰美式', quantity: 2, subtotal: 50, specs: { addons: [] } },
    { productId: 'p2', name: '拿铁', quantity: 1, subtotal: 30, specs: { addons: [] } },
    { productId: 'p1', name: '冰美式', quantity: 1, subtotal: 28, specs: { addons: ['加浓缩'] } } // 25+3=28
  ]
  const result = validateOrderItems(validItems)
  assertEqual(result.valid, true, '有效商品通过（含加料）')
  assertEqual(result.totalAmount, 108, '总金额计算正确: 25*2 + 30*1 + 28*1 = 108')

  // 空数组
  assertEqual(validateOrderItems([]).valid, false, '空商品数组校验失败')

  // 超过 10 件
  const manyItems = Array.from({ length: 11 }, (_, i) => ({
    productId: 'p1',
    name: '冰美式',
    quantity: 1,
    subtotal: 25,
    specs: { addons: [] }
  }))
  assertEqual(validateOrderItems(manyItems).valid, false, '超过 10 件商品校验失败')

  // 价格篡改（客户端传入 subtotal 低于服务端计算值）
  assertEqual(
    validateOrderItems([
      {
        productId: 'p1',
        name: '冰美式',
        quantity: 1,
        subtotal: 1,
        specs: { addons: [] }
      }
    ]).valid,
    false,
    '价格篡改校验失败（subtotal 过低）'
  )

  // 商品不存在
  assertEqual(
    validateOrderItems([
      {
        productId: 'fake',
        name: '假商品',
        quantity: 1,
        subtotal: 10,
        specs: { addons: [] }
      }
    ]).valid,
    false,
    '不存在的商品校验失败'
  )

  // 非整数数量
  assertEqual(
    validateOrderItems([
      {
        productId: 'p1',
        name: '冰美式',
        quantity: 1.5,
        subtotal: 37.5,
        specs: { addons: [] }
      }
    ]).valid,
    false,
    '非整数数量校验失败'
  )

  // 零数量
  assertEqual(
    validateOrderItems([
      {
        productId: 'p1',
        name: '冰美式',
        quantity: 0,
        subtotal: 0,
        specs: { addons: [] }
      }
    ]).valid,
    false,
    '零数量校验失败'
  )

  // 商品名称不匹配（客户端篡改）
  assertEqual(
    validateOrderItems([
      {
        productId: 'p1',
        name: '虚假美式',
        quantity: 1,
        subtotal: 25,
        specs: { addons: [] }
      }
    ]).valid,
    false,
    '商品名称不匹配校验失败'
  )
}

testOrderValidation()

// ===== 总结 =====
console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)

process.exit(failed > 0 ? 1 : 0)
