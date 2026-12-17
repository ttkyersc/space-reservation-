const { withLoading } = require('../../../utils/loading')
const { enableShareMenu } = require('../../../utils/util')
const { formatTimeDisplay } = require('../../../utils/time')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'detail',
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    announcement: null
  },

  onLoad(options) {
    enableShareMenu() // 右上角菜单显示「转发给朋友」+「分享到朋友圈」
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    if (options.id) {
      this.loadData(options.id)
    } else {
      // 修复：没有传ID时，加载最新公告
      this.loadLatest()
    }
  },

  /** 加载最新公告 */
  async loadLatest() {
    try {
      const res = await api.getAnnouncements()
      const list = res.data || []
      if (list.length > 0) {
        this.loadData(list[0]._id)
      } else {
        this.setData({ _loading: false, _error: true, _errorMessage: '暂无公告' })
      }
    } catch (e) {
      this.setData({ _loading: false, _error: true, _errorMessage: '加载失败' })
    }
  },

  async loadData(id) {
    await withLoading(this, 'detail', async () => {
      const res = await api.getAnnouncementById(id)
      const announcement = res.data
      if (announcement) {
        announcement._createTime = formatTimeDisplay(announcement.createTime)
      }
      this.setData({ announcement })
    })
  },

  onShareAppMessage() {
    const a = this.data.announcement
    return {
      title: a ? a.title : '梅林青年共创空间公告',
      path: `pages/other/announcementDetail/announcementDetail?id=${a?._id}`,
      imageUrl: '/images/logo.png'
    }
  },

  /** 分享到朋友圈（仅 Android + 正式版可见；query 只支持 key=value） */
  onShareTimeline() {
    const a = this.data.announcement
    const share = {
      title: a ? a.title : '梅林青年共创空间公告'
    }
    if (a && a._id) share.query = `id=${a._id}`
    return share
  }
})
