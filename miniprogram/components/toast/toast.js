// toast.js — 自定义 Toast 组件 v1.0
Component({
  properties: {
    message: { type: String, value: '' },
    type: { type: String, value: 'info' },
    duration: { type: Number, value: 2500 }
  },

  data: {
    _visible: false,
    iconMap: {
      success: '✅',
      error: '❌',
      warning: '⚠️',
      info: 'ℹ️'
    }
  },

  methods: {
    /** 显示 Toast */
    show(msg, type, duration) {
      if (this._hideTimer) clearTimeout(this._hideTimer)
      
      this.setData({
        message: msg || this.data.message,
        type: type || this.data.type,
        duration: duration || this.data.duration,
        _visible: true
      })

      this._hideTimer = setTimeout(() => {
        this.hide()
      }, this.data.duration)
    },

    /** 隐藏 Toast */
    hide() {
      this.setData({ _visible: false })
    }
  }
})