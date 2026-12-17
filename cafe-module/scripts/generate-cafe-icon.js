/**
 * 生成咖啡 Tab 图标 v2 — 放大内容比例，匹配其他图标
 * 目标：内容区域 68-74px，边距 ~4-7px，与 home/events 图标比例一致
 */
const { PNG } = require('pngjs')
const fs = require('fs')

const W = 81,
  H = 81

function createIcon(color) {
  const png = new PNG({ width: W, height: H })
  // 透明背景
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4
      png.data[idx] = png.data[idx + 1] = png.data[idx + 2] = 0
      png.data[idx + 3] = 0
    }

  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return
    const idx = (y * W + x) * 4
    png.data[idx] = r
    png.data[idx + 1] = g
    png.data[idx + 2] = b
    png.data[idx + 3] = a
  }

  const hLine = (x1, x2, y, r, g, b, a = 255) => {
    for (let x = x1; x <= x2; x++) set(x, y, r, g, b, a)
  }

  const vLine = (x, y1, y2, r, g, b, a = 255) => {
    for (let y = y1; y <= y2; y++) set(x, y, r, g, b, a)
  }

  const line = (x0, y0, x1, y1, r, g, b, a = 255) => {
    const dx = Math.abs(x1 - x0),
      dy = Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1,
      sy = y0 < y1 ? 1 : -1
    let err = dx - dy,
      x = x0,
      y = y0
    while (true) {
      set(x, y, r, g, b, a)
      if (x === x1 && y === y1) break
      const e2 = 2 * err
      if (e2 > -dy) {
        err -= dy
        x += sx
      }
      if (e2 < dx) {
        err += dx
        y += sy
      }
    }
  }

  const fillRect = (x1, y1, x2, y2, r, g, b, a = 255) => {
    for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) set(x, y, r, g, b, a)
  }

  // 圆角矩形
  const roundRect = (x1, y1, x2, y2, rad, r, g, b, a = 255) => {
    for (let y = y1; y <= y2; y++)
      for (let x = x1; x <= x2; x++) {
        const tl = x < x1 + rad && y < y1 + rad
        const tr = x > x2 - rad && y < y1 + rad
        const bl = x < x1 + rad && y > y2 - rad
        const br = x > x2 - rad && y > y2 - rad
        let skip = false
        if (tl) {
          const dx = x - (x1 + rad),
            dy = y - (y1 + rad)
          skip = dx * dx + dy * dy > rad * rad
        }
        if (tr) {
          const dx = x - (x2 - rad),
            dy = y - (y1 + rad)
          skip = dx * dx + dy * dy > rad * rad
        }
        if (bl) {
          const dx = x - (x1 + rad),
            dy = y - (y2 - rad)
          skip = dx * dx + dy * dy > rad * rad
        }
        if (br) {
          const dx = x - (x2 - rad),
            dy = y - (y2 - rad)
          skip = dx * dx + dy * dy > rad * rad
        }
        if (!skip) set(x, y, r, g, b, a)
      }
  }

  // ===== 绘制放大的咖啡杯 =====
  // 杯子尺寸：宽 50px，高 44px，居中偏左放置（给杯把留空间）
  const cx = 39 // 杯身中心 x
  const cupW = 50,
    cupH = 44
  const cupL = cx - cupW / 2 // 14
  const cupR = cx + cupW / 2 // 64
  const cupT = 20 // 杯顶
  const cupB = cupT + cupH // 64

  // 杯身（圆角矩形）
  roundRect(cupL, cupT, cupR, cupB, 5, color.r, color.g, color.b, color.a)

  // 杯口线（加粗）
  hLine(cupL + 3, cupR - 3, cupT, color.r, color.g, color.b)
  hLine(cupL + 3, cupR - 3, cupT + 1, color.r, color.g, color.b)

  // 咖啡液面
  fillRect(cupL + 4, cupT + 7, cupR - 4, cupT + 10, 160, 130, 100, color.a)

  // 杯底加粗
  hLine(cupL + 3, cupR - 3, cupB, color.r, color.g, color.b)
  hLine(cupL + 3, cupR - 3, cupB - 1, color.r, color.g, color.b)

  // 杯把（右侧弧线）
  const hx = cupR - 1 // 从杯身右侧开始
  for (let y = cupT + 8; y <= cupT + 32; y += 1) {
    // 杯把向外凸出 8px 再回来，形成弧形
    const t = ((y - (cupT + 8)) / 24) * Math.PI // 0 to PI
    const offset = 8 * Math.sin(t)
    const px = hx + Math.round(offset)
    set(px, y, color.r, color.g, color.b, color.a)
    set(px + 1, y, color.r, color.g, color.b, color.a * 0.8)
  }

  // 杯底托盘
  roundRect(cupL - 3, cupB + 2, cupR + 3, cupB + 6, 3, color.r, color.g, color.b, color.a * 0.7)
  // 托盘底面
  hLine(cupL - 1, cupR + 1, cupB + 6, color.r, color.g, color.b, color.a * 0.9)

  // 蒸汽（3条波浪线，从杯口上方升起）
  // 蒸汽1 - 左
  line(24, 16, 22, 12, color.r, color.g, color.b, color.a * 0.6)
  line(22, 12, 25, 8, color.r, color.g, color.b, color.a * 0.6)
  line(25, 8, 23, 4, color.r, color.g, color.b, color.a * 0.5)
  line(23, 4, 26, 1, color.r, color.g, color.b, color.a * 0.4)

  // 蒸汽2 - 中
  line(38, 17, 36, 12, color.r, color.g, color.b, color.a * 0.6)
  line(36, 12, 40, 8, color.r, color.g, color.b, color.a * 0.6)
  line(40, 8, 37, 3, color.r, color.g, color.b, color.a * 0.5)
  line(37, 3, 40, 0, color.r, color.g, color.b, color.a * 0.4)

  // 蒸汽3 - 右
  line(52, 16, 54, 12, color.r, color.g, color.b, color.a * 0.6)
  line(54, 12, 51, 8, color.r, color.g, color.b, color.a * 0.6)
  line(51, 8, 53, 4, color.r, color.g, color.b, color.a * 0.5)
  line(53, 4, 51, 1, color.r, color.g, color.b, color.a * 0.4)

  return png
}

// 生成正常状态（灰色）
const normal = createIcon({ r: 170, g: 170, b: 170, a: 220 })
fs.writeFileSync('miniprogram/images/tab_cafe.png', PNG.sync.write(normal))

// 生成激活状态（蓝色 #4A90D9）
const active = createIcon({ r: 74, g: 144, b: 217, a: 255 })
fs.writeFileSync('miniprogram/images/tab_cafe_active.png', PNG.sync.write(active))

// 验证内容区域
function verify(file) {
  const buf = fs.readFileSync(file)
  const png = PNG.sync.read(buf)
  let minX = 81,
    maxX = 0,
    minY = 81,
    maxY = 0
  for (let y = 0; y < 81; y++)
    for (let x = 0; x < 81; x++)
      if (png.data[(y * 81 + x) * 4 + 3] > 30) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
  const cw = maxX - minX + 1,
    ch = maxY - minY + 1
  console.log(
    file.replace('miniprogram/images/', '') +
      ' -> 内容 ' +
      cw +
      'x' +
      ch +
      ' 边距 上' +
      minY +
      ' 下' +
      (81 - 1 - maxY) +
      ' 左' +
      minX +
      ' 右' +
      (81 - 1 - maxX)
  )
}

verify('miniprogram/images/tab_cafe.png')
verify('miniprogram/images/tab_cafe_active.png')

console.log('✅ 图标已更新')
