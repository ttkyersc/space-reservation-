/**
 * privacy.js — 小程序隐私授权适配（基础库 2.32.3+）
 *
 * 自 2023.9 起，微信要求隐私接口（chooseAvatar / chooseMedia 等）在调用前：
 *   1. mp 后台「用户隐私保护指引」声明对应接口（平台配置，已声明）
 *   2. app.json 开启 "__usePrivacyCheck__": true（前端开关）
 *   3. 用户同意隐私授权（微信自动弹窗 / requirePrivacyAuthorize 触发）
 *
 * 本模块提供统一守卫：隐私接口调用前先确保已授权，避免「点击无响应/相册打不开」。
 * 低版本基础库（<2.32.3）无隐私检查机制，直接放行。
 */

/**
 * 确保已获得隐私授权
 * @returns {Promise<boolean>} true=可继续调用隐私接口；false=用户拒绝授权
 */
function ensurePrivacyAuthorized() {
  return new Promise(resolve => {
    // 低版本基础库无隐私检查机制，直接放行
    if (!wx.getPrivacySetting || !wx.requirePrivacyAuthorize) {
      resolve(true)
      return
    }
    wx.getPrivacySetting({
      success: res => {
        if (res.needAuthorization) {
          // 需要授权：触发系统隐私授权弹窗（app.json 已开启 __usePrivacyCheck__，
          // 未注册 onNeedPrivacyAuthorization 时微信自动弹默认隐私弹窗）
          wx.requirePrivacyAuthorize({
            success: () => resolve(true),
            fail: () => resolve(false) // 用户拒绝授权
          })
        } else {
          resolve(true) // 已授权或无需授权
        }
      },
      fail: () => resolve(true) // 查询失败不阻塞，交由系统处理
    })
  })
}

module.exports = { ensurePrivacyAuthorized }