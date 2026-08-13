// guide.js — 首次使用引导组件（修复：缓存 key 与 cache.js 一致）
const GUIDE_CACHE_KEY = 'youth_cache_guideShown'

Component({
  properties: { show: { type: Boolean, value: false } },
  data: { step: 1, total: 3 },
  lifetimes: {
    attached() {
      this.setData({ step: 1 })
    }
  },
  methods: {
    next() {
      if (this.data.step < this.data.total) {
        this.setData({ step: this.data.step + 1 })
      } else {
        this.finish()
      }
    },
    finish() {
      // 修复：使用与 cache.js 一致的 key（带 PREFIX）
      try { wx.setStorageSync(GUIDE_CACHE_KEY, { data: true, time: Date.now() }) } catch (e) {}
      this.setData({ show: false })
      this.triggerEvent('finish')
    },
    skip() { this.finish() }
  }
})