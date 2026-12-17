const { withLoading, showEmpty } = require('../../../utils/loading')
const { formatTimeDisplay } = require('../../../utils/time')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    points: 0,
    logs: [],
    totalEarned: 0,
    totalSpent: 0,
    _targetPoints: 0
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._animTimer) {
      clearInterval(this._animTimer)
      this._animTimer = null
    }
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
  },

  /** 数字递增动画（支持小数积分，保留两位小数避免四舍五入跳变）
   * 性能：10 步完成（80ms/步），相比 20 步减半 setData 频率 */
  animatePoints(target) {
    if (target <= 0) return
    const duration = 800
    const steps = 10
    const increment = target / steps
    let current = 0
    let step = 0
    this._animTimer = setInterval(() => {
      step++
      current = Math.min(Math.floor(increment * step * 100) / 100, target)
      this.setData({ points: current })
      if (step >= steps || current >= target) {
        clearInterval(this._animTimer)
        this._animTimer = null
        this.setData({ points: target })
      }
    }, duration / steps)
  },

  async loadData() {
    const app = getApp()
    if (!app.globalData.userInfo) return
    await withLoading(this, 'list', async () => {
      // 修复：走 api.js 统一封装，消除直接调用云函数
      const res = await api.getPointsLog()
      const rawLogs = res.data || []
      const logs = rawLogs.map(l => ({
        ...l,
        _createTime: formatTimeDisplay(l.createTime)
      }))
      const totalEarned = logs.filter(l => l.points > 0).reduce((s, l) => s + l.points, 0)
      const totalSpent = logs.filter(l => l.points < 0).reduce((s, l) => s + Math.abs(l.points), 0)
      const targetPoints = app.globalData.userInfo.points || 0
      this.setData({
        logs,
        totalEarned,
        totalSpent,
        points: 0,
        _targetPoints: targetPoints
      })
      if (logs.length === 0) showEmpty(this, 'noData', '', '', 'points')
      // 数字递增动画
      this.animatePoints(targetPoints)
    })
  }
})
