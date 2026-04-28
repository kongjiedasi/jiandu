const { imagesToIco } = require('png-to-ico');
const fs = require('fs');
const path = require('path');

const iconDir = 'E:/jiandu/src-tauri/icons';

// 从大到小排列，Windows 会优先选择合适的尺寸
const pngFiles = [
  path.join(iconDir, 'icon.png'),        // 256x256
  path.join(iconDir, '128x128.png'),     // 128x128
  path.join(iconDir, '64x64.png'),       // 64x64
  path.join(iconDir, '48x48.png'),       // 48x48
  path.join(iconDir, '32x32.png'),       // 32x32
  path.join(iconDir, '24x24.png'),       // 24x24
  path.join(iconDir, '16x16.png'),       // 16x16
];

imagesToIco(pngFiles)
  .then(buf => {
    fs.writeFileSync(path.join(iconDir, 'icon.ico'), buf);
    console.log('Generated icon.ico:', buf.length, 'bytes');
  })
  .catch(err => {
    console.error('Error:', err);
    process.exit(1);
  });
