// Alignment check: every control of a toolbar sits on the toolbar's centre line. Opens a running app
// (AUTH=none) in Chromium at 360 and 1280 px and measures, for each toolbar, the vertical centre of
// every visible child against the row's own centre (1 px allowed): the top bar, card heads, rows of
// buttons, a dialog's actions, and the title row (`.page-title`) of every page, where the back button
// and the page's actions must sit on the centre of the title's line (the description shares the
// title's baseline by design, so it isn't measured). A new app lists its pages, toolbars and dialogs
// in tools/scan.config.mjs (`aligncheck(helpers)`).
//
//   node node_modules/@beedywool/kit/tools/aligncheck.mjs http://localhost:8080 [--widths 360,1280]
//
import { appConfig, cliArgs, launch } from './browser.mjs';

const config = await appConfig();
const { BASE, WIDTHS } = cliArgs(config.port);
const TOLERANCE = 1;

// Runs in the page: measures the rows matched by `selector`. `mode` 'row': children against the
// row's centre (children that wrapped onto another line are measured against their own line);
// 'title': the page title row, controls against the h1's centre.
function measure({ selector, mode, tolerance }) {
    const visible = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        const s = getComputedStyle(el);
        return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
    };
    const name = (el) => {
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        const label = el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 24) || '';
        return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${label ? ` "${label}"` : ''}`;
    };
    const centre = (el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
    };
    const out = [];
    for (const row of document.querySelectorAll(selector)) {
        if (!visible(row)) continue;
        if (mode === 'title') {
            const h1 = row.querySelector('h1');
            if (!h1 || !visible(h1)) continue;
            const line = centre(h1);
            const controls = [];
            for (const c of row.children) {
                if (c.matches('.back, .icon-btn, .btn, .select, .menu-host')) controls.push(c);
                if (c.matches('.acts')) controls.push(...[...c.children].filter(visible));
            }
            for (const c of controls) {
                if (!visible(c)) continue;
                // Wrapped under the title (a phone with long actions): a layout question, not a centre
                if (c.getBoundingClientRect().top >= h1.getBoundingClientRect().bottom) {
                    out.push({ row: name(row), child: `${name(c)} wraps under the title`, off: 0, wrap: true });
                    continue;
                }
                const d = centre(c) - line;
                if (Math.abs(d) > tolerance) out.push({ row: name(row), child: name(c), off: +d.toFixed(1) });
            }
            continue;
        }
        const kids = [...row.children].filter(visible).filter((c) => getComputedStyle(c).position !== 'absolute');
        if (kids.length < 2) continue;
        // Lines: children whose boxes overlap vertically are on the same line (a wrapped row has two)
        const lines = [];
        for (const c of kids) {
            const r = c.getBoundingClientRect();
            const l = lines.find((x) => r.top < x.bottom && r.bottom > x.top);
            if (l) {
                l.kids.push(c);
                l.top = Math.min(l.top, r.top);
                l.bottom = Math.max(l.bottom, r.bottom);
            } else lines.push({ top: r.top, bottom: r.bottom, kids: [c] });
        }
        // A row aligned to its top on purpose (an editor line: its wrapped words grow downwards, the
        // gutter stays on the first line) is measured on its first line: the shortest child's height
        const topAligned = /^(flex-)?start$/.test(getComputedStyle(row).alignItems);
        for (const l of lines) {
            if (l.kids.length < 2) continue;
            const first = Math.min(...l.kids.map((c) => c.getBoundingClientRect().height));
            const mid = topAligned ? l.top + first / 2 : (l.top + l.bottom) / 2;
            for (const c of l.kids) {
                const r = c.getBoundingClientRect();
                const d = (topAligned ? r.top + Math.min(r.height, first) / 2 : centre(c)) - mid;
                if (Math.abs(d) > tolerance) out.push({ row: name(row), child: name(c), off: +d.toFixed(1) });
            }
        }
        if (lines.length > 1)
            out.push({ row: name(row), child: `wraps onto ${lines.length} lines`, off: 0, wrap: true });
    }
    return out;
}

const wait = (p, ms) => p.waitForTimeout(ms);
const check = (p, selector, mode = 'row') => p.evaluate(measure, { selector, mode, tolerance: TOLERANCE });

// The app's lists. pages: paths (or names its prepare() resolves); toolbars: selectors measured on
// every page; views: { name, path, open?, rows }; dialogs: { name, path, open(p), rows? };
// componentDialogs: buttons of /components that open a dialog (the template's three by default).
const a = config.aligncheck({ BASE, wait });
const PAGES = a.pages ?? ['/', '/components', '/settings'];
const TOOLBARS = ['.topbar', ...(a.toolbars ?? [])];
const VIEWS = a.views ?? [];
const APP_DIALOGS = a.dialogs ?? [];
const DIALOGS = a.componentDialogs ?? ['Dialog', 'Large dialog', 'Full-screen dialog'];
const { prepare, setup, cleanup } = a;

async function main() {
    const browser = await launch();
    // What the run makes goes at the end (the app's cleanup)
    const state = (await setup?.(browser, BASE)) ?? null;
    const failures = [];
    const add = (where, width, list) => {
        for (const f of list) failures.push({ where, width, ...f });
    };
    for (const width of WIDTHS) {
        const phone = width < 700;
        const ctx = await browser.newContext({
            viewport: { width, height: phone ? 780 : 860 },
            ...(phone ? { isMobile: true, hasTouch: true } : {}),
        });
        const p = await ctx.newPage();
        // A step that can't happen fails in seconds, never hangs the run; a native dialog never blocks it
        p.setDefaultTimeout(8000);
        p.setDefaultNavigationTimeout(15000);
        p.on('dialog', (d) => d.dismiss().catch(() => {}));
        process.stderr.write(`${width} px: pages…\n`);
        // The app's own things to measure on (a song): page names it resolves, e.g. 'SONG'
        const vars = (await prepare?.(p)) ?? {};
        const at = (x) => (typeof x === 'function' ? x(vars) : (vars[x] ?? x));
        for (const path of PAGES.map(at)) {
            await p.goto(BASE + path);
            await wait(p, 1500);
            add(`title ${path}`, width, await check(p, '.page-title', 'title'));
            for (const t of TOOLBARS) add(`${t} ${path}`, width, await check(p, t));
        }
        // Views and popovers of the app's own: { name, path, open?(p), rows }
        for (const v of VIEWS) {
            try {
                await p.goto(BASE + at(v.path));
                await wait(p, 1500);
                await v.open?.(p);
                await wait(p, 600);
                for (const t of v.rows) add(`${v.name} ${t}`, width, await check(p, t));
                await p.keyboard.press('Escape');
            } catch (e) {
                failures.push({
                    where: v.name,
                    width,
                    row: '-',
                    child: `could not run: ${e.message.split('\n')[0]}`,
                    off: 0,
                });
            }
        }
        for (const d of APP_DIALOGS) {
            process.stderr.write(`${width} px: ${d.name}\n`);
            try {
                await p.goto(BASE + at(d.path));
                await wait(p, 1500);
                await d.open(p);
                await wait(p, 900);
                add(`${d.name} head`, width, await check(p, 'dialog[open] header'));
                add(`${d.name} actions`, width, await check(p, 'dialog[open] footer'));
                for (const r of d.rows ?? []) add(`${d.name} ${r}`, width, await check(p, `dialog[open] ${r}`));
                await p.keyboard.press('Escape');
                await wait(p, 700);
            } catch (e) {
                failures.push({
                    where: d.name,
                    width,
                    row: '-',
                    child: `could not run: ${e.message.split('\n')[0]}`,
                    off: 0,
                });
            }
        }
        await p.goto(`${BASE}/components`);
        await wait(p, 1500);
        for (const name of DIALOGS) {
            try {
                await p.getByRole('button', { name, exact: true }).first().click();
                await wait(p, 900);
                add(`${name} head`, width, await check(p, 'dialog[open] header'));
                add(`${name} actions`, width, await check(p, 'dialog[open] footer'));
                await p.keyboard.press('Escape');
                await wait(p, 700);
            } catch (e) {
                failures.push({
                    where: name,
                    width,
                    row: '-',
                    child: `could not run: ${e.message.split('\n')[0]}`,
                    off: 0,
                });
            }
        }
        await ctx.close();
    }
    await cleanup?.(browser, BASE, state);
    await browser.close();
    report(failures);
}

function report(all) {
    const warnings = all.filter((f) => f.wrap);
    const failures = all.filter((f) => !f.wrap);
    for (const f of warnings) console.log(`${String(f.width).padStart(4)}  note: ${f.where}: ${f.child} (${f.row})`);
    if (!failures.length) {
        console.log(`${warnings.length ? '\n' : ''}Every toolbar is on its centre line.`);
        return;
    }
    for (const f of failures)
        console.log(
            `${String(f.width).padStart(4)}  ${f.where}: ${f.child}${f.off ? ` is ${f.off > 0 ? '+' : ''}${f.off} px off` : ''} (${f.row})`
        );
    console.log(`\n${failures.length} misaligned.`);
    process.exitCode = 1;
}
await main();
