module.exports = {
  root: true,
  env: { browser: true, es2021: true, node: true },
  extends: ['eslint:recommended'],
  rules: {
    'no-unused-vars': 'error',
    'no-empty': 'error',
    'no-console': 'off',
    'camelcase': ['error', { properties: 'never' }],
    'eqeqeq': ['error', 'always'],
    'no-var': 'error',
    'prefer-const': 'error',
    'arrow-spacing': ['error', { before: true, after: true }],
    'no-duplicate-imports': 'error',
    'no-promise-executor-return': 'error',
    'no-template-curly-in-string': 'error',
    'no-unused-expressions': 'error',
    'no-throw-literal': 'error',
    'no-return-await': 'warn',
    'require-await': 'warn',
    'no-param-reassign': 'warn',
    'prefer-template': 'warn',
    'no-else-return': 'warn'
  }
}