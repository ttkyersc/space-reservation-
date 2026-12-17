const { withLoading, showEmpty } = require('../../../utils/loading')
const { showToast, showModal } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    announcements: [],
    title: '',
    content: '',
    showForm: false
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadData()
  },

  async loadData() {
    await withLoading(this, 'list', async () => {
      const res = await api.getAnnouncements()
      this.setData({ announcements: res.data || [] })
      if (res.data.length === 0) showEmpty(this, 'noData', '暂无公告')
    })
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  onToggleForm() {
    this.setData({ showForm: !this.data.showForm })
  },
  onTitleInput(e) {
    this.setData({ title: e.detail.value })
  },
  onContentInput(e) {
    this.setData({ content: e.detail.value })
  },

  async onCreate() {
    if (!this.data.title.trim() || !this.data.content.trim()) {
      showToast('请填写完整')
      return
    }
    const res = await api.createAnnouncement({
      title: this.data.title.trim(),
      content: this.data.content.trim(),
      isTop: false
    })
    if (res.success) {
      showToast('发布成功', 'success')
      this.setData({ showForm: false, title: '', content: '' })
      this.loadData()
    }
  },

  async onToggleTop(e) {
    const { id, top } = e.currentTarget.dataset
    await api.updateAnnouncement(id, { isTop: !top })
    showToast(top ? '已取消置顶' : '已置顶', 'success')
    this.loadData()
  },

  async onDelete(e) {
    const id = e.currentTarget.dataset.id
    const confirmed = await showModal('删除公告', '确定删除？')
    if (confirmed) {
      await api.deleteAnnouncement(id)
      showToast('已删除', 'success')
      this.loadData()
    }
  }
})
