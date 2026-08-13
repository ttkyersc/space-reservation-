// loading.js — 全局加载管理 v4.0
// 新增：支持上下文感知的空状态文案（context 参数）

// 缓存最近一次页面实例，避免重复调用 getCurrentPages()（页面切换时自动失效）
let _cachedPage = null
let _cachedPageStackLen = -1

function getPage() {
  const pages = getCurrentPages()
  const len = pages.length
  if (len === 0) {
    _cachedPage = null
    _cachedPageStackLen = -1
    return null
  }
  const top = pages[len - 1]
  // 页面栈长度或顶部页面变化时才刷新缓存
  if (_cachedPage !== top || _cachedPageStackLen !== len) {
    _cachedPage = top
    _cachedPageStackLen = len
  }
  return _cachedPage
}

function showPageLoading(page, type = 'list') {
  if (!page) return
  page.setData({ _loading: true, _loadingType: type, _error: false, _empty: false })
}

function hidePageLoading(page) {
  if (!page) return
  page.setData({ _loading: false })
}

/**
 * 显示空状态
 * @param {Object} page - 页面实例
 * @param {string} type - 空状态类型：noData / noResult / noNetwork / noLogin
 * @param {string} text - 自定义文案（可选，留空则使用上下文感知文案）
 * @param {string} actionText - 操作按钮文字
 * @param {string} context - 上下文：room / booking / event / announcement / points / feedback / general
 */
function showEmpty(page, type = 'noData', text = '', actionText = '', context = 'general') {
  if (!page) return
  page.setData({
    _loading: false,
    _empty: true,
    _emptyType: type,
    _emptyText: text,
    _emptyActionText: actionText,
    _emptyContext: context
  })
}

function showError(page, message = '页面加载失败') {
  if (!page) return
  page.setData({ _loading: false, _error: true, _errorMessage: message })
}

async function withLoading(page, loadingType, fetchFn) {
  showPageLoading(page, loadingType)
  try {
    const result = await fetchFn()
    hidePageLoading(page)
    return result
  } catch (err) {
    showError(page, err.message || '页面加载失败')
    throw err
  }
}

module.exports = { showPageLoading, hidePageLoading, showEmpty, showError, withLoading }