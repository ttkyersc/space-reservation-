// auth.js — 统一权限校验工具
const { showToast } = require('./util')

/**
 * 检查当前用户是否为管理员
 * @param {Function} [onFail] 校验失败时的回调（默认跳回上一页）
 * @returns {boolean} 是否通过
 */
function checkAdminAuth(onFail) {
  const app = getApp()
  const user = app.globalData && app.globalData.userInfo
  if (!user || user.role !== 'admin') {
    showToast('无权限')
    if (typeof onFail === 'function') {
      onFail()
    } else {
      setTimeout(() => wx.navigateBack(), 1500)
    }
    return false
  }
  return true
}

/**
 * 检查当前用户是否已登录
 * @returns {boolean} 是否已登录
 */
function checkLogin() {
  const app = getApp()
  return !!(app.globalData && app.globalData.userInfo)
}

/**
 * 检查是否已绑定手机号
 * @returns {boolean} 是否已绑定
 */
function checkPhoneBound() {
  const app = getApp()
  const user = app.globalData && app.globalData.userInfo
  return !!(user && user.phone)
}

module.exports = { checkAdminAuth, checkLogin, checkPhoneBound }