module.exports = {
  root: true,
  env: { browser: true, es2021: true, node: true },
  globals: {
    // 微信小程序全局对象/API
    wx: 'readonly',
    App: 'readonly',
    Page: 'readonly',
    Component: 'readonly',
    Behavior: 'readonly',
    getApp: 'readonly',
    getCurrentPages: 'readonly'
  },
  extends: ['eslint:recommended'],
  rules: {
    'no-unused-vars': 'error',
    'no-empty': 'error',
    'no-console': 'off',
    camelcase: ['error', { properties: 'never' }],
    eqeqeq: ['error', 'always'],
    'no-var': 'error',
    'prefer-const': 'error',
    'arrow-spacing': ['error', { before: true, after: true }],
    'no-duplicate-imports': 'error',
    'no-promise-executor-return': 'error',
    'no-template-curly-in-string': 'error',
    'no-unused-expressions': 'error',
    'no-throw-literal': 'error',
    'no-return-await': 'warn',
    'require-await': 'off', // dispatch 模式（switch 返回 handler 的 Promise）下该规则误报，云函数 main 均为此模式
    'no-param-reassign': 'warn',
    'prefer-template': 'warn',
    'no-else-return': 'warn'
  }
}
