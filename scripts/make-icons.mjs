// Gera os ícones do app com o emblema do Jarvis (web/src/mark.js), usando o Chromium do Playwright.
import { createRequire } from 'node:module';
import path from 'node:path';
import { CLAWS, IRIS, CORE } from '../web/src/mark.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = path.resolve('web/public/icons');
/** scale: quanto do quadro o emblema ocupa (no ícone "maskable" o Android corta as bordas). */
const svg = (scale) => {
  // Meridianos e paralelos da esfera, bem discretos, atrás do emblema.
  const globe = [29, 17, 5].map((r) => `<ellipse cx="50" cy="50" rx="29" ry="${r}"/><ellipse cx="50" cy="50" rx="${r}" ry="29"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <radialGradient id="bg" cx=".5" cy=".5" r=".72"><stop offset="0" stop-color="#0D4A61"/><stop offset=".45" stop-color="#062231"/><stop offset="1" stop-color="#02060C"/></radialGradient>
    <radialGradient id="core"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#E6FBFF"/><stop offset=".5" stop-color="#5BE5FF" stop-opacity=".75"/><stop offset="1" stop-color="#2FDCFF" stop-opacity="0"/></radialGradient>
    <linearGradient id="claw" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#B9F5FF"/><stop offset=".45" stop-color="#2FDCFF"/><stop offset="1" stop-color="#119FCB"/></linearGradient>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <rect width="100" height="100" fill="url(#bg)"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)">
    <g filter="url(#soft)" opacity=".75"><path d="${CLAWS}" fill="#2FDCFF"/><path d="${IRIS}" fill="#2FDCFF"/></g>
    <g fill="none" stroke="#2FDCFF" stroke-width=".7" opacity=".38" transform="rotate(-20 50 50)">${globe}</g>
    <path d="${IRIS}" fill="#9DF1FF"/>
    <path d="${CLAWS}" fill="url(#claw)"/>
    <circle cx="50" cy="50" r="${CORE * 1.95}" fill="url(#core)"/>
  </g>
</svg>`;
};
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, scale] of [['icon-192.png', 192, 0.92], ['icon-512.png', 512, 0.92], ['apple-touch-icon.png', 180, 0.92], ['icon-maskable-512.png', 512, 0.74]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg(scale).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: path.join(out, name) });
}
await browser.close();
console.log('ícones gerados em', out);
