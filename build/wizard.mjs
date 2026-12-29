import { createCanvas, loadImage } from '@napi-rs/canvas'
import fs from 'node:fs'
const w = 164,
  h = 314
const c = createCanvas(w, h),
  ctx = c.getContext('2d')
ctx.fillStyle = '#08060e'
ctx.fillRect(0, 0, w, h)
const g = ctx.createRadialGradient(82, 105, 8, 82, 105, 120)
g.addColorStop(0, '#371664')
g.addColorStop(1, '#08060e')
ctx.fillStyle = g
ctx.fillRect(0, 0, w, h)
for (let n = 0; n < 130; n++) {
  const x = ((n + 3) ** 3 * 73) % w,
    y = ((n + 7) ** 2 * 43) % h
  ctx.fillStyle = n % 7 === 0 ? '#c484ff' : '#422463'
  ctx.fillRect(x, y, 1, 1)
}
ctx.drawImage(await loadImage('assets/mark.png'), 32, 44, 100, 100)
ctx.textAlign = 'center'
ctx.fillStyle = '#f1e6ff'
ctx.font = 'bold 18px Arial'
ctx.fillText('Orion Harness', 82, 170)
ctx.fillStyle = '#bf95ff'
ctx.font = '12px Arial'
ctx.fillText('OrionLabs', 82, 190)
ctx.imageSmoothingEnabled = false
ctx.drawImage(await loadImage('assets/night.png'), -50, 213, 264, 101)
const image = ctx.getImageData(0, 0, w, h).data
const bmp = Buffer.alloc(54 + w * h * 3)
bmp.write('BM')
bmp.writeUInt32LE(bmp.length, 2)
bmp.writeUInt32LE(54, 10)
bmp.writeUInt32LE(40, 14)
bmp.writeUInt32LE(w, 18)
bmp.writeUInt32LE(h, 22)
bmp.writeUInt16LE(1, 26)
bmp.writeUInt16LE(24, 28)
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const j = 4 * ((h - 1 - y) * w + x),
      k = 54 + 3 * (y * w + x)
    bmp[k] = image[j + 2]
    bmp[k + 1] = image[j + 1]
    bmp[k + 2] = image[j]
  }
fs.writeFileSync(process.argv[2], bmp)
