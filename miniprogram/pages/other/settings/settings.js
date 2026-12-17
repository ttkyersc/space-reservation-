const { clearAllCache } = require('../../../utils/cache')
const { showToast, showModal, safeNavigateTo } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: { _theme: 'light', cacheSize: '计算中...' },
  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.calcCacheSize()
  },
  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
  },
  calcCacheSize() {
    try {
      const info = wx.getStorageInfoSync()
      this.setData({ cacheSize: `${(info.currentSize || 0).toFixed(1)} KB` })
    } catch (e) {
      this.setData({ cacheSize: '未知' })
    }
  },
  onClearCache() {
    showModal('清理缓存', '确定要清除所有本地缓存吗？').then(confirmed => {
      if (confirmed) {
        clearAllCache()
        showToast('缓存已清理', 'success')
        this.calcCacheSize()
      }
    })
  },
  /** 注销账户（修复：清理全局会话 + 本地缓存） */
  async onDeleteAccount() {
    const confirmed = await showModal(
      '注销账户',
      '确定要注销账户吗？\n\n注销后：\n1. 个人信息将被匿名化处理\n2. 头像、昵称、手机号将被清除\n3. 但预约记录、活动报名记录等将保留以保持数据完整性\n\n此操作不可撤销！'
    )
    if (!confirmed) return

    const secondConfirm = await showModal('再次确认', '请确认您已阅读以上说明，确定要注销账户？')
    if (!secondConfirm) return

    try {
      const res = await api.deleteMyAccount()
      if (res.success) {
        // 修复：清理全局会话，防止用户继续操作已注销账号
        const app = getApp()
        app.globalData.userInfo = null
        app.globalData.openid = null
        app.globalData.pendingOpenid = null
        if (app.clearUserInfoCache) app.clearUserInfoCache()
        clearAllCache()

        showToast('账户已注销', 'success')
        setTimeout(() => {
          wx.reLaunch({ url: '/pages/index/index' })
        }, 1500)
      }
    } catch (err) {
      showToast(err.message || '注销失败，请重试', 'none')
    }
  },
  goTo(e) {
    // 修复：统一走 safeNavigateTo，超过页面栈上限时自动 redirectTo
    safeNavigateTo(e.currentTarget.dataset.url)
  },
  onAbout() {
    safeNavigateTo('/pages/other/about/about')
  },
  onPrivacy() {
    safeNavigateTo('/pages/other/privacy/privacy')
  },
  onAgreement() {
    safeNavigateTo('/pages/other/agreement/agreement')
  },
  onNotification() {
    safeNavigateTo('/pages/other/notificationSettings/notificationSettings')
  }
})
