// Renders the app icon SVG to PNG sizes with a local Chrome: node scripts/make-icons.mjs
import puppeteer from 'puppeteer-core';
import {writeFile} from 'node:fs/promises';

const icon = (padding = 0) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1B2A4A"/><stop offset="1" stop-color="#05060A"/>
    </linearGradient>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5AB0FF"/><stop offset="1" stop-color="#2F6BFF"/>
    </linearGradient>
    <linearGradient id="coin" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5BE584"/><stop offset="1" stop-color="#1FA347"/>
    </linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.5"/></filter>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <g transform="translate(256 256) scale(${1 - padding}) translate(-256 -256)">
    <g transform="rotate(10 300 230)" filter="url(#shadow)" opacity="0.55">
      <rect x="170" y="96" width="232" height="262" rx="26" fill="#FFFFFF"/>
      <rect x="188" y="114" width="196" height="178" rx="14" fill="#FF9F0A"/>
    </g>
    <g transform="rotate(-8 236 250)" filter="url(#shadow)">
      <rect x="112" y="110" width="252" height="290" rx="28" fill="#FFFFFF"/>
      <rect x="132" y="130" width="212" height="196" rx="16" fill="url(#sky)"/>
      <path d="M132 290 l64-58 46 40 40-34 62 52 v20 a16 16 0 0 1 -16 16 h-180 a16 16 0 0 1 -16 -16z" fill="#1E4FD8"/>
      <circle cx="290" cy="178" r="22" fill="#FFE27A"/>
      <rect x="140" y="346" width="120" height="14" rx="7" fill="#D7DCE6"/>
    </g>
    <g filter="url(#shadow)">
      <circle cx="352" cy="352" r="92" fill="url(#coin)"/>
      <circle cx="352" cy="352" r="76" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="6"/>
      <text x="352" y="388" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="800" font-size="110" fill="#FFFFFF">đ</text>
    </g>
  </g>
</svg>`;

const browser = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox']});
const page = await browser.newPage();
async function render(svg, size, file, rounded = false) {
  await page.setViewport({width: size, height: size});
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <div style="width:${size}px;height:${size}px;${rounded ? `border-radius:${size * 0.225}px;overflow:hidden;` : ''}">
    ${svg.replace('width="512" height="512"', `width="${size}" height="${size}"`)}</div></body></html>`);
  await writeFile(file, await page.screenshot({omitBackground: true, type: 'png'}));
}
await render(icon(), 512, 'public/icons/app-512.png');
await render(icon(), 192, 'public/icons/app-192.png');
await render(icon(), 180, 'public/icons/apple-touch-icon.png');
await render(icon(0.18), 512, 'public/icons/maskable.png');
await browser.close();
console.log('icons written');
