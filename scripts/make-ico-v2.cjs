const toIco = require('to-ico');
const fs = require('fs');
const path = require('path');

const iconDir = 'E:/jiandu/src-tauri/icons';

const pngFiles = [
  'icon.png',        // 256x256
  '128x128.png',
  '64x64.png',
  '48x48.png',
  '32x32.png',
  '24x24.png',
  '16x16.png',
];

(async () => {
  const buffers = pngFiles.map(f => fs.readFileSync(path.join(iconDir, f)));
  const ico = await toIco(buffers);
  fs.writeFileSync(path.join(iconDir, 'icon.ico'), ico);
  console.log('Generated icon.ico:', ico.length, 'bytes');
})();
