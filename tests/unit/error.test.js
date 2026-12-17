/**
 * error.js 单元测试
 * 测试错误分类、友好提示等
 */

// 模拟微信小程序环境
global.wx = {
  showToast: () => {},
  showModal: () => {}
}

const { catchError, handlePageError, ERROR_TYPES } = require('../../miniprogram/utils/error')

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

// ===== 测试 catchError 包装器 =====
console.log('\n📋 catchError 测试:')

function testCatchError() {
  // 正常执行
  const fn1 = catchError(async () => 'success', { showToast: false })
  fn1().then(res => {
    assertEqual(res, 'success', '正常执行返回原始结果')
  })

  // 异常捕获
  const fn2 = catchError(
    async () => {
      throw new Error('timeout')
    },
    { errorType: 'network', showToast: false }
  )
  fn2().then(res => {
    assert(!res.success, '异常时返回 success: false')
    assertEqual(res.error.type, 'network', '异常类型为 network')
    assert(res.error.message.includes('网络'), '网络异常提示包含"网络"')
  })

  // 数据库错误
  const fn3 = catchError(
    async () => {
      throw new Error('数据库操作失败')
    },
    { errorType: 'database', showToast: false }
  )
  fn3().then(res => {
    assert(!res.success, '数据库异常时返回 success: false')
    assertEqual(res.error.type, 'database', '异常类型为 database')
  })

  // 冲突错误
  const fn4 = catchError(
    async () => {
      throw new Error('该时段已被预约')
    },
    { errorType: 'conflict', showToast: false }
  )
  fn4().then(res => {
    assert(!res.success, '冲突异常时返回 success: false')
    assertEqual(res.error.type, 'conflict', '异常类型为 conflict')
  })
}

testCatchError()

// ===== 测试 ERROR_TYPES 常量 =====
console.log('\n📋 ERROR_TYPES 测试:')

function testErrorTypes() {
  assertEqual(ERROR_TYPES.NETWORK, 'network', 'ERROR_TYPES.NETWORK 正确')
  assertEqual(ERROR_TYPES.AUTH, 'auth', 'ERROR_TYPES.AUTH 正确')
  assertEqual(ERROR_TYPES.DATABASE, 'database', 'ERROR_TYPES.DATABASE 正确')
  assertEqual(ERROR_TYPES.CONFLICT, 'conflict', 'ERROR_TYPES.CONFLICT 正确')
  assertEqual(ERROR_TYPES.UNKNOWN, 'unknown', 'ERROR_TYPES.UNKNOWN 正确')
}

testErrorTypes()

// ===== 总结 =====
console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)

process.exit(failed > 0 ? 1 : 0)
