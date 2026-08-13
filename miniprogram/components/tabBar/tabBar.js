// tabBar.js — 自定义 TabBar 组件（带图标弹跳动画）
Component({
  properties: {
    current: { type: Number, value: 0 }
  },
  data: {
    list: [
      { text: '首页', iconPath: '/images/tab_home.png', selectedIconPath: '/images/tab_home_active.png', pagePath: '/pages/index/index' },
      { text: '活动', iconPath: '/images/tab_events.png', selectedIconPath: '/images/tab_events_active.png', pagePath: '/pages/events/events' },
      { text: '咖啡', iconPath: '/images/tab_cafe.png', selectedIconPath: '/images/tab_cafe_active.png', pagePath: '/pages/cafe/cafe' },
      { text: '我的', iconPath: '/images/tab_profile.png', selectedIconPath: '/images/tab_profile_active.png', pagePath: '/pages/profile/profile' }
    ],
    // 当前弹跳的图标索引（用于动画）
    _bouncingIndex: -1
  },
  methods: {
    onTabTap(e) {
      const index = e.currentTarget.dataset.index
      const item = this.data.list[index]
      if (index === this.data.current) return
      
      // 触发弹跳动画
      this.setData({ _bouncingIndex: index })
      if (this._bounceTimer) clearTimeout(this._bounceTimer)
      this._bounceTimer = setTimeout(() => {
        this.setData({ _bouncingIndex: -1 })
        this._bounceTimer = null
      }, 400)
      
      // 切换页面
      wx.switchTab({ url: item.pagePath })
    }
  }
})