// plumBlossom.js — 梅花飘落装饰动画组件
//
// 性能设计（低 CPU）：
//   1. 纯 CSS animation：动画完全由渲染层合成器执行，不经过 JS 主线程，无 setData 逐帧刷新
//   2. 固定 8 片花瓣：WXML 静态渲染 8 个节点，随机参数（位置/时长/延迟/尺寸/透明度）
//      只在 attached 时生成一次，动画期间零 JS 开销
//   3. 页面隐藏自动暂停：通过 hide()/show() 控制 animation-play-state，
//      小程序退后台时不再占渲染资源
//   4. 仅 transform/opacity：这些属性走合成器线程，不触发重排重绘
Component({
  properties: {
    // 花瓣数量（建议 4-12，默认 8）
    count: { type: Number, value: 8 },
    // 动画是否播放（页面 onHide 时传 false 可暂停）
    playing: { type: Boolean, value: true }
  },

  data: {
    petals: []
  },

  lifetimes: {
    attached() {
      // ⭐ 低端设备自动降低花瓣数量（一次性判断，零持续开销）
      let count = this.data.count
      try {
        const info = wx.getDeviceInfo()
        const bl = info && info.benchmarkLevel
        if (typeof bl === 'number' && bl <= 3) count = Math.min(count, 4)
      } catch (e) {
        /* 兼容旧基础库 */
      }
      this._buildPetals(count)
    }
  },

  methods: {
    /** 生成花瓣参数（仅一次，之后交给 CSS 动画） */
    _buildPetals(count) {
      const n = Math.min(Math.max(count || 8, 1), 16)
      const petals = []
      for (let i = 0; i < n; i++) {
        petals.push({
          id: `p${i}`,
          // 水平起始位置（5% ~ 95%）
          left: `${Math.round((5 + Math.random() * 90) * 10) / 10}%`,
          // 尺寸 14~26rpx
          size: `${Math.round(14 + Math.random() * 12)}rpx`,
          // 单次下落时长 8~15s（缓慢，长周期更省渲染）
          duration: `${Math.round(8 + Math.random() * 7)}s`,
          // 错峰延迟 0~10s
          delay: `${Math.round(Math.random() * 10 * 10) / 10}s`,
          // 透明度 0.5~0.9
          opacity: Math.round((0.5 + Math.random() * 0.4) * 100) / 100,
          // 旋转角度差异
          rotate: `${Math.round(Math.random() * 360)}deg`
        })
      }
      this.setData({ petals })
    }
  }
})
