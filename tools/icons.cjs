// Gera os PNGs a partir de icons/icon.svg. Uso: node tools/icons.cjs
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const svg = readFileSync('icons/icon.svg', 'utf8');
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [dir, sizes] of [['icons', [180, 192, 512]], ['extension/icons', [16, 32, 48, 128]]]) for (const s of sizes) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${s}px}</style>${svg}`);
    await p.screenshot({ path: `${dir}/${s}.png`, omitBackground: true });
  }
  await b.close();
})();
