/**
 * bookingService 云函数测试
 * 注意：此测试需要云开发环境，请部署后执行
 *
 * 使用方法：
 * 1. 右键 cloudfunctions/bookingService → 上传并部署
 * 2. 在微信开发者工具中打开控制台
 * 3. 运行以下代码：
 *
 * const test = require('./tests/cloudfunctions/booking.test.js')
 * test.runTests()
 */

const cloud = require('wx-server-sdk')
cloud.init()
const db = cloud.database()
const _ = db.command

async function runTests() {
  console.log('=== bookingService 云函数测试 ===\n')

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

  // 测试冲突检测
  console.log('\n📋 冲突检测测试:')

  try {
    const conflict = await db
      .collection('bookings')
      .where({
        roomId: 'test_room',
        date: '2099-01-01', // 使用未来日期
        status: _.in(['active', 'completed']),
        startTime: _.lt('11:00'),
        endTime: _.gt('10:00')
      })
      .count()

    assert(typeof conflict.total === 'number', '冲突检测返回 count 类型正确')
    console.log(`    当前冲突数: ${conflict.total}`)
  } catch (e) {
    console.error(`  冲突检测异常: ${e.message}`)
  }

  // 测试索引有效性
  console.log('\n📋 索引有效性测试:')

  try {
    const explainResult = await db
      .collection('bookings')
      .where({ date: '2099-01-01', status: _.in(['active', 'completed']) })
      .orderBy('date', 'asc')
      .explain()

    assert(explainResult.indexUsed === true, 'date+status 联合索引已生效')
  } catch (e) {
    console.error(`  索引测试异常: ${e.message}`)
    console.log('  ⚠ 请确保已在数据库控制台创建 date+status 联合索引')
  }

  // 测试分页
  console.log('\n📋 分页查询测试:')

  try {
    const query = db
      .collection('bookings')
      .where({ userId: 'test_user' })
      .orderBy('date', 'desc')
      .orderBy('startTime', 'desc')

    const countRes = await query.count()
    const pageRes = await query.skip(0).limit(20).get()

    assert(typeof countRes.total === 'number', 'count 查询正常')
    assert(Array.isArray(pageRes.data), '分页查询返回数组')
    console.log(`    总记录数: ${countRes.total}, 当前页: ${pageRes.data.length} 条`)
  } catch (e) {
    console.error(`  分页测试异常: ${e.message}`)
  }

  // 总结
  console.log(`\n${'='.repeat(40)}`)
  console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
  console.log(`${'='.repeat(40)}\n`)

  return { passed, failed }
}

module.exports = { runTests }

// 如果直接运行，自动执行测试
if (require.main === module) {
  runTests().then(result => {
    process.exit(result.failed > 0 ? 1 : 0)
  })
}
