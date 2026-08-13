// message.js — 微信订阅消息推送
const { CONFIG, getTemplateId } = require("./config")


// 模板ID已迁移到 config.js 的 CONFIG.templates
const TEMPLATES = {
  BOOKING_SUCCESS: CONFIG.templates.BOOKING_SUCCESS,
  EVENT_REMINDER: CONFIG.templates.EVENT_REMINDER,
  BOOKING_CANCEL: CONFIG.templates.BOOKING_CANCEL,
  PENALTY_NOTICE: CONFIG.templates.PENALTY_NOTICE,
  ANNOUNCEMENT: CONFIG.templates.ANNOUNCEMENT,
  ORDER_NEW: CONFIG.templates.ORDER_NEW
}

// 占位模板 ID 检测（未配置真实模板时跳过，避免请求失败/空弹窗）
function isPlaceholderTemplate(tmplId) {
  return !tmplId || tmplId.startsWith('模板ID') || tmplId.includes('环境ID')
}

async function requestSubscribe(tmplId) {
  if (isPlaceholderTemplate(tmplId)) return false
  try {
    const res = await wx.requestSubscribeMessage({ tmplIds: [tmplId] })
    return res[tmplId] === 'accept'
  } catch (err) {
    // Subscribe request failed
    return false
  }
}

async function sendMessage(params) {
  try {
    await wx.cloud.callFunction({ name: 'adminService', data: { action: 'sendMessage', ...params } })
  } catch (err) {
    console.error('Send message failed:', err)
  }
}

module.exports = { requestSubscribe, sendMessage, TEMPLATES, isPlaceholderTemplate }