const { requestSubscribe, TEMPLATES, isPlaceholderTemplate } = require('../../../utils/message')
Page({
  data: {
    _theme: 'light',
    settings: [
      {
        key: 'booking',
        label: '预约成功通知',
        desc: '预约会议室成功后推送',
        tmplId: TEMPLATES.BOOKING_SUCCESS,
        enabled: false
      },
      {
        key: 'reminder',
        label: '活动提醒通知',
        desc: '报名活动开始前推送',
        tmplId: TEMPLATES.EVENT_REMINDER,
        enabled: false
      },
      {
        key: 'cancel',
        label: '预约取消通知',
        desc: '预约被取消时推送',
        tmplId: TEMPLATES.BOOKING_CANCEL,
        enabled: false
      },
      {
        key: 'penalty',
        label: '爽约提醒通知',
        desc: '被标记爽约时推送',
        tmplId: TEMPLATES.PENALTY_NOTICE,
        enabled: false
      },
      {
        key: 'announcement',
        label: '公告通知',
        desc: '新公告发布时推送',
        tmplId: TEMPLATES.ANNOUNCEMENT,
        enabled: false
      }
    ]
  },
  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.loadSubscriptions()
  },
  onShow() {
    const app = getApp()
    if (this.data._theme !== app.globalData.theme) this.setData({ _theme: app.globalData.theme })
  },
  loadSubscriptions() {
    try {
      const subs = wx.getStorageSync('youth_cache_subscriptions') || {}
      const settings = this.data.settings.map(s => ({ ...s, enabled: !!subs[s.key] }))
      this.setData({ settings })
    } catch (e) {
      /* ignore */
    }
  },
  async onToggle(e) {
    const key = e.currentTarget.dataset.key
    const setting = this.data.settings.find(s => s.key === key)
    if (!setting) return
    if (!setting.enabled) {
      // 修复：模板未配置时给出明确提示
      if (isPlaceholderTemplate(setting.tmplId)) {
        wx.showToast({ title: '该功能尚未配置模板，请联系开发者', icon: 'none' })
        return
      }
      const accepted = await requestSubscribe(setting.tmplId)
      if (accepted) this.saveSubscription(key, true)
      else wx.showToast({ title: '订阅失败，请在设置中开启', icon: 'none' })
    } else {
      this.saveSubscription(key, false)
      wx.showToast({ title: '已关闭通知', icon: 'success' })
    }
  },
  saveSubscription(key, enabled) {
    try {
      const subs = wx.getStorageSync('youth_cache_subscriptions') || {}
      subs[key] = enabled
      wx.setStorageSync('youth_cache_subscriptions', subs)
      const settings = this.data.settings.map(s => ({
        ...s,
        enabled: s.key === key ? enabled : s.enabled
      }))
      this.setData({ settings })
    } catch (e) {
      /* ignore */
    }
  }
})
