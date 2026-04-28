const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const sourceSvg = path.join(__dirname, '../src-tauri/icons/source.svg');
const outputDir = path.join(__dirname, '../src-tauri/icons');

const sizes = [
  { name: 'icon.png', size: 512 },
  { name: '128x128.png', size: 128 },
  { name: '128x128@2x.png', size: 256 },
  { name: '32x32.png', size: 32 },
  { name: 'Square107x107Logo.png', size: 107 },
  { name: 'Square142x142Logo.png', size: 142 },
  { name: 'Square150x150Logo.png', size: 150 },
  { name: 'Square284x284Logo.png', size: 284 },
  { name: 'Square30x30Logo.png', size: 30 },
  { name: 'Square310x310Logo.png', size: 310 },
  { name: 'Square44x44Logo.png', size: 44 },
  { name: 'Square71x71Logo.png', size: 71 },
  { name: 'Square89x89Logo.png', size: 89 },
  { name: 'StoreLogo.png', size: 50 },
];

async function generate() {
  const svgBuffer = fs.readFileSync(sourceSvg);

  for (const { name, size } of sizes) {
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(path.join(outputDir, name));
    console.log(`Generated ${name} (${size}x${size})`);
  }

  // Generate ICO (Windows icon) - include multiple sizes
  const icoSizes = [16, 32, 48, 256];
  const icoBuffers = await Promise.all(
    icoSizes.map(s => sharp(svgBuffer).resize(s, s).png().toBuffer())
  );

  // Generate ICO (Windows icon) using png-to-ico
  const icoPath = path.join(outputDir, 'icon.ico');
  try {
    const pngToIco = require('png-to-ico');
    const ico = await pngToIco(icoBuffers);
    fs.writeFileSync(icoPath, ico);
    console.log('Generated icon.ico');
  } catch (e) {
    console.log('png-to-ico not available, skipping ICO generation');
    console.log('You can use an online converter for icon.ico');
  }

  console.log('Done!');
}

generate().catch(console.error);
