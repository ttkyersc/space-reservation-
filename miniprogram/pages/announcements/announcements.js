const { withLoading, showEmpty } = require('../../utils/loading')
const { safeNavigateTo } = require('../../utils/util')
const { formatTimeDisplay } = require('../../utils/time')
const api = require('../../utils/api')

Page({
  data: {
    _loading: false, _loadingType: 'list', _empty: false,
    _theme: 'light', _error: false, _errorMessage: '',
    announcements: []
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
    // 全局缓存未过期且页面有数据时，不重复加载
    if (app.getCache && app.getCache('announcements') && this.data.announcements.length > 0) return
    if (this.data.announcements.length === 0) this.loadData()
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  async loadData() {
    await withLoading(this, 'list', async () => {
      const res = await api.getAnnouncements()
      const rawList = res.data || []
      const announcements = rawList.map(a => ({
        ...a,
        _createTime: formatTimeDisplay(a.createTime)
      }))
      this.setData({ announcements })
      if (announcements.length === 0) showEmpty(this, 'noResult', '暂无公告')
      // 写入全局缓存
      try {
        const app = getApp()
        if (app.setCache) app.setCache('announcements', announcements)
      } catch (e) { /* ignore */ }
    })
  },

  goToDetail(e) {
    const id = e.currentTarget.dataset.id
    safeNavigateTo(`/pages/other/announcementDetail/announcementDetail?id=${id}`)
  },

  onShareAppMessage() {
    return { title: '青年社区 - 公告', path: 'pages/announcements/announcements', imageUrl: '/images/logo.png' }
  }
})