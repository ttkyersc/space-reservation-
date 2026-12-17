/**
 * shared-logic.test.js — 云函数公共模块（_shared.js 同源）单元测试
 * 覆盖 withRetry 事务重试 / 冲突识别 / safeError 脱敏
 * 运行：node tests/unit/shared-logic.test.js
 */

// ---- 模拟 db 事务环境 ----
let startTransactionCalls = 0

function makeTxn(fn) {
  return {
    collection: () => ({
      add: async () => ({}),
      update: async () => ({}),
      get: async () => ({ data: {} })
    }),
    rollback: async () => {
      startTransactionCalls = 0
    },
    commit: async () => {
      startTransactionCalls = 0
    }
  }
}

const db = {
  startTransaction: async () => {
    startTransactionCalls++
    return makeTxn()
  }
}
global.db = db

const { withRetry, safeError, escapeRegExp } = require('../../cloudfunctions/common/index.js')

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

async function assertRejects(promise, message) {
  try {
    await promise
    failed++
    console.error(`  ✗ ${message}（未抛出异常）`)
  } catch {
    passed++
    console.log(`  ✓ ${message}`)
  }
}

// ===== 测试 withRetry =====
console.log('\n📋 withRetry 测试:')

async function testCommitTrue() {
  const result = await withRetry(db, async t => ({ commit: true, result: 'ok' }))
  assert(result === 'ok', 'commit: true 时返回 result')
}

async function testCommitFalse() {
  const result = await withRetry(db, async () => ({ commit: false, result: 'skip' }))
  assert(result === 'skip', 'commit: false 时回滚并返回 result，不重试')
}

async function testRetryOnConflict() {
  startTransactionCalls = 0
  let attempts = 0
  await withRetry(db, async () => {
    attempts++
    if (attempts < 3) {
      const err = new Error('Transaction conflict')
      err.message = 'Transaction conflict detected'
      throw err
    }
    return { commit: true, result: 'retried-ok' }
  })
  assert(attempts === 3, `事务冲突时自动重试（实际尝试 ${attempts} 次）`)
}

async function testNoRetryOnBusinessError() {
  startTransactionCalls = 0
  let attempts = 0
  await assertRejects(
    withRetry(db, async () => {
      attempts++
      throw new Error('业务错误，不重试')
    }),
    '非冲突错误不重试（尝试 1 次后抛出）'
  )
  assert(attempts === 1, '非冲突错误只尝试 1 次')
}

async function testMaxRetries() {
  startTransactionCalls = 0
  let attempts = 0
  await assertRejects(
    withRetry(db, async () => {
      attempts++
      const err = new Error('conflict again')
      throw err
    }),
    '超过最大重试次数后抛出'
  )
  assert(attempts === 3, '最多重试 3 次（实际尝试 3 次）')
}

// ===== 测试 safeError =====
console.log('\n📋 safeError 测试:')

function testSafeErrorMasksDetail() {
  const out = safeError(new Error('内部错误: /secret/path'), '[test]')
  assert(out.success === false, 'success 为 false')
  assert(out.error === 'SYSTEM_ERROR', 'error 码为 SYSTEM_ERROR')
  assert(out.message === '系统繁忙，请稍后再试', '不泄露内部错误消息（脱敏）')
  assert(!out.message.includes('secret'), '消息中不含内部路径')
}

// ===== 测试 escapeRegExp =====
console.log('\n📋 escapeRegExp 测试:')

function testEscapeRegExp() {
  assert(escapeRegExp('a.b*') === 'a\\.b\\*', '转义 . 和 *')
  assert(escapeRegExp('普通文本') === '普通文本', '普通文本不受影响')
  assert(escapeRegExp('[]()') === '\\[\\]\\(\\)', '转义中括号与括号')
  assert(escapeRegExp('') === '', '空字符串安全')
}

// ===== 执行 =====
async function main() {
  await testCommitTrue()
  await testCommitFalse()
  await testRetryOnConflict()
  await testNoRetryOnBusinessError()
  await testMaxRetries()
  testSafeErrorMasksDetail()
  testEscapeRegExp()

  console.log(`\n========================================`)
  console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
  console.log(`========================================`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => {
  console.error(e)
  process.exit(1)
})
