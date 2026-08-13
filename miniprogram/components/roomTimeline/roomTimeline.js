// roomTimeline.js — 会议室时间轴组件 v5.1
// 横向甘特图布局 + 持续条渲染（精确到分钟，不依赖30分钟槽位）
// 修复：移除重复的 buildBookingBars 逻辑，统一使用 time.js 中的共享函数

const { buildBookingBars } = require('../../utils/time')

Component({
  properties: {
    roomName: { type: String, value: '' },
    timeSlots: { type: Array, value: [] },
    // 注意：bookings 接收的是父组件已通过 buildBookingBars 预计算好的条形坐标数组
    // （含 left/width/startTime/endTime 等），而非原始预约数据
    bookings: { type: Array, value: [] },
    theme: { type: String, value: 'light' },
    roomId: { type: String, value: '' },
    capacity: { type: Number, value: 0 },
    activeCount: { type: Number, value: -1 },
    // 修复：是否为今天，用于判断过去时间槽是否可点击
    isToday: { type: Boolean, value: false }
  },

  data: {
    bookingCount: 0,
    _displayCount: 0,
    _currentTimeLeft: 0,
    _scrollLeft: 0,
    _displaySlots: [],
    _bookingBars: []
  },

  observers: {
    'timeSlots': function(slots) {
      if (!slots || !slots.length) {
        this.setData({ _displaySlots: [], bookingCount: 0 })
        this.updateDisplayCount()
        this.calcCurrentTimePosition()
        return
      }
      const enriched = slots.map(s => ({
        ...s,
        _isHour: s.time.endsWith(':00')
      }))
      this.setData({
        totalCount: slots.length,
        _displaySlots: enriched
      })
      this.calcCurrentTimePosition()
    },
    'bookings': function(bookings) {
      if (!bookings || !bookings.length) {
        this.setData({ _bookingBars: [], bookingCount: 0 })
        this.updateDisplayCount()
        return
      }
      // 修复：父组件已通过 buildBookingBars 预计算好条形数据，直接使用
      // 避免重复调用 buildBookingBars 造成性能浪费
      this.setData({ _bookingBars: bookings, bookingCount: bookings.length })
      this.updateDisplayCount()
    },
    'activeCount': function() {
      this.updateDisplayCount()
    }
  },

  lifetimes: {
    attached() {
      this.calcCurrentTimePosition()
      this.updateDisplayCount()
      // 优化：每分钟检查一次，但仅在当前时间线跨越槽位边界时才更新 DOM
      this._lastSlotIndex = -1
      this._timeTimer = setInterval(() => {
        const now = new Date()
        const currentMinutes = now.getHours() * 60 + now.getMinutes()
        const slotIndex = Math.floor(currentMinutes / 30)
        if (slotIndex !== this._lastSlotIndex) {
          this._lastSlotIndex = slotIndex
          this.calcCurrentTimePosition()
        }
      }, 60000)
    },
    detached() {
      if (this._timeTimer) clearInterval(this._timeTimer)
    }
  },

  methods: {
    /** 更新显示用的计数：优先使用父组件传入的 activeCount，否则用内部 bookingCount */
    updateDisplayCount() {
      const { activeCount, bookingCount } = this.data
      const count = activeCount >= 0 ? activeCount : bookingCount
      this.setData({ _displayCount: count })
    },

    calcCurrentTimePosition() {
      const now = new Date()
      const currentMinutes = now.getHours() * 60 + now.getMinutes()
      const startMinutes = 7 * 60
      const endMinutes = 23 * 60
      const slotWidth = 52
      const minutesPerSlot = 30
      // 修复：动态计算右边界，避免硬编码 1664 在常量变化时失效
      const maxPosition = ((endMinutes - startMinutes) / minutesPerSlot) * slotWidth
      if (currentMinutes < startMinutes) {
        this.setData({ _currentTimeLeft: 0 })
        return
      }
      if (currentMinutes > endMinutes) {
        this.setData({ _currentTimeLeft: maxPosition })
        return
      }
      const elapsed = currentMinutes - startMinutes
      const pixels = (elapsed / minutesPerSlot) * slotWidth
      // 优化：只在像素值变化时 setData，减少不必要渲染
      if (pixels !== this._lastTimeLeft) {
        this._lastTimeLeft = pixels
        this.setData({ _currentTimeLeft: pixels })
      }
      this.scrollToCurrentTime(pixels)
    },

    scrollToCurrentTime(pixels) {
      const query = this.createSelectorQuery()
      query.select('.gantt-scroll').boundingClientRect(rect => {
        if (!rect) return
        const visibleWidth = rect.width
        const targetScrollLeft = Math.max(0, pixels - visibleWidth * 0.2)
        this.setData({ _scrollLeft: targetScrollLeft })
      }).exec()
    },

    /** 点击空闲格子 → 预约 */
    onSlotTap(e) {
      const slot = e.currentTarget.dataset.slot
      if (!slot) return
      // 修复：今日已过去的时间槽不可预约
      if (this.data.isToday) {
        const now = new Date()
        const nowStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        if (slot.time <= nowStr) return
      }
      this.triggerEvent('book', {
        roomName: this.data.roomName,
        roomId: this.data.roomId,
        time: slot.time
      })
    },

    /** 点击持续条 → 显示预约信息 */
    onBarTap(e) {
      const bar = e.currentTarget.dataset.bar
      if (!bar) return
      wx.showToast({
        title: `${bar.userName || '已预约'} ${bar.startTime}-${bar.endTime}`,
        icon: 'none',
        duration: 2000
      })
    },

    onGanttScroll(e) {
      // 预留
    }
  }
})