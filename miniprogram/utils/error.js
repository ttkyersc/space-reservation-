// error.js — 统一错误处理
// 说明：错误上报统一走 app.onError → errorService 云函数（服务端权限写入 error_logs，避免前端权限拒绝）

const ERROR_TYPES = {
  NETWORK: 'network',
  AUTH: 'auth',
  DATABASE: 'database',
  VALIDATION: 'validation',
  CONFLICT: 'conflict',
  QUOTA: 'quota',
  UNKNOWN: 'unknown'
}

/**
 * 统一错误处理包装器
 * @param {Function} asyncFn - 异步函数
 * @param {{errorType?: string, showToast?: boolean}} options - 配置项
 * @returns {Function} 包装后的函数，返回 {success, data, error}
 */
function catchError(asyncFn, options = {}) {
  return async function (...args) {
    try {
      return await asyncFn.apply(this, args)
    } catch (err) {
      const errorInfo = classifyError(err, options.errorType)
      if (options.showToast !== false) showUserFriendlyMessage(errorInfo)
      return { success: false, error: errorInfo }
    }
  }
}

/**
 * 错误分类
 * @param {Error|string} err - 错误对象或消息
 * @param {string} [defaultType] - 默认类型
 * @returns {{type: string, message: string, detail: string}}
 */
function classifyError(err, defaultType) {
  const msg = err.message || err.errMsg || String(err)
  if (msg.includes('timeout') || msg.includes('网络') || msg.includes('request:fail')) {
    return { type: ERROR_TYPES.NETWORK, message: '网络连接异常，请检查网络后重试', detail: msg }
  }
  if (msg.includes('权限') || msg.includes('Permission') || msg.includes('401')) {
    return { type: ERROR_TYPES.AUTH, message: '您没有权限执行此操作', detail: msg }
  }
  if (msg.includes('冲突') || msg.includes('已预约')) {
    return { type: ERROR_TYPES.CONFLICT, message: '该时段已被预约，请选择其他时间', detail: msg }
  }
  if (msg.includes('已满') || msg.includes('quota') || msg.includes('上限')) {
    return { type: ERROR_TYPES.QUOTA, message: '名额已满，无法继续报名', detail: msg }
  }
  return { type: defaultType || ERROR_TYPES.UNKNOWN, message: '系统繁忙，请稍后再试', detail: msg }
}

function showUserFriendlyMessage(info) {
  switch (info.type) {
    case ERROR_TYPES.NETWORK:
      wx.showToast({ icon: 'none', title: '网络开小差了，请稍后重试' })
      break
    case ERROR_TYPES.AUTH:
      wx.showModal({ title: '权限不足', content: info.message, showCancel: false })
      break
    case ERROR_TYPES.CONFLICT:
      wx.showToast({ icon: 'none', title: info.message })
      break
    default:
      wx.showToast({ icon: 'none', title: info.message })
  }
}

function handlePageError(err) {
  const info = classifyError(err)
  const pages = getCurrentPages()
  const page = pages[pages.length - 1]
  if (page) page.setData({ pageError: true, pageErrorMessage: info.message })
}

module.exports = { catchError, handlePageError, ERROR_TYPES }