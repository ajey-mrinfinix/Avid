import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import pngToIco from 'png-to-ico'

const desktop = fileURLToPath(new URL('../', import.meta.url))
const project = fileURLToPath(new URL('../../', import.meta.url))
const source = join(project, 'web', 'src', 'assets', 'brand')
const resources = join(project, 'electron', 'resources')
const tray = join(resources, 'tray')
const previews = join(resources, 'preview')
await Promise.all([tray, previews].map(path => mkdir(path, { recursive: true })))

const { nib, word } = JSON.parse(await readFile(join(source, 'geometry.json'), 'utf8'))
const indigo = '#5b5bf0'
const navy = '#0b1024'
const lavender = '#eeeeff'
const mark = '<path d="' + nib + '" fill="currentColor" fill-rule="evenodd"/>'
const wordmark = '<path d="' + word + '" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>'

function vector(width, height, art, color = indigo) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" color="${color}">${art}</svg>\n`
}

for (const [theme, color] of [['light', '#292876'], ['dark', '#ddddff']]) {
  await Promise.all([
    writeFile(join(source, `mark-${theme}.svg`), vector(24, 24, mark, color)),
    writeFile(join(source, `wordmark-${theme}.svg`), vector(43, 24, wordmark, color)),
    writeFile(join(source, `lockup-${theme}.svg`), vector(72, 24, mark + `<g transform="translate(28)">${wordmark}</g>`, color)),
  ])
}

const appTile = `<rect x="1" y="1" width="22" height="22" rx="5.1" fill="${navy}"/><path d="M13 3 21 21h-2.3L11 3Z" fill="${indigo}"/>${mark}`
const favicon = vector(24, 24, appTile, lavender)
await writeFile(join(source, 'favicon.svg'), favicon)
const icon = Buffer.from(favicon)
const master = await sharp(icon, { density: 3072 }).resize(1024, 1024).png().toBuffer()
await writeFile(join(resources, 'app-icon.png'), master)
await writeFile(join(desktop, 'build', 'icon.ico'), await pngToIco(await Promise.all([16, 24, 32, 48, 64, 128, 256].map(async size => {
  const png = await sharp(master).resize(size).png().toBuffer()
  await writeFile(join(previews, `app-${size}.png`), png)
  return png
}))))

const status = {
  idle: '',
  checking: '<path d="m16 16 3-3m-1 5 3-3" />',
  'checking-alt': '<path d="m17 18 3-3m-2-1 2-2" />',
  paused: '<path d="M17 15v5m3-5v5" />',
  error: '<path d="M18.5 14.5v2.8m0 2.5v.1" />',
}
for (const [state, badge] of Object.entries(status)) {
  for (const [theme, color] of [['light', navy], ['dark', '#fff']]) {
    const artwork = state === 'idle' ? mark : `<g transform="translate(-.4 .5) scale(.8)">${mark}</g>
      <g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${badge}</g>`
    for (const size of [16, 32]) {
      await sharp(Buffer.from(vector(24, 24, artwork, color)), { density: 144 }).resize(size).png()
        .toFile(join(tray, `tray-${state}-${theme}-${size}.png`))
    }
  }
}

const sidebar = vector(164, 314, `<rect width="164" height="314" fill="${navy}"/>
  <path d="M0 241 164 150v100L49 314H0Z" fill="#25285b"/>
  <path d="M0 283 164 192v14L0 297Z" fill="${indigo}"/>
  <g transform="translate(29 66) scale(4.4)" color="${lavender}">${mark}</g>
  <g transform="translate(34 169) scale(2.2)" color="${lavender}">${wordmark}</g>`)
const header = vector(150, 57, `<rect width="150" height="57" fill="#f2f3ff"/>
  <path d="M131 0h19v57h-45Z" fill="#dfe1ff"/>
  <g transform="translate(11 9) scale(1.6)" color="${indigo}">${mark}</g>
  <g transform="translate(54 10) scale(1.5)" color="#292876">${wordmark}</g>`)

async function bmp(name, svg, width, height) {
  const rendered = sharp(Buffer.from(svg)).removeAlpha()
  const rgb = await rendered.clone().raw().toBuffer()
  const stride = (width * 3 + 3) & ~3
  const bytes = Buffer.alloc(54 + stride * height)
  bytes.write('BM')
  bytes.writeUInt32LE(bytes.length, 2)
  bytes.writeUInt32LE(54, 10)
  bytes.writeUInt32LE(40, 14)
  bytes.writeInt32LE(width, 18)
  bytes.writeInt32LE(height, 22)
  bytes.writeUInt16LE(1, 26)
  bytes.writeUInt16LE(24, 28)
  bytes.writeUInt32LE(stride * height, 34)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const source = ((height - y - 1) * width + x) * 3
      const target = 54 + y * stride + x * 3
      bytes[target] = rgb[source + 2]
      bytes[target + 1] = rgb[source + 1]
      bytes[target + 2] = rgb[source]
    }
  }
  await writeFile(join(resources, `${name}.svg`), svg)
  await writeFile(join(resources, `${name}.bmp`), bytes)
  await rendered.png().toFile(join(previews, `${name}.png`))
}

await Promise.all([bmp('installerSidebar', sidebar, 164, 314), bmp('installerHeader', header, 150, 57)])
await copyFile(join(resources, 'app-icon.png'), join(desktop, 'build', 'icon.png'))
console.log('Avid brand variants, Windows icon, tray images and NSIS artwork generated.')
