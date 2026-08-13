# 用户信息获取机制 — 完整说明

> 涵盖：微信登录、头像获取、昵称获取、手机号绑定
> 适用项目：青年社区小程序（QwPo）

---

## 一、整体流程

```
用户打开小程序
    │
    ▼
┌──────────────────────────────────────────────────────────────┐
│  1. 微信登录（自动）                                          │
│     app.js → handleLogin()                                    │
│     ├── wx.login()                获取临时 code               │
│     └── userService.getOpenid     获取 openid（用户唯一标识）   │
└──────────────────────────────────────────────────────────────┘
    │
    ▼
┌──────────────────────────────────────────────────────────────┐
│  2. 用户信息查询（自动）                                      │
│     ├── 查数据库 users 集合 → 有记录 → 加载到全局              │
│     └── 无记录 → 不创建（等到「我的」页面才懒创建）             │
└──────────────────────────────────────────────────────────────┘
    │
    ▼
┌──────────────────────────────────────────────────────────────┐
│  3. 用户主动设置（用户操作）                                   │
│     ├── 头像 → profile 页面 → open-type="chooseAvatar"        │
│     ├── 昵称 → profile 页面 → type="nickname" 输入框          │
│     └── 手机号 → bindPhone 页面 → 手动输入                    │
└──────────────────────────────────────────────────────────────┘
```

---

## 二、微信登录（自动）

### 触发时机

`app.js` 的 `onLaunch()` 中自动调用：

```js
onLaunch() {
  wx.cloud.init({ env })
  this.handleLogin()  // ← 自动登录
}
```

### 登录流程

```js
async handleLogin() {
  // 1. 防并发锁：同一时间只允许一次登录
  if (this._isLoggingIn) return this._loginPromise
  this._isLoggingIn = true
  this._loginPromise = new Promise(resolve => { this._resolveLogin = resolve })

  // 2. 调用微信登录
  await wx.login()  // 获取临时 code，微信自动换 session_key

  // 3. 调用云函数获取 openid
  const { result } = await wx.cloud.callFunction({
    name: 'userService',
    data: { action: 'getOpenid' }
  })
  const openid = result.openid  // 用户唯一标识

  // 4. 查数据库获取用户信息
  const userRes = await wx.cloud.callFunction({
    name: 'userService',
    data: { action: 'getUserByOpenid', openid }
  })
  const userData = userRes.result.data

  if (userData) {
    // 已有用户记录 → 加载到全局
    this.globalData.userInfo = userData
    this.saveUserInfoToCache(userData)  // 缓存到 Storage
  } else {
    // 无记录 → 暂存 openid，等用户首次进入「我的」页面才创建
    this.globalData.pendingOpenid = openid
  }
}
```

### 关键点

| 概念 | 说明 |
|------|------|
| `wx.login()` | 微信 API，静默获取临时 code，**无弹窗** |
| `openid` | 用户在该小程序的唯一标识，**不会变** |
| 用户创建时机 | **懒创建**：用户首次进入「我的」页面时，`ensureUser()` 才创建数据库记录 |
| 缓存策略 | 登录成功后缓存到 `wx.setStorageSync('cached_user', ...)`，24 小时有效 |

---

## 三、头像获取

### 使用方式

微信官方提供 `open-type="chooseAvatar"` 按钮组件，用户点击后弹出微信头像选择器：

```html
<!-- profile.wxml -->
<button class="profile-avatar-btn" open-type="chooseAvatar" bindchooseavatar="onChooseAvatar">
  <image src="{{userInfo.avatarUrl}}" wx:if="{{userInfo.avatarUrl}}" />
  <view wx:else class="avatar-placeholder">
    <text>{{_avatarText}}</text>
  </view>
</button>
```

### 操作流程

```
用户点击头像按钮
    │
    ▼
微信弹出头像选择器（用户可重新拍照或从相册选）
    │
    ▼
选择完成 → 触发 bindchooseavatar 事件
    │
    ▼
profile.js → onChooseAvatar(e)
    ├── e.detail.avatarUrl  ← 微信返回的临时图片路径
    ├── 调用 ensureUser() 确保用户已创建（未创建则先创建）
    ├── 调用 api.updateUser(user._id, { avatar: avatarUrl })
    │   └── userService.updateUser  → 写入云数据库 users.avatar
    ├── 更新全局：app.globalData.userInfo.avatar = avatarUrl
    └── 显示 toast「头像已更新」
```

### 数据流

```
用户选择头像
  → 微信返回临时路径（如 wxfile://xxx）
  → 云函数 userService.updateUser 写入数据库 users.avatar
  → 全局变量 userInfo.avatar 更新
  → 页面重新渲染显示新头像
```

### 关键点

| 注意 | 说明 |
|------|------|
| `avatarUrl` 是临时路径 | 微信返回的临时路径，下次打开小程序可能失效 |
| 数据库存的是 `avatar` 字段 | WXML 中用 `avatarUrl`，JS 中有 `_normalizeUser()` 做字段映射 |
| 微信头像自动获取 | 用户**不需要手动上传图片**，直接从微信头像库选择 |

---

## 四、昵称获取

### 使用方式

微信官方提供 `type="nickname"` 的 input 组件，用户点击后自动弹出微信昵称气泡：

```html
<!-- profile.wxml -->
<input type="nickname"
       class="profile-name-input"
       value="{{userInfo.nickName || ''}}"
       placeholder="点击获取微信昵称"
       bindinput="onNicknameInput"
       bindblur="onNicknameBlur" />
```

### 操作流程

```
用户点击昵称输入框
    │
    ▼
微信自动弹出昵称气泡（显示用户微信昵称，可修改）
    │
    ├── 用户直接点确认 → 微信昵称填入
    │
    └── 用户手动修改 → 输入自定义昵称
    │
    ▼
onNicknameInput(e)  ← 输入时触发，暂存到 this._pendingNickname
    │
    ▼
onNicknameBlur(e)   ← 失焦时触发
    ├── 校验昵称长度 ≥ 2
    ├── 如果和当前昵称相同 → 跳过
    ├── 调用 ensureUser() 确保用户已创建
    ├── 调用 api.updateUser(user._id, { nickName })
    │   └── userService.updateUser  → 写入云数据库 users.nickName
    └── 显示 toast「昵称已设置」
```

### 关键点

| 注意 | 说明 |
|------|------|
| 延迟保存 | `bindinput` 只暂存，`bindblur` 才真正写入数据库 |
| 自动获取微信昵称 | 用户无需手动输入，点击即自动填充微信昵称 |
| 自定义昵称 | 用户也可手动输入自定义昵称 |
| 初始默认昵称 | 未设置时显示 `微信用户` + openid 尾缀（如 `微信用户abc`） |

---

## 五、手机号绑定

### 两种实现方式

#### 方式 A：手动输入（当前项目采用）

用户手动输入 11 位手机号，前端校验格式，云函数做唯一性检查。

**前端页面**：`pages/cafe/bindPhone/bindPhone`

```html
<!-- bindPhone.wxml -->
<input class="phone-input" type="text" maxlength="11"
       placeholder="输入手机号" value="{{phone}}" bindinput="onPhoneInput" />
<button bindtap="onSubmit">确认绑定</button>
```

**操作流程**：

```
用户输入手机号 → 点击「确认绑定」
    │
    ▼
bindPhone.js → onSubmit()
    ├── 正则校验 /^1[3-9]\d{9}$/  ← 11 位手机号
    ├── 调用 api.bindPhone(user._id, phone)
    │   └── userService.bindPhone 云函数
    │       ├── 再次校验手机号格式
    │       ├── 检查手机号是否已被其他用户绑定
    │       └── 写入 users.phone 字段
    ├── 更新全局：userInfo.phone = phone
    ├── 更新缓存：app.saveUserInfoToCache(user)
    └── 返回上一页
```

#### 方式 B：微信一键获取（可后续升级）

微信官方提供 `open-type="getPhoneNumber"` 按钮，用户点击授权后直接获取微信绑定的手机号。

```html
<button open-type="getPhoneNumber" bindgetphonenumber="onGetPhoneNumber">
  获取微信手机号
</button>
```

**流程**：

```
用户点击按钮 → 微信弹出授权弹窗
    │
    ├── 用户拒绝 → 什么都不做
    │
    └── 用户同意 → 返回 encryptedData + iv（加密数据）
        │
        ▼
    云函数 userService.decryptPhone
        ├── 用 session_key 解密手机号
        └── 返回明文手机号
        │
        ▼
    写入数据库 users.phone 字段
```

> ⚠️ 注意：方式 B 需要云函数中解密，较复杂。当前项目采用方式 A（手动输入），后续可以升级。

### 云函数校验逻辑

```js
// userService → handleBindPhone
async function handleBindPhone(event, wxContext) {
  const { userId, phone } = event

  // 1. 格式校验
  if (!/^1[3-9]\d{9}$/.test(phone)) {
    return { success: false, error: 'INVALID_PHONE', message: '手机号格式不正确' }
  }

  // 2. 唯一性检查（防止别人冒用）
  const exist = await db.collection('users').where({
    phone,
    _id: _.neq(userId)  // 排除自己
  }).get()
  if (exist.data.length > 0) {
    return { success: false, error: 'PHONE_EXISTS', message: '该手机号已被其他账号绑定' }
  }

  // 3. 写入数据库
  await db.collection('users').doc(userId).update({ data: { phone } })
  return { success: true, message: '绑定成功' }
}
```

---

## 六、用户数据模型

```js
// users 集合
{
  _id: "自动生成",
  _openid: "微信openid（云开发自动写入）",
  openid: "微信openid",           // 业务查询用
  nickName: "张三",              // 昵称（从微信获取或自定义）
  avatar: "https://...",         // 头像 URL
  phone: "13800138000",          // 手机号（咖啡功能需要）
  points: 100,                   // 积分余额
  role: "user",                  // user | admin
  status: "active",              // active | frozen
  frozenUntil: null,             // 冻结截止时间
  createTime: "服务器时间"
}
```

---

## 七、缓存策略

| 数据 | 位置 | 有效期 | 说明 |
|------|------|--------|------|
| `userInfo` | 全局变量 `app.globalData.userInfo` | 页面切换期间 | 内存中，切换页面不丢失 |
| `cached_user` | `wx.setStorageSync` | 24 小时 | 离线兜底，网络失败时使用 |
| `openid` | 全局变量 `app.globalData.openid` | 整个生命周期 | 登录后常驻内存 |

---

## 八、常见问题排查

| 问题 | 原因 | 解决 |
|------|------|------|
| 头像显示不出来 | 临时路径失效 | 重新选择头像，或检查数据库 `avatar` 字段 |
| 昵称没保存 | 失焦时才保存，可能没触发 blur | 点击输入框外部区域触发 blur |
| 手机号绑定失败 | 格式不对，或已被别人绑定 | 检查 11 位手机号，联系管理员解绑 |
| 手机号绑定后没用 | 只更新了全局变量，没刷新页面 | 重启小程序或重新进入咖啡 Tab |
| 登录失败 | 网络问题或云函数未部署 | 检查网络，部署 `userService` 云函数 |

---

## 九、需要部署的云函数

| 云函数 | 涉及功能 | 必须部署 |
|--------|---------|---------|
| `userService` | 登录、获取 openid、绑定手机号 | ✅ 是 |

`userService` 需要在微信开发者工具中右键 → 上传并部署：云端安装依赖。