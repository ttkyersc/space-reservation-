# ☕ 咖啡点单功能 — 完整设计文档 v1.0

> 适用项目：青年社区小程序（QwPo）
> 分支：feature/cafe-ordering
> 状态：待审阅

---

## 一、TabBar 变更

### 1.1 变更前后对比

| 位置 | 变更前 | 变更后 |
|------|--------|--------|
| Tab 1 | 首页 | 首页（不变） |
| Tab 2 | 活动 | 活动（不变） |
| **Tab 3** | **公告** | **☕ 咖啡** |
| Tab 4 | 我的 | 我的（不变） |

### 1.2 公告迁移方案

公告不再作为 Tab 页面，迁移到「我的」页面：

| 迁移目标 | 展示内容 | 跳转目标 |
|---------|---------|---------|
| **「我的」页面**（菜单区） | 新增"社区公告"菜单项 | 跳转 `announcementDetail` 详情页 |

> **首页公告推送**：暂不实现。后续如需要，可采用一次性弹窗通知推送重要公告，不影响咖啡功能开发。

---

## 二、手机号绑定设计

### 2.1 设计目标

用户使用咖啡功能前必须绑定手机号，用于：
- 取餐时店员核对身份
- 取餐时店员核对身份
- 后续订阅消息通知（可选）
- 防止恶意刷单

### 2.2 绑定流程

```
用户首次进入咖啡 Tab
       │
       ▼
  ┌──────────────────────┐
  │  检查 users.phone     │
  │  是否为空字符串       │
  └──────┬───────────────┘
         │
    ┌────┴────┐
    │         │
  有手机号   无手机号
    │         │
    ▼         ▼
  正常使用  弹出绑定引导页
              │
              ▼
  ┌──────────────────────┐
  │  提示：使用咖啡功能    │
  │  需要绑定手机号       │
  │                      │
  │  ┌────────────────┐  │
  │  │ 获取微信手机号   │  │ ← open-type="getPhoneNumber"
  │  └────────────────┘  │
  │                      │
  │  或点击 [暂不绑定]    │  ← 返回上一页，不能使用咖啡
  └──────────┬───────────┘
             │
             ▼
  ┌──────────────────────┐
  │  用户授权 → 云函数    │
  │  解密手机号           │
  │  → 写入 users.phone  │
  │  → 缓存到全局         │
  └──────────────────────┘
             │
             ▼
          正常使用
```

### 2.3 技术实现

**前端**：微信原生 `open-type="getPhoneNumber"` 按钮

```html
<button open-type="getPhoneNumber" bindgetphonenumber="onGetPhoneNumber">
  获取微信手机号
</button>
```

**云函数**：`userService` 新增 action `bindPhone`

```js
case 'bindPhone':
  return handleBindPhone(event, wxContext)

async function handleBindPhone(event, wxContext) {
  const { userId, phone } = event
  // 校验手机号格式
  if (!/^1[3-9]\d{9}$/.test(phone)) {
    return { success: false, error: 'INVALID_PHONE', message: '手机号格式不正确' }
  }
  // 检查手机号是否已被其他用户绑定
  const exist = await db.collection('users').where({ phone, _id: _.neq(userId) }).get()
  if (exist.data.length > 0) {
    return { success: false, error: 'PHONE_EXISTS', message: '该手机号已被其他账号绑定' }
  }
  // 写入用户记录
  await db.collection('users').doc(userId).update({
    data: { phone }
  })
  return { success: true, message: '绑定成功' }
}
```

### 2.4 校验时机

| 触发点 | 校验方式 | 无手机号时的行为 |
|--------|---------|----------------|
| 进入咖啡 Tab | `onLoad` 时检查 `userInfo.phone` | 弹出绑定页面，阻止继续浏览 |
| 点击结算 | 再次检查 `userInfo.phone` | 提示先绑定 |
| 其他页面（非咖啡） | 不校验 | 正常使用 |

### 2.5 用户数据字段

**现有 `users` 集合** — 已有 `phone` 字段，无需新增

```js
{
  _id: "xxx",
  phone: "13800138000",    // 已有字段，空字符串表示未绑定
  // ... 其他字段
}
```

---

## 三、积分规则

### 3.1 积分即余额

| 概念 | 说明 |
|------|------|
| 充值比例 | **1 元 = 1 积分** |
| 操作方式 | 用户到店线下付款 → 店员在后台"调积分" |
| 消费方式 | 小程序内下单 → 自动扣除积分 |
| 余额查询 | 咖啡 Tab 导航栏 + 我的页面 + 积分明细页 |

### 3.2 积分变动类型总表

| 类型 | 方向 | 数值 | 触发条件 | 操作方 | 事务保护 |
|------|------|------|---------|--------|---------|
| `recharge` | + | 自定义 | 线下充值 | 店员（需密码） | ✅ 是 |
| `payment` | - | 订单总额 | 用户下单 | 用户 | ✅ 是 |
| `refund` | + | 订单总额 | 取消订单（3 分钟内） | 用户/系统 | ✅ 是 |
| `adjust` | ± | 自定义 | 管理员手动调整 | 管理员 | ✅ 是（已有） |
| `booking` | + | +5 | 会议室签到 | 系统 | ✅ 是（已有） |
| `event_checkin` | + | +5 | 活动签到 | 系统 | ✅ 是（已有） |
| `invite` | + | +5 | 邀请好友 | 系统 | ✅ 是（已有） |
| `noshow` | - | -10 | 预约爽约 | 系统 | ✅ 是（已有） |

### 3.3 积分流水记录格式

```js
// points_log 集合
{
  userId: "用户_id",
  type: "payment",           // recharge | payment | refund | adjust | ...
  points: -68,               // 正数增加，负数减少
  balance: 32,               // 变动后的余额快照（新增）
  desc: "咖啡消费: 冰美式×2、柠檬茶×1",
  refId: "order_xxx",        // 关联订单ID（新增，payment/refund 时必填）
  operatorId: "",            // 操作人ID（新增，recharge/adjust 时必填）
  createTime: serverDate()
}
```

### 3.4 余额不足处理

| 场景 | 处理方式 |
|------|---------|
| 购物车结算时余额不足 | 按钮置灰，提示"余额不足，请到店充值" |
| 点击 [+] 加购物车时余额不足 | toast 提示"余额不足，请先充值" |
| 并发下单导致余额不足 | 云函数事务回滚，返回"余额不足，请重试" |

---

## 四、取消订单规则

### 4.1 规则定义

| 参数 | 值 | 说明 |
|------|-----|------|
| 可取消窗口 | **下单后 3 分钟内** | 超过 3 分钟不可取消 |
| 退款政策 | 全额退还积分 | 原路返回 |
| 超时未取 | 下单后 2 小时系统自动取消 | **不退积分**（视为爽约） |

### 4.2 用户端取消流程

```
我的 → 咖啡订单 → 待取餐 Tab
  → 看到订单卡片，显示剩余可取消时间
  → 点击"取消订单"
  → 弹窗确认："取消后将退还 68 积分"
  → 确认 → 云函数事务处理
  → 积分退回 + 订单状态变为 cancelled
```

### 4.3 取消按钮可见性

```js
// 订单卡片上取消按钮的逻辑
const canCancel = (order) => {
  const now = Date.now()
  const createTime = new Date(order.createTime).getTime()
  const diffMinutes = (now - createTime) / 1000 / 60
  return order.status === 'pending' && diffMinutes <= 3
}
```

### 4.4 超时自动取消（定时触发器）

复用 `bookingService` 已有的定时触发器模式，在 `orderService` 中：

```js
// 定时触发器（每 5 分钟执行）
async function handleAutoCancel() {
  const deadline = new Date(Date.now() - 2 * 60 * 60 * 1000) // 2 小时前
  const expired = await db.collection('orders').where({
    status: 'pending',
    createTime: _.lt(deadline)
  }).get()

  for (const order of expired.data) {
    // 不进入事务，逐条更新
    await db.collection('orders').doc(order._id).update({
      data: { status: 'cancelled', cancelTime: db.serverDate(), cancelReason: '超时未取' }
    })
    // 不退积分，仅记录日志
    await db.collection('points_log').add({
      data: {
        userId: order.userId,
        type: 'noshow',
        points: 0,
        balance: 0, // 不需要记录余额，因为没扣分
        desc: `咖啡订单超时未取: ${order.items.map(i => i.name).join('、')}`,
        refId: order._id,
        createTime: db.serverDate()
      }
    })
  }
  return { cancelled: expired.data.length }
}
```

### 4.5 配置项

```js
// config.js
cafe: {
  cancelTimeoutMinutes: 3,     // 3 分钟内可取消
  autoCancelHours: 2,          // 2 小时未取自动取消
  // ...
}
```

---

## 五、管理侧权限控制

### 5.1 谁能看到管理后台？

**严格限制为 `role: 'admin'` 的用户**，与现有系统完全一致。

现有的权限校验机制：

```js
// adminService 第一行校验
const admin = await db.collection('users').where({
  _openid: wxContext.OPENID,
  role: 'admin'
}).get()
if (admin.data.length === 0) {
  return { success: false, error: 'AUTH', message: '仅管理员可操作' }
}
```

### 5.2 可见性分层

| 页面/功能 | 普通用户 | 管理员（`role: admin`） |
|-----------|---------|----------------------|
| 咖啡 Tab（菜单+下单） | ✅ 可见可用 | ✅ 可见可用 |
| 我的-咖啡订单 | ✅ 可见（仅自己的） | ✅ 可见（仅自己的） |
| 管理后台入口 | ❌ 不可见（`wx:if="{{isAdmin}}"`） | ✅ 可见 |
| 管理后台-订单管理 | ❌ 不可见 | ✅ 可见（所有订单） |
| 管理后台-商品管理 | ❌ 不可见 | ✅ 可见（仅上下架操作） |
| adminUsers-调积分 | ❌ 不可见 | ✅ 可见（需密码） |

### 5.3 现有代码复用

```html
<!-- 我的页面 — 已有 isAdmin 判断 -->
<view class="menu-section" wx:if="{{isAdmin}}">
  <!-- 管理菜单项 -->
</view>
```

`isAdmin` 已在 `profile.js` 的 `refreshUserInfo()` 中赋值：

```js
isAdmin: user ? user.role === 'admin' : false,
```

### 5.4 咖啡订单管理页的权限校验

```js
// adminOrders.js onLoad
async checkAuth() {
  const app = getApp()
  if (!app.globalData.userInfo || app.globalData.userInfo.role !== 'admin') {
    wx.showToast({ title: '无权限', icon: 'none' })
    setTimeout(() => wx.navigateBack(), 1500)
    return false
  }
  return true
}
```

---

## 六、商品管理设计

### 6.1 设计原则

**简化开发**：管理后台只做"上下架"操作，不提供新增/编辑商品功能。

### 6.2 商品状态

| 状态 | 数据库 `status` 值 | 前台展示效果 |
|------|-------------------|-------------|
| 正常售卖 | `online` | 正常展示，可加入购物车 |
| 已售完 | `offline` | **展示商品但按钮显示"已售完"**，不可点击 |

### 6.3 新增商品流程

新增商品只能通过**云数据库直接操作**：

```
微信开发者工具 → 云开发 → 数据库 → coffee_products → 添加文档
```

或者在云函数中写一个初始化脚本批量导入。这确保了商品数据的一致性和可控性。

### 6.4 商品管理页 UI

```
┌──────────────────────────────────────┐
│  ← 商品管理                    [刷新] │
├──────────────────────────────────────┤
│                                       │
│  ┌────────────────────────────────┐  │
│  │ ☕ 冰美式              25 积分  │  │
│  │ 分类: 咖啡 · 🟢 正常售卖      │  │
│  │               [设为售完]       │  │  ← 点击后 status 变 offline
│  ├────────────────────────────────┤  │
│  │ ☕ 拿铁               30 积分  │  │
│  │ 分类: 咖啡 · 🟢 正常售卖      │  │
│  │               [设为售完]       │  │
│  ├────────────────────────────────┤  │
│  │ 🥤 柠檬茶             18 积分  │  │
│  │ 分类: 特饮 · 🔴 已售完        │  │
│  │               [重新上架]       │  │  ← 点击后 status 变 online
│  └────────────────────────────────┘  │
│                                       │
│  📝 提示：新增商品请联系开发者操作数据库  │
└──────────────────────────────────────┘
```

### 6.5 前台"已售完"展示

```html
<!-- cafe/cafe.wxml 商品卡片 -->
<view class="product-item">
  <view class="product-info">
    <text class="product-name">{{item.name}}</text>
    <text class="product-price">{{item.price}} 积分</text>
  </view>
  <view wx:if="{{item.status === 'online'}}" class="add-btn" bindtap="onAddToCart">
    +
  </view>
  <view wx:else class="sold-out-tag">
    已售完
  </view>
</view>
```

### 6.6 云函数 action

```js
// orderService 中
case 'toggleProductStatus':
  return handleToggleProductStatus(event)

async function handleToggleProductStatus(event) {
  const { productId, status } = event  // status: 'online' | 'offline'
  // 只允许切换 online/offline
  if (!['online', 'offline'].includes(status)) {
    return { success: false, error: 'INVALID_STATUS' }
  }
  await db.collection('coffee_products').doc(productId).update({
    data: { status }
  })
  return { success: true, message: status === 'online' ? '已上架' : '已下架' }
}
```

---

## 七、充值管理密码

### 7.1 设计目标

充值时，店员输入积分金额后，需要输入**独立的管理密码**才能确认，防止：
- 未经授权的店员随意赠送积分
- 误操作导致资金损失
- 充值记录可追溯

### 7.2 密码存储

新增 `cafe_config` 集合，存储咖啡店配置：

```js
// cafe_config 集合 — 单文档
{
  _id: "cafe_admin_config",
  rechargePassword: "e10adc3949ba59abbe56e057f20f883e",  // MD5 加密
  passwordUpdatedAt: serverDate(),
  // 后续可扩展其他配置
}
```

> 密码使用 MD5 加密存储（简单场景够用），云函数中做 MD5 比对。

### 7.3 充值操作流程

```
店员打开 adminUsers → 搜索用户 → 点"调积分"
  → 弹窗第一层：输入积分值
  → 点击"确认" → 密码弹窗
  → 输入管理密码 → 云函数校验
  → 密码正确 → 积分到账
  → 密码错误 → 提示"密码错误，请重试"
```

### 7.4 密码弹窗 UI

```
┌──────────────────────────────┐
│  输入管理密码                   │
│                              │
│  🔒 ●●●●●●                   │  ← 密码输入框，密文显示
│                              │
│  本次操作：给张三 +100 积分     │
│                              │
│  [取消]          [确认]       │
└──────────────────────────────┘
```

### 7.5 云函数改造

在 `adminService` 的 `adjustPoints` 中增加密码校验：

```js
async function handleAdjustPoints(event, wxContext) {
  // 如果是充值操作（points > 0），需要校验密码
  if (event.points > 0 && event.requirePassword !== false) {
    if (!event.password) {
      return { success: false, error: 'PASSWORD_REQUIRED', message: '请输入管理密码' }
    }
    // 查询 cafe_config 中的密码
    const config = await db.collection('cafe_config').doc('cafe_admin_config').get()
    if (!config.data) {
      return { success: false, error: 'CONFIG_NOT_FOUND', message: '系统未配置管理密码' }
    }
    // MD5 比对
    const crypto = require('crypto')
    const inputHash = crypto.createHash('md5').update(event.password).digest('hex')
    if (inputHash !== config.data.rechargePassword) {
      return { success: false, error: 'WRONG_PASSWORD', message: '管理密码错误' }
    }
  }

  // 原有积分调整逻辑不变
  await db.collection('users').doc(event.userId).update({
    data: { points: _.inc(event.points) }
  })
  await db.collection('points_log').add({
    data: {
      _openid: wxContext.OPENID,
      userId: event.userId,
      type: event.points > 0 ? 'recharge' : 'adjust',
      points: event.points,
      balance: 0,  // 需要先查询再写入，或后续补充
      desc: event.reason || (event.points > 0 ? '线下充值' : '管理员调整'),
      operatorId: event.operatorId || '',
      createTime: db.serverDate()
    }
  })
  return { success: true, message: '积分已调整' }
}
```

### 7.6 前端配套改动

```js
// adminUsers.js - 修改 onAdjustPoints 流程
async onAdjustPoints(e) {
  const { id, name } = e.currentTarget.dataset
  // 第一步：输入积分值
  this.setData({
    showPointsModal: true,
    pointsUserId: id,
    pointsUserName: name || '用户',
    pointsInput: ''
  })
},

// 新增：第二步 - 密码弹窗
async onPointsConfirm() {
  const points = parseInt(this.data.pointsInput)
  if (isNaN(points) || this.data.pointsInput === '') {
    showToast('请输入有效数字')
    return
  }
  // 关闭积分弹窗，打开密码弹窗
  this.setData({
    showPointsModal: false,
    showPasswordModal: true,
    pointsValue: points,
    passwordInput: ''
  })
},

async onPasswordConfirm() {
  const password = this.data.passwordInput
  if (!password) {
    showToast('请输入管理密码')
    return
  }
  this.setData({ showPasswordModal: false })
  // 调用云函数，传入密码
  await api.adjustUserPoints(
    this.data.pointsUserId,
    this.data.pointsValue,
    '线下充值',
    password  // 新增参数
  )
  showToast('充值成功', 'success')
  this.loadData()
}
```

### 7.7 密码管理

| 操作 | 方式 |
|------|------|
| 初始设置 | 开发者在云数据库 `cafe_config` 中手动写入 |
| 修改密码 | 后续迭代可在管理后台增加"修改密码"功能 |
| 忘记密码 | 联系开发者重置（直接改数据库） |

---

## 八、数据模型汇总

### 8.1 新增集合

**`orders`**

```js
{
  _id: "自动生成",
  _openid: "微信openid",
  userId: "用户_id",
  userName: "张三",
  items: [{
    productId: "coffee_001",
    name: "冰美式",
    quantity: 2,
    unitPrice: 25,
    subtotal: 50,
    specs: { temp: "冰", sugar: "无糖" }
  }],
  totalAmount: 68,
  note: "少冰",
  pickupCode: "A012",
  status: "pending",        // pending | picked | cancelled
  createTime: serverDate(),
  pickupTime: null,
  cancelTime: null,
  cancelReason: "",
  operatorId: null,
  operatorName: null
}
```

**`coffee_products`**

```js
{
  _id: "coffee_001",
  name: "冰美式",
  category: "coffee",        // coffee | special | dessert | other
  categoryLabel: "咖啡",
  price: 25,
  image: "",
  description: "经典冰美式，清爽提神",
  specs: {
    temp: ["冰", "热"],
    sugar: ["无糖", "少糖", "正常", "多糖"]
  },
  addons: [
    { name: "加浓缩", price: 5 },
    { name: "加奶油", price: 3 }
  ],
  hot: true,
  sortOrder: 1,
  status: "online",          // online | offline
  stock: -1
}
```

**`cafe_config`**

```js
{
  _id: "cafe_admin_config",
  rechargePassword: "e10adc3949ba59abbe56e057f20f883e",  // MD5
  passwordUpdatedAt: serverDate()
}
```

### 8.2 现有集合改动

| 集合 | 改动 | 说明 |
|------|------|------|
| `users` | **无** | 已有 `phone`、`points` 字段 |
| `points_log` | 新增 `balance`、`refId`、`operatorId` 字段 | 便于追溯和对账 |
| `bookings` | 无 | 不受影响 |
| `events` | 无 | 不受影响 |

---

## 九、云函数清单

### 9.1 新增 `orderService` 云函数

| Action | 功能 | 事务 | 涉及集合 |
|--------|------|------|---------|
| `create` | 创建订单 + 扣积分 | ✅ | orders + users + points_log |
| `getMyOrders` | 用户订单列表（分页） | ❌ | orders |
| `getAllOrders` | 管理员所有订单（分页+状态筛选） | ❌ | orders |
| `pickup` | 店员核销取餐 | ❌ | orders |
| `cancel` | 用户取消订单 + 退积分 | ✅ | orders + users + points_log |
| `autoCancel` | 定时器：超时自动取消 | ❌ | orders + points_log |
| `stats` | 今日订单统计 | ❌ | orders |
| `getProducts` | 获取咖啡菜单（带缓存） | ❌ | coffee_products |
| `toggleProductStatus` | 上下架商品 | ❌ | coffee_products |

### 9.2 现有云函数改动

| 云函数 | 改动 | 说明 |
|--------|------|------|
| `adminService` | `handleAdjustPoints` 增加密码校验 | 充值需密码 |
| `userService` | 新增 `bindPhone` action | 手机号绑定 |
| `bookingService` | 无 | 不受影响 |
| `eventService` | 无 | 不受影响 |

---

## 十、页面清单

### 10.1 新增页面

| 页面 | 路径 | 类型 | 功能 |
|------|------|------|------|
| 咖啡主页 | `pages/cafe/cafe` | Tab 主页面 | 菜单展示、分类切换、购物车 |
| 商品详情 | `pages/cafe/productDetail/productDetail` | 子包 | 规格选择、加料、加入购物车 |
| 结算确认 | `pages/cafe/checkout/checkout` | 子包 | 确认订单、备注、下单 |
| 下单成功 | `pages/cafe/success/success` | 子包 | 展示取餐码 |
| 手机号绑定 | `pages/cafe/bindPhone/bindPhone` | 子包 | 引导用户绑定手机号 |
| 我的订单 | `pages/cafe/myOrders/myOrders` | 子包 | 订单列表、取消操作 |
| 订单管理 | `pages/admin/adminOrders/adminOrders` | 管理后台 | 核销取餐、统计 |
| 商品管理 | `pages/admin/adminProducts/adminProducts` | 管理后台 | 上下架操作 |

### 10.2 改动页面

| 页面 | 改动内容 |
|------|---------|
| `app.json` | TabBar 替换 + pages 数组 + preloadRule + 新增 cafe 子包 + admin 子包新增页面 |
| `pages/index/index.js` | 闲时预加载咖啡菜单 |
| `pages/profile/profile.wxml` | 新增"咖啡订单"+"社区公告"菜单项 |
| `pages/profile/profile.js` | 新增 `goToCafeOrders`、`goToAnnouncements` 跳转函数 |
| `pages/admin/admin/admin.wxml` | 新增"订单管理"+"商品管理"菜单 |
| `pages/admin/adminUsers/adminUsers.js` | 充值流程增加密码弹窗 |
| `pages/admin/adminUsers/adminUsers.wxml` | 新增密码弹窗 UI |
| `utils/api.js` | 新增咖啡相关 API 函数 |
| `utils/config.js` | 新增咖啡业务规则配置 |

---

## 十一、业务规则配置

```js
// 在 config.js 的 CONFIG 中新增

cafe: {
  // 取餐码
  pickupCodeLength: 4,
  pickupCodeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',

  // 取消规则
  cancelTimeoutMinutes: 3,       // 3 分钟内可取消（全额退款）
  autoCancelHours: 2,            // 超过 2 小时未取自动取消（不退积分）

  // 营业时间
  businessHours: {
    start: '08:00',
    end: '22:00'
  },

  // 下单限制
  maxItemsPerOrder: 10,
  maxPendingOrders: 5,

  // 积分
  pointsPerYuan: 1,
  minRecharge: 1,
  maxRecharge: 5000
}
```

---

## 十二、数据库索引

```js
// orders 集合
{ userId + createTime }       → 用户订单列表，降序
{ status + createTime }       → 管理后台待取餐列表，升序
{ pickupCode }                → 取餐码查询（唯一索引）
{ createTime }                → 超时自动取消查询

// coffee_products 集合
{ category + sortOrder }      → 分类展示排序
{ status }                    → 仅显示上架商品

// points_log 集合新增索引
{ type + createTime }         → 按类型统计（如日充值汇总）
{ refId }                     → 按订单追溯积分变动
```

---

## 十三、边界情况处理

### 13.1 并发下单

```
用户 A 余额 100 积分
同时下两单：一单 68，一单 50
→ 第一单事务成功（余额 100 → 32）
→ 第二单事务检查余额 32 < 50，回滚
→ 用户看到"余额不足，请充值"
```

### 13.2 网络中断

| 场景 | 处理 |
|------|------|
| 点击下单后断网但事务已提交 | 订单已创建，重连后可在"我的订单"看到 |
| 点击下单后断网但事务未提交 | 事务自动回滚，积分未扣，重连后重新下单 |
| 购物车数据丢失 | 购物车存在本地 Storage，切换 Tab 不丢失 |

### 13.3 异常订单

| 场景 | 处理方式 | 操作方 |
|------|---------|--------|
| 用户下单后一直不取餐 | 2 小时后系统自动取消，不退积分 | 系统定时器 |
| 用户投诉饮品有问题 | 店员在后台手动取消订单 + 退积分 | 店员 |
| 店员误核销 | 订单不可逆，但可在 adminUsers 补偿积分 | 店员 |
| 用户要求退余额 | 店员在 adminUsers 输入负数 → 线下退现金 | 店员 |

### 13.4 防滥用

| 规则 | 目的 |
|------|------|
| 单用户最多 5 个待取餐订单 | 防止恶意占位 |
| 单次最多 10 件商品 | 限制单笔规模 |
| 超时自动取消不退积分 | 督促按时取餐 |
| 3 分钟内可取消 | 给用户反悔空间 |
| 充值需管理密码 | 防止未经授权的操作 |
| 使用咖啡功能需绑定手机号 | 身份可追溯 |

---

## 十四、实施路线图

```
阶段               内容                          工时
────────────────────────────────────────────────────────
准备              创建 docs/cafe-design-v1.md      1h
                  审阅确认设计文档

第 1 阶段          app.json 配置变更               0.5h
                  新建 pages/cafe/ 目录结构

第 2 阶段          orderService 云函数             3h
                  5 个核心 action + 事务保护

第 3 阶段          adminService 改造               1h
                  handleAdjustPoints 增加密码校验

第 4 阶段          userService 改造                0.5h
                  新增 bindPhone action

第 5 阶段          咖啡主页                        4h
                  菜单展示 + 分类切换 + 购物车

第 6 阶段          结算流程 + 手机号绑定            3h
                  checkout / success / bindPhone 页面

第 7 阶段          我的订单                        2h
                  myOrders 页面 + 取消操作

第 8 阶段          管理后台                        2.5h
                  adminOrders 核销 + adminProducts 上下架
                  adminUsers 密码弹窗改造

第 9 阶段          公告迁移                        0.5h
                  我的页面新增"社区公告"菜单入口

第 10 阶段         数据初始化 + 图标                1h
                  创建 coffee_products 数据
                  创建 orders 索引
                  创建 tab_cafe 图标

总计                                       约 18h（2.5天）
```

---

## 十五、设计决策记录

| 决策 | 选择 | 理由 |
|------|------|------|
| 手机号绑定方式 | 微信原生 `getPhoneNumber` | 用户无需手动输入，体验好，号码真实 |
| 取消窗口 | 3 分钟 | 足够反悔，又不会让店员等太久 |
| 商品管理方式 | 仅上下架，不提供新增/编辑 | 减少开发量，商品数据由开发者直接操作数据库 |
| 充值密码 | MD5 加密存储在 `cafe_config` | 简单有效，不引入额外依赖 |
| 积分即余额 | 复用 `users.points` | 零新增字段，与现有积分体系完全融合 |
| 订单状态 | pending → picked / cancelled | 简单三态，够用 |
| 取餐码格式 | 字母+数字，4 位 | 方便店员和用户口头传递 |
| 公告迁移 | 首页展示 + 我的页面入口 | 曝光反而更高，用户更易看到 |