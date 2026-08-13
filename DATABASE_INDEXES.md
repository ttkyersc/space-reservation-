# 数据库索引配置指南（完整版）

## 总览

本小程序使用微信云开发数据库，以下索引为**必须创建**的索引。
未创建索引的查询将导致全表扫描，性能下降 10x-100x。

---

## 创建方法

1. 打开微信开发者工具 → 云开发 → 数据库
2. 选择对应集合 → 索引管理 → 添加索引
3. 输入索引字段和排序方式 → 确认

---

## 必须创建的索引

### bookings 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `date` + `startTime` | 升序 + 升序 | **首页查询某日预约并按时间排序**（联合索引，`status` 作为过滤条件在内存中执行） |
| `userId` + `date` | 升序 + 降序 | 我的预约列表查询 |
| `roomId` + `date` + `status` | 升序 + 升序 + 升序 | 冲突检测（预约时检查时段冲突） |
| `status` + `endTime` | 升序 + 升序 | 爽约标记查询（checkAndMarkNoShow） |

### events 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `createTime` | 降序 | 活动列表排序 |
| `category` + `createTime` | 升序 + 降序 | 按分类筛选活动 |
| `createBy` + `createTime` | 升序 + 降序 | 发布限流查询（同一用户 1 小时内创建数） |

### announcements 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `isTop` + `createTime` | 降序 + 降序 | 公告列表排序（置顶优先） |

### registrations 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `eventId` + `userId` | 升序 + 升序 | 报名查重（联合索引） |
| `eventId` + `status` | 升序 + 升序 | 查询活动报名列表 |
| `userId` + `status` | 升序 + 升序 | 用户报名列表查询 |
| `userId` + `createTime` | 升序 + 降序 | 报名限流查询（同一用户 1 小时内报名数） |

### points_log 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `userId` + `createTime` | 升序 + 降序 | 积分记录查询 |

### users 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `openid` | 升序（唯一索引） | 用户登录查询 |
| `role` | 升序 | 管理员身份校验 |

### feedbacks 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `createTime` | 降序 | 反馈列表排序 |
| `status` + `createTime` | 升序 + 降序 | 按状态筛选反馈 |

### comments 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `eventId` + `createTime` | 升序 + 降序 | 活动评论列表 |

### orders 集合（咖啡订单）
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `userId` + `createTime` | 升序 + 降序 | 用户订单列表 |
| `status` + `createTime` | 升序 + 升序 | 管理后台按状态筛选 |
| `pickupCode` | 升序（唯一索引） | 取餐码查询 |
| `createTime` | 升序 | 超时自动取消查询 |

### coffee_products 集合
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `category` + `sortOrder` | 升序 + 升序 | 分类展示排序 |
| `status` | 升序 | 仅显示上架商品 |

### admin_audit_log 集合（行为审计）
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `createTime` | 降序 | 审计日志列表 |
| `_openid` + `createTime` | 升序 + 降序 | 按操作人查询 |

### error_logs 集合（错误监控）
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `createTime` | 降序 | 错误日志列表 |
| `_openid` + `createTime` | 升序 + 降序 | 按用户查询错误 |

### points_log 集合（追加索引）
| 索引字段 | 升序/降序 | 说明 |
|---------|----------|------|
| `type` + `createTime` | 升序 + 降序 | 按类型统计 |
| `refId` | 升序 | 按订单追溯积分变动 |

---

## 创建顺序（按优先级）

1. `bookings.date + startTime` ← 最核心，首页性能依赖（按时间排序展示）
2. `bookings.userId + date` ← 我的预约列表
3. `users.openid` ← 登录查询
4. `events.createTime` ← 活动列表
5. `events.createBy + createTime` ← 发布限流
6. `registrations.eventId + userId` ← 报名查重
7. `registrations.userId + createTime` ← 报名限流
8. `orders.pickupCode` ← 取餐码查询（唯一索引，强烈建议）
9. `orders.userId + createTime` ← 咖啡订单列表
10. 其余按需创建

---

## 验证索引是否生效

在微信开发者工具 → 云开发 → 数据库 → 对应集合 → 索引管理 中查看是否已创建。

或在云函数中执行：
```js
const res = await db.collection('bookings')
  .where({ date: '2026-01-01', status: _.in(['active', 'completed']) })
  .orderBy('date', 'asc')
  .explain()
// 如果 response.indexUsed 为 true，则表示索引已生效
```

---

## 索引性能说明

- 微信云数据库对每个集合最多支持 64 个索引
- 每个索引最大 20 个字段
- 联合索引的字段顺序重要：等值条件字段放前面，排序字段放后面
- 建议定期检查慢查询，及时补充缺失索引