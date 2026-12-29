// Original artwork for Orion Harness · Adolfo GM, OrionLabs · Apache-2.0
import fs from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
fs.mkdirSync('assets', { recursive: true })
const write = (name, data) => fs.writeFileSync('assets/' + name, data)
function icon(size, mac = false) {
  const canvas = createCanvas(size, size),
    c = canvas.getContext('2d')
  c.scale(size / 512, size / 512)
  if (mac) {
    c.beginPath()
    c.roundRect(32, 32, 448, 448, 106)
    const g = c.createLinearGradient(0, 0, 512, 512)
    g.addColorStop(0, '#1c1232')
    g.addColorStop(1, '#050409')
    c.fillStyle = g
    c.fill()
    c.translate(42, 42)
    c.scale(0.84, 0.84)
  }
  const path =
    'M 289 54 C 165 110 178 312 328 340 C 381 350 421 335 464 301 C 448 396 362 469 257 469 C 137 469 42 376 42 257 C 42 122 164 22 289 54 Z'
  const { Path2D } = api
  const silhouette = new Path2D(path)
  const g = c.createLinearGradient(160, 55, 304, 458)
  g.addColorStop(0, '#faf0ff')
  g.addColorStop(0.18, '#dfaeff')
  g.addColorStop(0.5, '#bd62ff')
  g.addColorStop(0.82, '#8835ff')
  g.addColorStop(1, '#6415f5')
  c.fillStyle = g
  c.shadowColor = '#963bff'
  c.shadowBlur = size * 0.062
  c.fill(silhouette)
  c.shadowBlur = 0
  c.fill(silhouette)
  c.lineJoin = 'round'
  c.strokeStyle = '#e5afff'
  c.lineWidth = size < 32 ? 12 : 6
  c.stroke(silhouette)
  c.save()
  c.clip(silhouette)
  c.strokeStyle = '#efd6ff'
  c.lineWidth = 9
  c.shadowBlur = size * 0.028
  c.shadowColor = '#e7bdff'
  c.stroke(new Path2D('M 286 51 C 127 94 156 341 323 364 C 390 370 444 342 468 301'))
  c.fillStyle = '#f1cfff'
  c.fill(
    new Path2D(
      'M 75 253 C 79 124 201 61 293 52 C 174 25 38 123 43 256 C 45 336 93 400 143 430 C 97 374 70 329 75 253',
    ),
  )
  c.restore()
  function star(x, y, r, color) {
    c.save()
    c.translate(x, y)
    c.scale(r / 100, r / 100)
    c.fillStyle = color
    c.shadowColor = '#ce66ff'
    c.shadowBlur = size * 0.045
    c.fill(
      new Path2D(
        'M 0 -100 C 13 -28 21 -17 90 0 C 22 13 12 27 0 100 C -13 27 -22 13 -90 0 C -21 -17 -13 -28 0 -100 Z',
      ),
    )
    c.restore()
  }
  star(353, 178, 84, '#eed3ff')
  if (size > 24) star(444, 89, 32, '#b961ff')
  return canvas
}
const api = await import('@napi-rs/canvas')
function dib(canvas) {
  const size = canvas.width
  const rgba = canvas.getContext('2d').getImageData(0, 0, size, size).data
  const stride = Math.ceil(size / 32) * 4
  const b = Buffer.alloc(40 + size * size * 4 + size * stride)
  b.writeUInt32LE(40, 0)
  b.writeUInt32LE(size, 4)
  b.writeUInt32LE(size * 2, 8)
  b.writeUInt16LE(1, 12)
  b.writeUInt16LE(32, 14)
  b.writeUInt32LE(size * size * 4, 20)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p = ((size - 1 - y) * size + x) * 4,
        q = 40 + (y * size + x) * 4
      b[q] = rgba[p + 2]
      b[q + 1] = rgba[p + 1]
      b[q + 2] = rgba[p]
      b[q + 3] = rgba[p + 3]
      if (!rgba[p + 3]) b[40 + size * size * 4 + y * stride + (x >> 3)] |= 128 >> (x % 8)
    }
  return b
}
function ico() {
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const head = Buffer.alloc(6 + sizes.length * 16)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  const images = sizes.map((size, i) => {
    const c = icon(size),
      image = size <= 64 ? dib(c) : c.toBuffer('image/png')
    const b = 6 + i * 16
    head[b] = head[b + 1] = size % 256
    head.writeUInt16LE(1, b + 4)
    head.writeUInt16LE(32, b + 6)
    head.writeUInt32LE(image.length, b + 8)
    head.writeUInt32LE(offset, b + 12)
    offset += image.length
    return image
  })
  return Buffer.concat([head, ...images])
}
function icns() {
  const part = (tag, data) => {
    const b = Buffer.alloc(8)
    b.write(tag)
    b.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([b, data])
  }
  const entries = {
    icp4: 16,
    icp5: 32,
    icp6: 64,
    ic07: 128,
    ic08: 256,
    ic09: 512,
    ic10: 1024,
    ic11: 32,
    ic12: 64,
    ic13: 256,
    ic14: 512,
  }
  return part(
    'icns',
    Buffer.concat(
      Object.entries(entries).map(([tag, size]) => part(tag, icon(size, true).toBuffer('image/png'))),
    ),
  )
}
write('orion.ico', ico())
write('orion.icns', icns())
write('orion.png', icon(512).toBuffer('image/png'))
write('mark.png', icon(128).toBuffer('image/png'))

let seed = 87621
function rand() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const pick = a => a[Math.floor(rand() * a.length)]
const pixel = (c, x, y, color, w = 1, h = 1) => {
  c.fillStyle = color
  c.fillRect(Math.round(x), Math.round(y), w, h)
}
const line = (c, x1, y1, x2, y2, col, w = 1) => {
  const steps = Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), 1)
  for (let i = 0; i <= steps; i++)
    pixel(c, x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps, col, w, w)
}
function shine(c, x, y, s = 2, base = '#cb8fff') {
  pixel(c, x - s, y, base, 2 * s + 1)
  pixel(c, x, y - s, base, 1, 2 * s + 1)
  if (s >= 3) pixel(c, x - 1, y - 1, base, 3, 3)
  pixel(c, x, y, '#fff2ff')
}
function glow(c, x, y, r, col) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, col)
  g.addColorStop(1, 'rgba(48,6,130,0)')
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
}
function moon(c, cx, cy, r) {
  glow(c, cx, cy, r * 2.35, '#982cff88')
  for (let x = -r; x <= r; x++)
    for (let y = -r; y <= r; y++) {
      const d = Math.hypot(x, y),
        inner = Math.hypot(x - r * 0.41, y + r * 0.32) - r * 0.88
      if (d > r || inner < 0) continue
      const p = y / r,
        edge = Math.min(r - d, inner)
      let color =
        edge < 0.99
          ? '#ecc7ff'
          : inner < 2.3
            ? '#d786ff'
            : p < -0.42
              ? '#ebaaff'
              : p < -0.08
                ? '#d688ff'
                : p < 0.44
                  ? '#c265ff'
                  : p < 0.8
                    ? '#af4fff'
                    : '#8a35f3'
      if (rand() < 0.09 && edge > 2) color = pick(['#dd8fff', '#cb73ff'])
      pixel(c, cx + x, cy + y, color)
    }
  shine(c, cx + r * 0.58, cy - r * 0.34, Math.floor(r * 0.18), '#e5acff')
}
function tree(c, x, y, h, col, lit) {
  pixel(c, x, y - h, col, 1, h)
  for (let i = 2; i < h - 1; i++) {
    const width = Math.floor(i * 0.24 * (0.53 + (i % 5) / 7))
    pixel(c, x - width, y - h + i, col, 2 * width + 1)
    if (rand() < 0.47) pixel(c, x + width, y - h + i, lit)
  }
}
function panorama() {
  const canvas = createCanvas(264, 101),
    c = canvas.getContext('2d')
  const p = (...args) => pixel(c, ...args)
  const ln = (...args) => line(c, ...args)
  for (let x = 0; x < 264; x++)
    for (let y = 2; y < 85; y++) {
      const ax = 1 - Math.pow(Math.abs(x - 128) / 128, 1.9)
      const intensity = Math.min(1, Math.max(0, ax)) * Math.pow(y / 80, 2)
      if (rand() > 0.4 && intensity < 0.03) continue
      const d = Math.floor(Math.max(0, Math.min(8, Math.pow(intensity, 0.76) * 8.6 + (rand() - 0.5) * 0.42)))
      if (d > 0)
        p(
          x,
          y,
          ['', '#090513', '#0e071e', '#14092d', '#1f0c46', '#2a0f5d', '#411784', '#6024ad', '#8735d6'][d],
        )
    }
  glow(c, 128, 56, 65, '#751eed55')
  for (let i = 0; i < 157; i++) {
    let x = Math.floor(rand() * 254) + 5,
      y = Math.floor(rand() * 73) + 2
    if (Math.abs(x - 132) > 92 && rand() < 0.45) continue
    if (Math.hypot(x - 128, y - 33) < 21) continue
    p(x, y, pick(['#7634c6', '#c47bff', '#552593', '#4c2178', '#7634c6', '#e3aaff']))
  }
  for (const [x, y, s] of [
    [43, 41, 1],
    [82, 18, 2],
    [69, 49, 1],
    [162, 11, 1],
    [180, 35, 2],
    [221, 31, 1],
    [234, 54, 2],
    [98, 43, 1],
    [22, 64, 1],
  ])
    shine(c, x, y, s)
  for (const [x, y, l] of [
    [49, 29, 16],
    [153, 30, 22],
    [199, 13, 12],
  ]) {
    for (let k = 0; k < l; k++)
      p(
        x + k,
        y - k * 0.47,
        k < 2 ? '#f0bcff' : k < 5 ? '#a45dff' : k < 9 ? '#7532c8' : k < 14 ? '#411886' : '#2d105b',
      )
  }
  // Render the moon over a recessed cloud layer.
  for (const [cx, cy, w] of [
    [91, 50, 33],
    [151, 48, 31],
    [179, 54, 38],
    [63, 56, 40],
    [126, 61, 43],
    [161, 63, 40],
    [93, 65, 46],
  ]) {
    for (let i = 0; i < 12; i++)
      p(
        cx + (rand() - 0.5) * w * 0.95,
        cy - Math.round(rand() * 3),
        pick(['#5720a8', '#702dca', '#9545ec', '#451689']),
        1 + Math.floor(rand() * w * 0.42),
      )
  }
  moon(c, 128, 33, 20)
  function ridge(peaks, col, light, shade, edge) {
    let q = 1
    for (let x = peaks[0][0]; x < peaks.at(-1)[0]; x++) {
      while (x > peaks[q][0]) q++
      const [a, b] = peaks[q - 1],
        [d, e] = peaks[q]
      const level = Math.round(b + ((e - b) * (x - a)) / (d - a) + (rand() - 0.5) * 2)
      p(x, level, col, 1, Math.max(1, edge - level))
      const lit = b > e !== x < 130
      p(x, level, lit ? light : shade, 1, lit ? 1 + Math.floor(rand() * 3) : 1)
      if (lit && x % 4 < 2)
        for (let k = 1; k < 5 + rand() * 7; k++) if (rand() < 0.7 && level + k < edge) p(x, level + k, shade)
    }
  }
  ridge(
    [
      [15, 78],
      [47, 64],
      [55, 67],
      [73, 53],
      [88, 64],
      [96, 61],
      [113, 72],
      [121, 70],
      [127, 74],
      [140, 66],
      [152, 69],
      [173, 56],
      [179, 59],
      [193, 51],
      [202, 63],
      [222, 58],
      [246, 79],
    ],
    '#37146b',
    '#ca6aff',
    '#702bbf',
    79,
  )
  ridge(
    [
      [9, 80],
      [30, 66],
      [45, 56],
      [67, 72],
      [77, 68],
      [81, 70],
      [89, 67],
      [110, 76],
      [127, 78],
      [146, 77],
      [166, 71],
      [180, 66],
      [197, 68],
      [224, 61],
      [248, 79],
    ],
    '#230e45',
    '#8339d3',
    '#441583',
    80,
  )
  // Lake and broken reflections
  for (let y = 78; y < 98; y++) {
    p(12, y, y < 80 ? '#542293' : y < 84 ? '#2c0e5b' : y < 92 ? '#1b0a38' : '#0d071d', 240)
    for (let j = 0; j < 9; j++) {
      const x = (rand() - 0.5) * (9 + (y - 77) * 2)
      p(
        127 + x,
        y,
        pick(y > 91 ? ['#421568', '#210d3e'] : ['#a84bfc', '#7130c4', '#ea9bff', '#571998']),
        1 + Math.floor(rand() * 6),
      )
    }
    for (let j = 0; j < 16; j++)
      p(40 + rand() * 179, y, pick(['#492082', '#572190', '#2d1056', '#250a42']), 1 + Math.floor(rand() * 7))
  }
  for (let x = 12; x < 253; x++) {
    const delta = Math.abs(x - 129)
    const h = Math.max(0, Math.floor((delta - 24) / 9 + rand() * 4))
    if (delta > 21) tree(c, x, 81, h + 1, '#130721', '#2d0e50')
  }
  // Right-hand observatory
  const ink = '#100820'
  p(177, 62, ink, 36, 17)
  p(181, 58, ink, 21, 13)
  for (let x = -11; x <= 11; x++) {
    const top = 59 - Math.sqrt(121 - x * x)
    p(190 + x, top, ink, 1, Math.ceil(62 - top))
    p(190 + x, top, x < 1 ? '#d687ff' : '#8438db')
    if (x < 0) p(190 + x, top + 1, '#742ecc', 1, 2)
    if (x < -3) p(190 + x, top + 3, '#4e1b94', 1, Math.floor(59 - top))
    if (x > 4) p(190 + x, top + 1, '#311162', 1, Math.floor(59 - top))
  }
  for (let i = 0; i < 4; i++) ln(186 + i, 50, 181 + i, 59, ink)
  ln(183, 52, 169, 40, '#bb73ff', 4)
  ln(183, 53, 169, 41, '#331060', 3)
  ln(167, 42, 171, 38, '#c578ff', 2)
  ln(168, 43, 172, 39, '#130721', 2)
  p(178, 60, '#8b46ef', 25)
  p(179, 61, '#271144', 22, 6)
  p(178, 62, '#be75fb', 1, 7)
  p(177, 67, '#7035bf', 26)
  for (let x = 181; x <= 200; x += 5) {
    p(x, 63, '#0c0616', 3, 3)
    p(x, 63, x > 194 ? '#6d21c3' : '#dc8cff', 2, 2)
  }
  p(206, 53, ink, 1, 14)
  p(206, 53, '#fbafff')
  p(204, 56, '#6828b3', 5)
  p(173, 70, ink, 42, 10)
  p(173, 70, '#4d1a89', 42)
  // Foreground cliffs and evergreen silhouettes
  for (let x = 0; x < 264; x++) {
    const delta = Math.abs(x - 130)
    const edge =
      x < 130
        ? 70 + Math.floor((x - 30) * 0.2 + Math.sin(x * 0.16) * 1.8)
        : 70 + Math.floor((219 - x) * 0.18 + Math.sin(x * 0.13) * 2)
    const y = Math.max(69, edge) + (rand() < 0.5 ? 1 : 0)
    if (delta > 40) {
      p(x, y, '#0b0512', 1, 101 - y)
      if (delta < 95 && rand() > 0.22)
        p(x, y, pick(['#5b2498', '#913bec', '#41167e']), 1, Math.ceil(rand() * 2))
      if (delta < 70 && rand() < 0.4) p(x, y + 4, '#280b4c', 1, Math.floor(rand() * 4))
    } else if (delta > 21) {
      const h = 100 - Math.floor((delta - 20) * 0.7)
      p(x, h, '#0b0512', 1, 102 - h)
    }
  }
  for (const [x, y, h] of [
    [26, 77, 17],
    [35, 74, 26],
    [42, 75, 19],
    [48, 78, 35],
    [55, 78, 22],
    [64, 79, 17],
    [72, 81, 12],
    [14, 81, 10],
    [218, 75, 18],
    [226, 75, 30],
    [236, 79, 21],
    [245, 77, 15],
    [199, 80, 13],
    [210, 76, 12],
    [169, 82, 8],
  ]) {
    tree(c, x, y, h, '#090410', '#431477')
  }
  // A tiny stargazing cat
  p(75, 79, '#5b209e', 19)
  p(75, 80, '#090411', 20, 7)
  p(80, 72, '#a550ff', 6, 8)
  p(79, 74, '#090411', 7, 6)
  p(80, 68, '#af68ff', 8, 6)
  p(80, 66, '#a24cfc', 2, 5)
  p(86, 66, '#c579ff', 2, 5)
  p(81, 69, '#090411', 6, 5)
  p(81, 68, '#090411', 1, 5)
  p(86, 68, '#090411', 1, 5)
  p(80, 71, '#090411', 7, 3)
  p(79, 78, ink, 2, 2)
  p(74, 77, '#240942', 6, 2)
  p(73, 75, '#6523a6', 2, 3)
  p(73, 74, '#b46dff', 3)
  p(81, 74, '#bc42ff', 5)
  p(84, 71, '#e3a2ff')
  p(86, 71, '#fff0ff')
  for (let i = 0; i < 43; i++) {
    const x = rand() < 0.5 ? 16 + rand() * 68 : 176 + rand() * 64
    p(x, 82 + rand() * 12, pick(['#250842', '#221039', '#47165a']), Math.floor(rand() * 3) + 1)
  }
  const img = c.getImageData(0, 0, 264, 101)
  for (let x = 0; x < 264; x++)
    for (let y = 0; y < 101; y++) {
      const off = (y * 264 + x) * 4
      const alpha = Math.max(0, Math.min(1, (x - 2) / 37, (261 - x) / 37, (100 - y) / 9, y / 12))
      img.data[off + 3] = Math.round(img.data[off + 3] * alpha)
    }
  c.putImageData(img, 0, 0)
  return canvas
}
const sky = panorama()
function traveler() {
  const a = createCanvas(104, 45),
    c = a.getContext('2d')
  const p = (...args) => pixel(c, ...args)
  for (let i = 0; i < 30; i++)
    p(rand() * 100, rand() * 39, pick(['#752bcd', '#582498', '#482380', '#34105c']))
  shine(c, 27, 16, 1, '#8952cc')
  shine(c, 71, 8, 2, '#965ce4')
  shine(c, 91, 26, 1, '#a669f8')
  shine(c, 11, 32, 1, '#794aab')
  const map = [
    '       .+++++.        ',
    '     .+#######+.      ',
    '    .###+++++###+     ',
    '    +##+.....+###.    ',
    '   .##+..:...:++#+    ',
    '   .##+......:++#+    ',
    '    +#+.....:::++.  +.',
    '    .++:....:::++  +#.',
    '     .++++::++#+..+#: ',
    '   .:::+#######+##+:  ',
    '   :+::+#++:+##+:+:   ',
    '   :+::##++:+##+:     ',
    '   :+++##:+:+++:      ',
    '   .##+#+++++++.      ',
    '   .+:.#+++.+#+.      ',
    '      +##+  :##+.     ',
    '     .##+:   +##:     ',
    '     .++:    .+:.     ',
  ]
  const colors = { '.': '#462078', ':': '#713eb9', '+': '#a16ae8', '#': '#e0bcff' }
  for (const [i, row] of map.entries())
    for (const [j, k] of [...row].entries()) if (colors[k]) p(40 + j, 12 + i, colors[k])
  p(48, 16, '#ebcaff', 2)
  p(47, 17, '#c798ff')
  line(c, 42, 25, 33, 25, '#6636a6')
  line(c, 33, 25, 28, 30, '#6636a6')
  line(c, 28, 30, 24, 30, '#6636a6')
  line(c, 24, 30, 19, 26, '#6636a6')
  line(c, 19, 26, 13, 26, '#6636a6')
  line(c, 13, 26, 10, 23, '#6636a6')
  for (let i = 0; i < 10; i++)
    p(32 + rand() * 40, 35 + rand() * 5, pick(['#5c288d', '#301445']), Math.ceil(rand() * 5))
  return a.toBuffer('image/png')
}
write('traveler.png', traveler())
write('night.png', sky.toBuffer('image/png'))
function scaled(canvas, k) {
  const result = createCanvas(canvas.width * k, canvas.height * k),
    ctx = result.getContext('2d')
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(canvas, 0, 0, result.width, result.height)
  return result.toBuffer('image/png')
}
if (process.argv.includes('--preview')) fs.writeFileSync('../night-preview.png', scaled(sky, 4))
