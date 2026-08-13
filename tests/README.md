# 青年社区小程序 — 测试指南

## 测试架构

本测试框架采用轻量级结构，支持：
- **单元测试**：测试工具函数和云函数逻辑
- **集成测试**：测试页面逻辑和组件交互
- **E2E测试**：通过微信开发者工具进行手动测试

## 目录结构

```
tests/
├── README.md                 # 本文件
├── unit/                     # 单元测试
│   ├── time.test.js          # time.js 工具函数测试
│   └── error.test.js         # error.js 错误处理测试
├── cloudfunctions/           # 云函数测试（需部署后执行）
│   └── booking.test.js       # bookingService 云函数测试
└── e2e/                      # E2E 测试用例清单（手动执行）
    └── test-cases.md         # 手动测试用例
```

> 注意：`cache.test.js` 和 `integration/` 目录尚未实现，欢迎贡献。

## 运行测试

### 单元测试

使用 Node.js 运行：
```bash
cd tests
node unit/time.test.js
```

### 集成测试

集成测试需要微信云开发环境支持，建议在微信开发者工具中运行。

### E2E 手动测试

参考 `tests/e2e/test-cases.md` 中的测试用例清单，在微信开发者工具或真机中逐一验证。

## 云函数测试

云函数测试需要部署到云开发环境后执行：
1. 右键云函数目录 → 上传并部署
2. 在微信开发者工具的控制台中调用云函数测试

## 添加新测试

1. 在 `tests/unit/` 下创建 `*.test.js` 文件
2. 导出测试函数，使用 `assert` 或 `console.assert` 进行断言
3. 运行 `node tests/unit/你的测试文件.js` 执行