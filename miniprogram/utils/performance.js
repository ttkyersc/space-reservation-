/**
 * performance.js — 性能监控工具
 * 监控页面加载耗时、内存使用、网络请求等关键指标
 * 仅在开发环境或开启调试时启用
 */

const PERF_KEY = 'youth_cache_perf_logs'
const MAX_LOG_ENTRIES = 100

/** 是否启用性能监控 */
let _enabled = false
/** 防止 Page 被多次劫持 */
let _pageHooked = false

/**
 * 启用性能监控（建议在 app.onLaunch 中调用）
 * @param {Object} options
 * @param {boolean} options.logToConsole - 是否打印到控制台（默认 true）
 * @param {boolean} options.logToStorage - 是否存储到本地（默认 false）
 */
function enable(options = {}) {
  if (_enabled) return // 修复：防止重复启用
  _enabled = true
  const { logToConsole = true, logToStorage = false } = options

  // 监听内存警告
  wx.onMemoryWarning(function () {
    const msg = `[Perf] 内存警告！当前内存使用过高`
    console.warn(msg)
    if (logToStorage) _saveLog({ type: 'memory_warning', msg, time: Date.now() })
  })

  // 监听网络变化
  wx.onNetworkStatusChange(function (res) {
    if (logToConsole) {
      console.log(
        `[Perf] 网络状态变化: isConnected=${res.isConnected}, networkType=${res.networkType}`
      )
    }
  })

  // 记录启动耗时
  const launchInfo = wx.getLaunchOptionsSync()
  if (logToConsole) {
    console.log(`[Perf] 小程序启动场景: ${launchInfo.scene}`)
    console.log(
      `[Perf] 基础库版本: ${wx.getAppBaseInfo ? wx.getAppBaseInfo().SDKVersion : 'unknown'}`
    )
  }

  // 劫持 Page 构造函数，自动记录页面加载耗时
  _hookPageLifecycle()

  if (logToConsole) {
    console.log('[Perf] 性能监控已启用')
  }
}

/**
 * 记录页面加载性能
 */
function recordPagePerf(pageName, duration) {
  if (!_enabled) return
  const info = {
    type: 'page_load',
    page: pageName,
    duration: Math.round(duration),
    time: Date.now(),
    memory: _getMemoryInfo()
  }
  console.log(`[Perf] 页面 ${pageName} 加载耗时: ${duration}ms`)
  return info
}

/**
 * 获取当前内存信息
 */
function _getMemoryInfo() {
  try {
    const info = wx.getPerformance ? wx.getPerformance() : null
    if (info && info.memory) {
      return {
        used: info.memory.usedSize || 0,
        total: info.memory.totalSize || 0,
        limit: info.memory.limitedSize || 0
      }
    }
  } catch (e) {
    /* ignore */
  }
  return null
}

/**
 * 劫持 Page 生命周期，自动记录加载耗时
 * 修复：防止多次劫持
 */
function _hookPageLifecycle() {
  if (_pageHooked) return
  _pageHooked = true
  const originalPage = Page
  // 性能监控需要劫持全局 Page 构造器以记录页面加载耗时（小程序运行时允许），此处有意修改全局
  // eslint-disable-next-line no-global-assign
  Page = function (config) {
    const originalOnLoad = config.onLoad
    const originalOnShow = config.onShow
    // 修复：从 getCurrentPages 获取页面路由，替代从未设置的 config._pageName
    function getPageName() {
      try {
        const pages = getCurrentPages()
        const page = pages[pages.length - 1]
        return page ? page.route || 'unknown' : 'unknown'
      } catch {
        return 'unknown'
      }
    }

    config.onLoad = function (options) {
      this._perfStartTime = Date.now()
      this._perfPageName = getPageName()
      if (originalOnLoad) return originalOnLoad.call(this, options)
    }

    config.onShow = function () {
      if (this._perfStartTime) {
        const duration = Date.now() - this._perfStartTime
        recordPagePerf(this._perfPageName || getPageName(), duration)
        this._perfStartTime = null
      }
      if (originalOnShow) return originalOnShow.call(this)
    }

    return originalPage(config)
  }
}

/**
 * 保存性能日志到本地存储
 */
function _saveLog(log) {
  try {
    let logs = wx.getStorageSync(PERF_KEY) || []
    logs.push(log)
    if (logs.length > MAX_LOG_ENTRIES) {
      logs = logs.slice(-MAX_LOG_ENTRIES)
    }
    wx.setStorageSync(PERF_KEY, logs)
  } catch (e) {
    /* ignore */
  }
}

/**
 * 获取历史性能日志
 */
function getPerfLogs() {
  try {
    return wx.getStorageSync(PERF_KEY) || []
  } catch {
    return []
  }
}

/**
 * 清除性能日志
 */
function clearPerfLogs() {
  try {
    wx.removeStorageSync(PERF_KEY)
  } catch (e) {
    /* ignore */
  }
}

module.exports = {
  enable,
  recordPagePerf,
  getPerfLogs,
  clearPerfLogs
}
