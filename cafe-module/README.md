# ☕ 咖啡点单模块（cafe-module）— 独立打包版

> 从主小程序中提取的咖啡点单（积分制）模块，**代码完整保留**，暂不随主小程序发布。
> 本模块自带完整目录结构，可随时还原回主项目，或迁移为独立小程序。

## 一、模块内容

| 类别 | 内容 |
|------|------|
| 前端页面 | `pages/cafe/` 6 页：咖啡主页 / 商品详情 / 结算 / 下单成功 / 绑定手机号 / 我的订单 |
| 管理页面 | `pages/admin/adminOrders/`（订单核销/统计）、`pages/admin/adminProducts/`（商品上下架） |
| API 模块 | `utils/api/order.js`（咖啡域全部云 API：商品/下单/订单/核销/取消/统计） |
| 云函数 | `cloudfunctions/orderService/`（含 `autoCancelTrigger` 定时器：2 小时未取自动取消） |
| 图标 | `images/tab_cafe.png`、`images/tab_cafe_active.png`（咖啡 Tab 图标） |
| 工具脚本 | `scripts/generate-cafe-icon.js`（生成咖啡图标） |
| 设计文档 | `docs/cafe-design-v1.md`（完整设计文档：积分规则/取消规则/数据模型/权限设计） |

## 二、目录结构

```
cafe-module/
├── miniprogram/
│   ├── pages/
│   │   ├── cafe/                  # 用户端 6 页
│   │   │   ├── cafe/              # 咖啡主页（Tab 页：菜单/分类/购物车/规格浮层）
│   │   │   ├── productDetail/     # 商品详情（规格/加料/数量）
│   │   │   ├── checkout/          # 结算确认
│   │   │   ├── success/           # 下单成功（取餐码展示）
│   │   │   ├── bindPhone/         # 手机号绑定（下单前置条件）
│   │   │   └── myOrders/          # 我的订单（取消窗口 3 分钟）
│   │   └── admin/
│   │       ├── adminOrders/       # 管理端：订单列表/核销/统计/订阅
│   │       └── adminProducts/     # 管理端：商品上下架
│   ├── utils/api/order.js         # 咖啡域 API 聚合模块
│   └── images/                    # tab_cafe 图标
├── cloudfunctions/
│   └── orderService/              # 咖啡云函数（独立部署，含定时触发器）
├── scripts/generate-cafe-icon.js
└── docs/cafe-design-v1.md
```

## 三、与主小程序的边界（重要）

**本模块自包含**：商品 / 订单 / 取餐码 / 核销 / 上下架 / 超时取消定时器。

**仍依赖共享底座**（主小程序保留，模块不重复实现）：

| 依赖 | 说明 |
|------|------|
| 积分体系 | `users.points`（积分即余额）+ `points_log`（含 recharge/payment/refund 类型流水） |
| 用户/手机号 | `userService`：login / bindPhone / decryptPhone / getPointsLog |
| 充值入口 | `adminService.adjustPoints`（管理密码 SHA256 校验 + 审计日志，v2.6 起审计写入 `audit_logs` 集合，本模块 `orderService` 内旧 `admin_audit_log` 引用还原时需同步改名） |
| 基础设施 | `config.js`（cafe 配置段 + `ORDER_NEW` 模板）、`message.js`、`error.js`、暗黑主题 |

> 若迁移为**独立小程序**，以上共享底座需要在目标环境中重建（见第五节）。

## 四、如何还原回主小程序

```bash
# 1. 恢复页面
mkdir -p miniprogram/pages/admin
mv cafe-module/miniprogram/pages/cafe        miniprogram/pages/cafe
mv cafe-module/miniprogram/pages/admin/adminOrders  miniprogram/pages/admin/adminOrders
mv cafe-module/miniprogram/pages/admin/adminProducts miniprogram/pages/admin/adminProducts

# 2. 恢复 API 模块
mv cafe-module/miniprogram/utils/api/order.js miniprogram/utils/api/order.js

# 3. 恢复云函数
mv cafe-module/cloudfunctions/orderService cloudfunctions/orderService

# 4. 恢复图标
mv cafe-module/miniprogram/images/tab_cafe*.png miniprogram/images/

# 5. 恢复配置（utils/config.js）
#    - prewarm.cloudFunctions 增加 'orderService'
#    - memoryCache 增加 coffee_products: 10*60*1000
#    - templates 增加 ORDER_NEW: '模板ID_6'
#    - 恢复 cafe 段配置

# 6. 恢复 app.json
#    - pages 增加 6 个 cafe 页面
#    - admin 子包增加 adminOrders / adminProducts
#    - tabBar 增加咖啡 tab（pages/cafe/cafe/cafe，图标 images/tab_cafe*.png）
#    - preloadRule 增加 cafe 规则

# 7. 恢复入口
#    - profile.wxml：咖啡订单 / 绑定手机号菜单项
#    - profile.js：goToCafeOrders / goToBindPhone
#    - admin/admin.wxml：订单管理 / 商品管理菜单项

# 8. 恢复 api.js / api/shared.js / message.js 中的 order 相关导出

# 9. 云函数需要重新上传部署（含 config.json 定时触发器），并按 DATABASE_INDEXES.md 建索引
```

## 五、如何拓展为独立小程序

1. **新建小程序项目**，把 `miniprogram/` 与 `cloudfunctions/orderService/` 作为初始代码；
2. **重建共享底座**：登录（userService）、手机号绑定（bindPhone）、积分体系（users.points + points_log）、充值（adminService.adjustPoints + cafe_config 管理密码）；
3. **重新申请订阅消息模板**：`ORDER_NEW`（新订单通知）模板与 AppID 绑定，必须在微信公众平台重新申请并替换 `config.js` 占位符；
4. **数据库初始化**：按 `DATABASE_INDEXES.md` 的 orders / coffee_products / points_log 部分建索引，初始化 `coffee_products` 商品数据与 `cafe_config` 管理密码；
5. **积分决策**（拆分前必须拍板）：新小程序用独立积分池，还是与主社区共享同一云开发环境的 `users.points`。

## 六、业务规则速览（代码内硬编码，改这里时同步前端 config.js）

| 规则 | 值 |
|------|-----|
| 可预约下单 | 必须绑定手机号 |
| 取餐码 | 4 位（排除 I/O/1/0），当天唯一 |
| 取消窗口 | 下单后 3 分钟内可取消（全额退积分） |
| 超时未取 | 2 小时系统自动取消（**不退积分**，`autoCancelTrigger` 每 5 分钟执行） |
| 限购 | 单次 ≤10 件；待取餐 ≤5 单 |
| 防篡改 | 服务端从 `coffee_products` 拉取真实价格/名称逐项校验 |
| 防滥用 | 管理端操作统一校验 admin 身份；充值需管理密码（SHA256） |
