const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const svgPath = 'E:/jiandu/src-tauri/icons/source.svg';
const outDir = 'E:/jiandu/src-tauri/icons';
const svg = fs.readFileSync(svgPath);

async function render(size) {
  const oversample = size <= 64 ? 4 : 2;
  const bigSize = size * oversample;

  const buf = await sharp(svg, { density: 72 * oversample })
    .resize(bigSize, bigSize, { kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();

  return sharp(buf)
    .resize(size, size, { kernel: sharp.kernel.cubic, fit: 'fill' })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

(async () => {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  for (const s of sizes) {
    const buf = await render(s);
    const name = s === 128 ? '128x128.png' : s === 256 ? 'icon.png' : `${s}x${s}.png`;
    fs.writeFileSync(path.join(outDir, name), buf);
    console.log(`Generated ${name}: ${buf.length} bytes`);
  }

  const buf256 = await render(256);
  fs.writeFileSync(path.join(outDir, '128x128@2x.png'), await sharp(buf256).resize(256, 256).png().toBuffer());
  console.log('Generated 128x128@2x.png');
})();
