/**
 * design-tokens.js — 梅林青年共创空间 Design Tokens (JS 端)
 * 供 JS 动态获取 token 值，如设置导航栏颜色、动态计算等
 *
 * 用法:
 *   const { getToken, getThemeTokens } = require('../../styles/design-tokens')
 *   const primaryColor = getToken('--color-primary', 'dark')  // 获取暗黑主题的主色
 *   const themeTokens = getThemeTokens('light')               // 获取浅色主题所有 tokens
 */

const tokens = {
  light: {
    '--color-primary': '#4A90D9',
    '--color-primary-light': '#E8F0FE',
    '--color-primary-lighter': '#F4F9FF',
    '--color-primary-dark': '#357ABD',
    '--color-primary-gradient': 'linear-gradient(135deg, #4A90D9, #357ABD)',
    '--color-secondary': '#6C63FF',
    '--color-secondary-light': '#EDEBFF',
    '--color-success': '#52C41A',
    '--color-success-light': '#F0FFF0',
    '--color-success-dark': '#3DA80E',
    '--color-warning': '#FF8C42',
    '--color-warning-light': '#FFF3E8',
    '--color-danger': '#FF4D4F',
    '--color-danger-light': '#FFF0F0',
    '--color-danger-dark': '#D9363E',
    '--color-info': '#4A90D9',
    '--color-info-light': '#E8F0FE',
    '--color-bg': '#F5F5F5',
    '--color-bg-secondary': '#FAFAFA',
    '--color-surface': '#FFFFFF',
    '--color-surface-secondary': '#F8F9FA',
    '--color-border': '#EEEEEE',
    '--color-border-light': '#F0F0F0',
    '--color-text-primary': '#333333',
    '--color-text-secondary': '#666666',
    '--color-text-tertiary': '#999999',
    '--color-text-disabled': '#CCCCCC',
    '--color-text-placeholder': '#BBBBBB',
    '--color-text-inverse': '#FFFFFF',
    '--color-text-link': '#4A90D9',
    '--radius-sm': '4px',
    '--radius-md': '8px',
    '--radius-lg': '12px',
    '--radius-xl': '16px',
    '--radius-2xl': '20px',
    '--radius-3xl': '24px',
    '--radius-full': '50%',
    '--radius-round': '999px',
    '--shadow-sm': '0 1px 3px rgba(0,0,0,0.06)',
    '--shadow-md': '0 2px 8px rgba(0,0,0,0.06)',
    '--shadow-lg': '0 4px 16px rgba(0,0,0,0.1)',
    '--shadow-primary': '0 4px 12px rgba(74,144,217,0.4)',
    '--navbar-bg': '#4A90D9',
    '--navbar-text': '#FFFFFF'
  },
  dark: {
    '--color-primary': '#5B9FE8',
    '--color-primary-light': '#2A3F5C',
    '--color-primary-lighter': '#1E2E45',
    '--color-primary-dark': '#4A8FD8',
    '--color-primary-gradient': 'linear-gradient(135deg, #5B9FE8, #4A8FD8)',
    '--color-secondary': '#8B83FF',
    '--color-secondary-light': '#2A2850',
    '--color-success': '#6CD83A',
    '--color-success-light': '#1A3A1A',
    '--color-success-dark': '#5ABD30',
    '--color-warning': '#FF9E5C',
    '--color-warning-light': '#3A2A1A',
    '--color-danger': '#FF6B6B',
    '--color-danger-light': '#3A1A1A',
    '--color-danger-dark': '#E85555',
    '--color-info': '#5B9FE8',
    '--color-info-light': '#2A3F5C',
    '--color-bg': '#1A1A1A',
    '--color-bg-secondary': '#222222',
    '--color-surface': '#2A2A2A',
    '--color-surface-secondary': '#323232',
    '--color-border': '#3A3A3A',
    '--color-border-light': '#353535',
    '--color-text-primary': '#E0E0E0',
    '--color-text-secondary': '#AAAAAA',
    '--color-text-tertiary': '#888888',
    '--color-text-disabled': '#666666',
    '--color-text-placeholder': '#555555',
    '--color-text-inverse': '#1A1A1A',
    '--color-text-link': '#5B9FE8',
    '--radius-sm': '4px',
    '--radius-md': '8px',
    '--radius-lg': '12px',
    '--radius-xl': '16px',
    '--radius-2xl': '20px',
    '--radius-3xl': '24px',
    '--radius-full': '50%',
    '--radius-round': '999px',
    '--shadow-sm': '0 1px 3px rgba(0,0,0,0.3)',
    '--shadow-md': '0 2px 8px rgba(0,0,0,0.3)',
    '--shadow-lg': '0 4px 16px rgba(0,0,0,0.4)',
    '--shadow-primary': '0 4px 12px rgba(91,159,232,0.3)',
    '--navbar-bg': '#1A1A1A',
    '--navbar-text': '#FFFFFF'
  }
}

/**
 * 获取指定主题的某个 token 值
 * @param {string} tokenName - CSS 变量名，如 '--color-primary'
 * @param {'light'|'dark'} [theme] - 主题，默认取当前应用主题
 * @returns {string}
 */
function getToken(tokenName, theme) {
  let resolvedTheme = theme
  if (!resolvedTheme) {
    try {
      const app = getApp()
      resolvedTheme = app?.globalData?.theme || 'light'
    } catch {
      resolvedTheme = 'light'
    }
  }
  return tokens[resolvedTheme]?.[tokenName] || ''
}

/**
 * 获取指定主题的所有 token 映射
 * @param {'light'|'dark'} theme
 * @returns {object}
 */
function getThemeTokens(theme) {
  return tokens[theme] || tokens.light
}

/**
 * 获取导航栏配置（颜色）
 * @param {'light'|'dark'} theme
 * @returns {{ frontColor: string, backgroundColor: string }}
 */
function getNavbarConfig(theme) {
  const t = tokens[theme] || tokens.light
  return {
    frontColor: t['--navbar-text'],
    backgroundColor: t['--navbar-bg']
  }
}

module.exports = {
  getToken,
  getThemeTokens,
  getNavbarConfig,
  tokens
}
