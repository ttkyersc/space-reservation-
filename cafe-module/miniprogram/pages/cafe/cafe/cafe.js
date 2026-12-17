// cafe.js — 咖啡主页 v1.2
// 功能：菜单展示、分类切换、购物车管理（弹窗）、规格选择浮层（[+])
const { withLoading, showEmpty } = require('../../../utils/loading')
const { safeNavigateTo, showToast } = require('../../../utils/util')
const api = require('../../../utils/api')

Page({
  data: {
    _loading: false,
    _loadingType: 'list',
    _empty: false,
    _theme: 'light',
    _error: false,
    _errorMessage: '',
    _phoneBound: false,
    points: 0,
    products: [],
    filteredProducts: [],
    categories: [
      { label: '🔥 推荐', value: 'hot' },
      { label: '☕ 咖啡', value: 'coffee' },
      { label: '🥤 特饮', value: 'special' },
      { label: '🍰 甜品', value: 'dessert' }
    ],
    currentCategory: 'hot',
    // 购物车
    cart: [],
    cartTotal: 0,
    cartAmount: 0,
    // 购物车管理弹窗
    showCartModal: false,
    // 规格选择浮层
    showSpecModal: false,
    specProduct: null,
    specTemp: '',
    specSugar: '',
    specAddons: [],
    specQuantity: 1,
    specTotal: 0,
    // 加购飞入动画
    _flyAnimating: false,
    _flyStyle: '',
    _cartBounce: false
  },

  onLoad() {
    const app = getApp()
    this.setData({ _theme: app.globalData.theme || 'light' })
    this.checkPhoneAndLoad()
    this.loadCartFromStorage()
  },

  onShow() {
    const app = getApp()
    const data = { _theme: app.globalData.theme || 'light' }

    const user = app.globalData.userInfo
    if (user) {
      data.points = user.points || 0
      data._phoneBound = !!user.phone
      // 如果用户已绑定手机但之前没加载菜单，触发加载
      if (user.phone && this.data.products.length === 0 && !this.data._loading) {
        this.loadData()
      }
    } else {
      data._phoneBound = false
    }

    this.setData(data)
    this.loadCartFromStorage()
  },

  onPullDownRefresh() {
    this.loadData().then(() => wx.stopPullDownRefresh())
  },

  /* ================================================
     手机号 & 菜单加载
     ================================================ */
  checkPhoneAndLoad() {
    const app = getApp()
    const user = app.globalData.userInfo
    if (user && user.phone) {
      this.setData({ _phoneBound: true })
      this.loadData()
    } else {
      this.setData({ _phoneBound: false, _loading: false })
      if (!user) {
        if (app._loginPromise)
          app._loginPromise.then(() => {
            this.checkPhoneAndLoad()
          })
      }
    }
  },

  async loadData() {
    // 修复：缓存已由 api.js getCoffeeProducts 统一管理，无需手动读写
    await withLoading(this, 'list', async () => {
      const res = await api.getCoffeeProducts()
      const products = res.data || []
      this.setData({ products })
      this.filterByCategory(this.data.currentCategory)
      if (products.length === 0) {
        showEmpty(this, 'noData', '暂无商品')
      }
    })
  },

  filterByCategory(category) {
    const { products } = this.data
    let filtered = []
    if (category === 'hot') {
      filtered = products.filter(p => p.hot)
      if (filtered.length === 0) filtered = products.slice(0, 6)
    } else {
      filtered = products.filter(p => p.category === category)
    }
    this.setData({ filteredProducts: filtered, currentCategory: category })
  },

  onCategoryChange(e) {
    const category = e.currentTarget.dataset.value
    this.filterByCategory(category)
  },

  /* ================================================
     规格选择浮层（点击 [+])
     ================================================ */
  /** 打开规格浮层（带飞入动画） */
  onShowSpecModal(e) {
    if (e && e.currentTarget) {
      const productId = e.currentTarget.dataset.id
      const product = this.data.products.find(p => p._id === productId)
      if (!product) return

      // 加购飞入动画：从按钮位置飞向购物车
      this._triggerFlyAnimation(e)

      this.setData({
        specProduct: product,
        showSpecModal: true,
        specTemp:
          product.specs && product.specs.temp && product.specs.temp.length > 0
            ? product.specs.temp[0]
            : '',
        specSugar:
          product.specs && product.specs.sugar && product.specs.sugar.length > 0
            ? product.specs.sugar[0]
            : '',
        specAddons: [],
        specQuantity: 1
      })
      this.calcSpecTotal()
    }
  },

  /** 触发加购飞入动画 */
  _triggerFlyAnimation(e) {
    try {
      const query = wx.createSelectorQuery().in(this)
      query.select(`.add-btn-${e.currentTarget.dataset.id || '0'}`).boundingClientRect()
      query.select('.cart-bar').boundingClientRect()
      query.exec(res => {
        if (!res || res.length < 2 || !res[0] || !res[1]) return
        const btn = res[0]
        const cart = res[1]
        const startX = btn.left + btn.width / 2 - 8
        const startY = btn.top + btn.height / 2 - 8
        const endX = cart.left + cart.width / 2 - 8
        const endY = cart.top - 8
        const dx = endX - startX
        const dy = endY - startY
        this.setData({
          _flyAnimating: true,
          _flyStyle: `left:${startX}px;top:${startY}px;--fly-dx:${dx}px;--fly-dy:${dy}px;`
        })
        // 动画结束后复位
        setTimeout(() => {
          this.setData({ _flyAnimating: false, _flyStyle: '' })
          // 购物车栏弹跳反馈
          this.setData({ _cartBounce: true })
          setTimeout(() => this.setData({ _cartBounce: false }), 500)
        }, 700)
      })
    } catch (e) {
      /* 静默失败，不影响功能 */
    }
  },

  onSpecTempSelect(e) {
    this.setData({ specTemp: e.currentTarget.dataset.value })
  },

  onSpecSugarSelect(e) {
    this.setData({ specSugar: e.currentTarget.dataset.value })
  },

  onSpecAddonToggle(e) {
    const { name } = e.currentTarget.dataset
    const addons = [...this.data.specAddons]
    const idx = addons.indexOf(name)
    if (idx > -1) addons.splice(idx, 1)
    else addons.push(name)
    this.setData({ specAddons: addons })
    this.calcSpecTotal()
  },

  onSpecDecrease() {
    if (this.data.specQuantity > 1) {
      this.setData({ specQuantity: this.data.specQuantity - 1 })
      this.calcSpecTotal()
    }
  },

  onSpecIncrease() {
    if (this.data.specQuantity < 10) {
      this.setData({ specQuantity: this.data.specQuantity + 1 })
      this.calcSpecTotal()
    }
  },

  /** 计算规格浮层总价 */
  calcSpecTotal() {
    const { specProduct, specQuantity, specAddons } = this.data
    if (!specProduct) return
    let addonPrice = 0
    if (specProduct.addons) {
      specProduct.addons.forEach(a => {
        if (specAddons.includes(a.name)) addonPrice += a.price
      })
    }
    this.setData({ specTotal: (specProduct.price + addonPrice) * specQuantity })
  },

  /** 确认加入购物车 */
  onSpecConfirm() {
    const { specProduct, specTemp, specSugar, specAddons, specQuantity, specTotal } = this.data
    if (!specProduct) return

    // 检查余额
    const app = getApp()
    const balance = (app.globalData.userInfo && app.globalData.userInfo.points) || 0
    if (balance < this.data.cartAmount + specTotal) {
      showToast('余额不足，请到店充值')
      return
    }

    const cartItem = {
      productId: specProduct._id,
      name: specProduct.name,
      unitPrice: specProduct.price,
      quantity: specQuantity,
      subtotal: specTotal,
      specs: {
        temp: specTemp,
        sugar: specSugar,
        addons: specAddons
      }
    }

    const cart = [...this.data.cart]
    // 相同商品 + 相同规格 → 数量累加
    const existing = cart.find(item => {
      return (
        item.productId === cartItem.productId &&
        JSON.stringify(item.specs) === JSON.stringify(cartItem.specs)
      )
    })

    if (existing) {
      existing.quantity += cartItem.quantity
      existing.subtotal =
        existing.quantity *
        (specProduct.price + this.calcItemAddonPrice(specProduct._id, cartItem.specs))
    } else {
      cart.push(cartItem)
    }

    this.updateCart(cart)
    this.setData({ showSpecModal: false })
    // 加购成功：购物车栏弹跳反馈 + 震动
    this.setData({ _cartBounce: true })
    setTimeout(() => this.setData({ _cartBounce: false }), 500)
    wx.vibrateShort({ type: 'light' }).catch(() => {})
    showToast('已加入购物车', 'success')
  },

  onSpecClose() {
    this.setData({ showSpecModal: false })
  },

  /* ================================================
     购物车管理弹窗
     ================================================ */
  /** 点击购物车栏 → 打开管理弹窗 */
  onCartBarTap() {
    if (this.data.cart.length === 0) {
      showToast('购物车为空')
      return
    }
    this.setData({ showCartModal: true })
  },

  onCartClose() {
    this.setData({ showCartModal: false })
  },

  onCartItemIncrease(e) {
    const idx = e.currentTarget.dataset.index
    if (idx === undefined) return
    const item = this.data.cart[idx]
    if (!item) return
    const cart = [...this.data.cart]
    cart[idx] = { ...cart[idx], quantity: item.quantity + 1 }
    cart[idx].subtotal =
      cart[idx].quantity *
      (cart[idx].unitPrice + this.calcItemAddonPrice(cart[idx].productId, cart[idx].specs))
    this.updateCart(cart)
  },

  onCartItemDecrease(e) {
    const idx = e.currentTarget.dataset.index
    if (idx === undefined) return
    const item = this.data.cart[idx]
    if (!item) return
    const cart = [...this.data.cart]
    if (item.quantity <= 1) {
      // 减到 0 自动删除
      cart.splice(idx, 1)
    } else {
      cart[idx] = { ...cart[idx], quantity: item.quantity - 1 }
      cart[idx].subtotal =
        cart[idx].quantity *
        (cart[idx].unitPrice + this.calcItemAddonPrice(cart[idx].productId, cart[idx].specs))
    }
    this.updateCart(cart)
  },

  onCartItemDelete(e) {
    const idx = e.currentTarget.dataset.index
    if (idx === undefined) return
    const cart = [...this.data.cart]
    cart.splice(idx, 1)
    this.updateCart(cart)
    if (cart.length === 0) {
      this.setData({ showCartModal: false })
    }
  },

  /* ================================================
     购物车通用
     ================================================ */
  /** 计算某商品的加料总价（productId 从 cartItem 传入，specs 是其 specs 字段） */
  calcItemAddonPrice(productId, specs) {
    if (!specs || !specs.addons || specs.addons.length === 0) return 0
    const product = this.data.products.find(p => p._id === productId)
    if (!product || !product.addons) return 0
    return specs.addons.reduce(
      (sum, n) => sum + (product.addons.find(a => a.name === n)?.price || 0),
      0
    )
  },

  /** 更新购物车（预计算 _specsStr 避免 WXML 中调用 JSON.stringify） */
  updateCart(cart) {
    const cartTotal = cart.reduce((sum, item) => sum + item.quantity, 0)
    const cartAmount = cart.reduce((sum, item) => sum + item.subtotal, 0)
    // 为每个商品预计算 WXML 中无法直接调用的值
    const enrichedCart = cart.map(item => ({
      ...item,
      _specsStr: JSON.stringify(item.specs),
      _addonsStr:
        item.specs && item.specs.addons && item.specs.addons.length > 0
          ? item.specs.addons.join('、')
          : ''
    }))
    this.setData({ cart: enrichedCart, cartTotal, cartAmount })
    wx.setStorageSync('cafe_cart', enrichedCart)
  },

  /** 从 Storage 恢复购物车 */
  loadCartFromStorage() {
    try {
      let cart = wx.getStorageSync('cafe_cart') || []
      if (cart.length > 0) {
        // 补充 _specsStr（旧数据可能没有）
        cart = cart.map(item => ({
          ...item,
          _specsStr: item._specsStr || JSON.stringify(item.specs),
          _addonsStr:
            item._addonsStr ||
            (item.specs && item.specs.addons && item.specs.addons.length > 0
              ? item.specs.addons.join('、')
              : '')
        }))
        const cartTotal = cart.reduce((sum, item) => sum + item.quantity, 0)
        const cartAmount = cart.reduce((sum, item) => sum + item.subtotal, 0)
        this.setData({ cart, cartTotal, cartAmount })
      }
    } catch (e) {
      /* ignore */
    }
  },

  /* ================================================
     导航
     ================================================ */
  goToProductDetail(e) {
    const id = e.currentTarget.dataset.id
    safeNavigateTo(`/pages/cafe/productDetail/productDetail?id=${id}`)
  },

  goToCheckout() {
    if (this.data.cartTotal === 0) {
      showToast('购物车为空')
      return
    }
    safeNavigateTo('/pages/cafe/checkout/checkout')
  },

  goToMyOrders() {
    safeNavigateTo('/pages/cafe/myOrders/myOrders')
  },

  goToBindPhone() {
    safeNavigateTo('/pages/cafe/bindPhone/bindPhone')
  },

  /** 阻止弹窗背景滚动 */
  preventDefault() {
    /* 阻止默认滚动行为 */
  },

  onShareAppMessage() {
    return { title: '青年社区 - 咖啡', path: 'pages/cafe/cafe', imageUrl: '/images/logo.png' }
  }
})
