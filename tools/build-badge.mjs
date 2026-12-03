// The notification badge: the small icon Android shows in the status bar. Android keeps only its
// alpha and paints it white, so it is the favicon's glyph alone, white on transparent, cropped to
// fill the icon (a full-colour icon would show as a white blob). The Launcher shows it for this
// app's notifications (launcher docs/notifications.md).
// Shipped in the kit; run from the app's repo root after its build-app-icons.mjs:
//   node node_modules/@beedywool/kit/tools/build-badge.mjs [app root]
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

// The app's repo root (its web/public holds the favicon and gets the badge), not the kit's folder
const root = resolve(process.argv[2] ?? process.cwd());
const pub = join(root, 'web/public');
const fav = readFileSync(join(pub, 'favicon.svg'), 'utf8');
// Everything but the 12-wave shape (the first path), in white
const glyph = fav
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<path d="M99[^"]+"[^>]*\/>/, '')
    .replace(/fill="#[0-9a-fA-F]{3,8}"/g, 'fill="#ffffff"');
if (glyph === fav) throw new Error('favicon.svg: unexpected shape');
// The glyph spans about 54 % of the favicon, around its centre: crop to it with a small margin
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 20 60 60">${glyph}</svg>`;

const SIZE = 96;
const out = join(pub, 'icons', 'badge-96.png');
const src = join(mkdtempSync(join(tmpdir(), 'badge-')), 'badge.svg');
writeFileSync(src, svg);
try {
    execFileSync('rsvg-convert', ['-w', String(SIZE), '-h', String(SIZE), '-o', out, src]);
} catch {
    try {
        execFileSync('convert', ['-background', 'none', '-density', '384', src, '-resize', `${SIZE}x${SIZE}`, out], {
            stdio: 'ignore',
        });
    } catch {
        // No SVG converter installed: Playwright's Chromium draws it (npm i -D playwright in web/)
        const require = createRequire(join(root, 'web/package.json'));
        const { chromium } = require('playwright');
        const browser = await chromium.launch();
        const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
        await page.setContent(
            `<style>html,body{margin:0;background:transparent}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${SIZE}" height="${SIZE}">`
        );
        await page.screenshot({ path: out, omitBackground: true });
        await browser.close();
    }
}
console.log(`icons/badge-96.png ${SIZE}px`);
