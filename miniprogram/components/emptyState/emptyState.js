// emptyState.js — v4.1 趣味插画版 + 上下文感知文案

// 上下文感知文案映射
const CONTEXT_MESSAGES = {
  // 会议室相关
  room: {
    noData: '今天还没有人预约哦\n快来当第一个预约的人吧 🎯',
    noResult: '没有找到这个会议室\n刷新试试 🔄'
  },
  // 预约相关
  booking: {
    noData: '还没有预约记录\n去首页选个会议室吧 📋',
    noResult: '没有找到匹配的预约'
  },
  // 活动相关
  event: {
    noData: '还没有活动发布\n点击右下角按钮发布第一个活动吧 🚀',
    noResult: '没有找到相关活动\n换个关键词试试 🔍'
  },
  // 公告相关
  announcement: {
    noData: '暂无公告\n管理员很快就会发布啦 📢',
    noResult: '没有找到相关公告'
  },
  // 积分相关
  points: {
    noData: '还没有积分记录\n签到或参加活动获取积分吧 ⭐'
  },
  // 反馈相关
  feedback: {
    noData: '还没有提交过反馈'
  },
  // 通用
  general: {
    noData: '这里空空的...\n快去创造点什么吧 ✨',
    noResult: '翻遍了每个角落\n都没找到相关内容 🔍',
    noNetwork: '网络信号飘走了\n下拉刷新试试 📡',
    noLogin: '登录后解锁更多精彩 👋'
  }
}

Component({
  properties: {
    type: { type: String, value: 'noData' },
    text: { type: String, value: '' },
    actionText: { type: String, value: '' },
    context: { type: String, value: 'general' }
  },
  data: {
    iconMap: {
      noData: '🏠',
      noResult: '🕵️',
      noNetwork: '📡',
      noLogin: '👤'
    },
    defaultText: {
      noData: '这里空空的...\n快去创造点什么吧 ✨',
      noResult: '翻遍了每个角落\n都没找到相关内容 🔍',
      noNetwork: '网络信号飘走了\n下拉刷新试试 📡',
      noLogin: '登录后解锁更多精彩 👋'
    },
    decorIcon: {
      noData: '✨',
      noResult: '🔦',
      noNetwork: '🛰️',
      noLogin: '🔓'
    },
    _displayText: ''
  },
  observers: {
    'text, context, type': function () {
      this._updateDisplayText()
    }
  },
  lifetimes: {
    attached() {
      this._updateDisplayText()
    }
  },
  methods: {
    /** 选择最佳文案：优先使用传入 text，其次使用上下文感知文案，最后使用默认文案 */
    _updateDisplayText() {
      const { text, context, type } = this.data
      if (text) {
        this.setData({ _displayText: text })
        return
      }
      // 尝试从上下文映射中获取
      const ctxMessages = CONTEXT_MESSAGES[context]
      if (ctxMessages && ctxMessages[type]) {
        this.setData({ _displayText: ctxMessages[type] })
        return
      }
      // 回退到默认文案
      this.setData({ _displayText: this.data.defaultText[type] || this.data.defaultText.noData })
    },
    onAction() {
      this.triggerEvent('action')
    }
  }
})
