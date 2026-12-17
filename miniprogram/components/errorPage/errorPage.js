Component({
  properties: { errMsg: { type: String, value: '网络异常，请稍后重试' } },
  methods: {
    onRetry() {
      this.triggerEvent('retry')
    },
    onBack() {
      wx.switchTab({ url: '/pages/index/index' })
    }
  }
})
