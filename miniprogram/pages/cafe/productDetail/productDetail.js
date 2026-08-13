// productDetail.js — 商品详情页 v1.0
// 功能：规格选择、加料、数量、加入购物车
const { showToast } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _theme: 'light',
    product: null,
    quantity: 1,
    selectedTemp: '',
    selectedSugar: '',
    selectedAddons: [],
    totalPrice: 0
  },

  onLoad(options) {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    if (options.id) {
      this.loadProduct(options.id)
    }
  },

  /** 页面卸载时清理定时器，防止内存泄漏 */
  onUnload() {
    if (this._navTimer) { clearTimeout(this._navTimer); this._navTimer = null }
  },

  async loadProduct(productId) {
    try {
      // 从缓存或首页列表获取商品详情
      const res = await api.getCoffeeProducts()
      const products = res.data || []
      const product = products.find(p => p._id === productId)
      if (product) {
        const data = { product }
        // 设置默认值
        if (product.specs && product.specs.temp && product.specs.temp.length > 0) {
          data.selectedTemp = product.specs.temp[0]
        }
        if (product.specs && product.specs.sugar && product.specs.sugar.length > 0) {
          data.selectedSugar = product.specs.sugar[0]
        }
        data.totalPrice = product.price
        this.setData(data)
      }
    } catch (err) {
      showToast('加载失败')
    }
  },

  onSelectTemp(e) {
    this.setData({ selectedTemp: e.currentTarget.dataset.value })
  },

  onSelectSugar(e) {
    this.setData({ selectedSugar: e.currentTarget.dataset.value })
  },

  onToggleAddon(e) {
    const { name, price } = e.currentTarget.dataset
    let addons = [...this.data.selectedAddons]
    const idx = addons.indexOf(name)
    if (idx > -1) {
      addons.splice(idx, 1)
    } else {
      addons.push(name)
    }
    this.setData({ selectedAddons: addons })
    this.calcTotal()
  },

  onDecrease() {
    if (this.data.quantity > 1) {
      this.setData({ quantity: this.data.quantity - 1 })
      this.calcTotal()
    }
  },

  onIncrease() {
    if (this.data.quantity < 10) {
      this.setData({ quantity: this.data.quantity + 1 })
      this.calcTotal()
    }
  },

  calcTotal() {
    const { product, quantity, selectedAddons } = this.data
    if (!product) return
    let addonPrice = 0
    if (product.addons) {
      product.addons.forEach(a => {
        if (selectedAddons.includes(a.name)) {
          addonPrice += a.price
        }
      })
    }
    this.setData({ totalPrice: (product.price + addonPrice) * quantity })
  },

  /** 计算某商品的加料总价 */
  calcAddonPrice(product, addons) {
    if (!product || !product.addons || !addons || addons.length === 0) return 0
    return addons.reduce((sum, name) => {
      const addon = product.addons.find(a => a.name === name)
      return sum + (addon ? addon.price : 0)
    }, 0)
  },

  onAddToCart() {
    const { product, quantity, selectedTemp, selectedSugar, selectedAddons, totalPrice } = this.data
    if (!product) return

    // 构建购物车项
    const cartItem = {
      productId: product._id,
      name: product.name,
      unitPrice: product.price,
      quantity,
      subtotal: totalPrice,
      specs: {
        temp: selectedTemp,
        sugar: selectedSugar,
        addons: selectedAddons
      }
    }

    // 合并到本地购物车
    let cart = []
    try {
      cart = wx.getStorageSync('cafe_cart') || []
    } catch (e) { /* ignore */ }

    const existing = cart.find(item => {
      return item.productId === cartItem.productId &&
        JSON.stringify(item.specs) === JSON.stringify(cartItem.specs)
    })

    if (existing) {
      existing.quantity += quantity
      // 修复：加料总价也要计算，不能只使用基础价格
      const addonPrice = this.calcAddonPrice(product, selectedAddons)
      existing.subtotal = existing.quantity * (product.price + addonPrice)
    } else {
      cart.push(cartItem)
    }

    wx.setStorageSync('cafe_cart', cart)
    showToast('已加入购物车', 'success')
    this._navTimer = setTimeout(() => wx.navigateBack(), 1200)
  }
})