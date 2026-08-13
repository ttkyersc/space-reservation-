/**
 * errorService — 错误监控服务
 * 接收前端上报的错误，存入 error_logs 集合，方便排查生产问题
 * 注意：此云函数本身不抛异常，防止递归死循环
 */
process.env.TZ = 'Asia/Shanghai'
const cloud = require('wx-server-sdk')
cloud.init()
const db = cloud.database()

exports.main = async (event) => {
  if (event._warmup) return { success: true }
  const wxContext = cloud.getWXContext()

  try {
    await db.collection('error_logs').add({
      data: {
        _openid: wxContext.OPENID || '',
        error: String(event.error || '').substring(0, 2000),
        stack: String(event.stack || '').substring(0, 5000),
        page: event.page || '',
        action: event.action || '',
        extra: event.extra || {},
        sdkVersion: event.sdkVersion || '',
        createTime: db.serverDate()
      }
    })
    return { success: true }
  } catch (e) {
    // 错误日志上报失败，静默处理，不再递归
    return { success: false }
  }
}