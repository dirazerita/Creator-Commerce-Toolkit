import sharp from 'sharp'
const root = process.argv[2]
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f97316"/><stop offset="1" stop-color="#e11d48"/></linearGradient></defs><rect x="40" y="40" width="944" height="944" rx="220" fill="url(#g)"/><rect x="700" y="160" width="160" height="160" rx="40" fill="#ffffff" opacity="0.25"/></svg>`
const text = await sharp({ text: { text: '<span foreground="white">CC</span>', fontfile: `${root}/resources/fonts/Inter-Black.otf`, font: 'Inter Black', rgba: true, dpi: 2400 } }).png().toBuffer()
const meta = await sharp(text).metadata()
const base = sharp(Buffer.from(svg))
const out = await base.composite([{ input: text, left: Math.round((1024 - meta.width) / 2), top: Math.round((1024 - meta.height) / 2) + 20 }]).png().toBuffer()
await sharp(out).resize(512, 512).toFile(`${root}/build/icon.png`)
await sharp(out).resize(256, 256).toFile(`${root}/resources/icon.png`)
console.log(meta.width, meta.height)
