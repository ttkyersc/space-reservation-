/**
 * announcement-validation.test.js — 公告创建/更新服务端校验逻辑单元测试
 * 模拟 adminService.handleCreateAnnouncement / handleUpdateAnnouncement 的校验规则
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

// ===== 模拟创建公告校验（与 adminService.handleCreateAnnouncement 一致） =====
function validateCreate(raw) {
  const title = String((raw && raw.title) || '').trim()
  const content = String((raw && raw.content) || '').trim()
  if (!title) return { ok: false, message: '公告标题不能为空' }
  if (title.length > 50) return { ok: false, message: '标题不能超过50字' }
  if (!content) return { ok: false, message: '公告内容不能为空' }
  if (content.length > 5000) return { ok: false, message: '内容不能超过5000字' }
  return { ok: true, data: { title, content, isTop: !!(raw && raw.isTop) } }
}

// ===== 模拟更新公告校验（仅校验传入字段） =====
function validateUpdate(data) {
  const d = data || {}
  if (d.title !== undefined) {
    const title = String(d.title || '').trim()
    if (!title) return { ok: false, message: '公告标题不能为空' }
    if (title.length > 50) return { ok: false, message: '标题不能超过50字' }
    d.title = title
  }
  if (d.content !== undefined) {
    const content = String(d.content || '').trim()
    if (!content) return { ok: false, message: '公告内容不能为空' }
    if (content.length > 5000) return { ok: false, message: '内容不能超过5000字' }
    d.content = content
  }
  return { ok: true, data: d }
}

console.log('\n📋 公告创建校验测试:')

function testCreate() {
  assertEqual(validateCreate(null).ok, false, '空数据拒绝')
  assertEqual(validateCreate({}).ok, false, '无字段拒绝')
  assertEqual(validateCreate({ title: '  ', content: '内容' }).ok, false, '空标题拒绝')
  assertEqual(validateCreate({ title: '标题', content: '  ' }).ok, false, '空内容拒绝')
  assertEqual(
    validateCreate({ title: 'x'.repeat(51), content: '内容' }).ok,
    false,
    '标题超50字拒绝'
  )
  assertEqual(
    validateCreate({ title: '标题', content: 'x'.repeat(5001) }).ok,
    false,
    '内容超5000字拒绝'
  )
  const ok = validateCreate({ title: ' 有效标题 ', content: ' 公告内容 ', isTop: true })
  assertEqual(ok.ok, true, '有效公告通过')
  assertEqual(ok.data.title, '有效标题', '标题去除首尾空格')
  assertEqual(ok.data.isTop, true, '置顶标记保留')
}

console.log('\n📋 公告更新校验测试:')

function testUpdate() {
  // 只更新置顶 → 不校验文本
  assertEqual(validateUpdate({ isTop: true }).ok, true, '仅置顶更新通过')
  // 更新标题
  assertEqual(validateUpdate({ title: '' }).ok, false, '更新空标题拒绝')
  assertEqual(validateUpdate({ title: '新标题' }).ok, true, '更新有效标题通过')
  // 更新内容
  assertEqual(validateUpdate({ content: '新内容' }).ok, true, '更新有效内容通过')
  assertEqual(validateUpdate({ content: 'x'.repeat(5001) }).ok, false, '更新超长内容拒绝')
}

testCreate()
testUpdate()

console.log(`\n${'='.repeat(40)}`)
console.log(`测试结果: ${passed} 通过, ${failed} 失败`)
console.log(`${'='.repeat(40)}\n`)
process.exit(failed > 0 ? 1 : 0)
