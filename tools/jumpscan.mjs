// Jump detector: opens every surface of a running app (AUTH=none) in Chromium at 360 and 1280 px,
// plays the interactions people do there, and reports what moved without being animated. A new app
// adds its own pages and interactions in tools/scan.config.mjs (`jumpscan(helpers)` returns its
// scenarios, and optional setup/cleanup run once around the scan).
//
//   node node_modules/@beedywool/kit/tools/jumpscan.mjs http://localhost:8080 [--only components-select,dialog] [--shots dir] [--json out.json]
//
// Two measures per scenario (docs/design.md, "Jump scan"):
// - CLS: the browser's layout-shift entries (PerformanceObserver, buffered) that had no input just
//   before them, summed. Over 0.001 is a bug: something arrived and pushed the page.
// - Jumps: a sampler reads the boxes of the page's blocks (cards, rows, chips, buttons, dialogs,
//   tiles…) every frame. A block that moves more than 3 px in one frame while it stood still the frame
//   before and the frame after was teleported, not animated (a smooth fold or spring moves it over
//   several frames). Pops: a block that appears at full opacity with no animation on it or around it.
// - Dialog heights: every open dialog's layout height (its open animation only scales it), frame by
//   frame, from its first frame to 1.6 s after it opened. A change with no input since it opened is a
//   bug (growing in from 0, content arriving late, a skeleton of the wrong size). The `dialogs`
//   scenario opens each dialog of the app once.
// Needs Playwright: `playwright` if installed, otherwise `playwright-core` from PW_MODULES (a
// node_modules folder) with Chromium from Playwright's cache (CHROMIUM=path to override).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appConfig, cliArgs, launch } from './browser.mjs';

const config = await appConfig();
const { args, opt, BASE, WIDTHS } = cliArgs(config.port);
const ONLY = opt('only')?.split(',');
const SHOTS = opt('shots');
const JSON_OUT = opt('json');

// ---- What runs in the page ----
// Installed before any script of the page: the layout-shift collector and the per-frame sampler.
function probe() {
    const w = window;
    w.__shifts = [];
    w.__jumps = [];
    w.__pops = [];
    try {
        new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
                w.__shifts.push({
                    t: Math.round(e.startTime),
                    value: e.value,
                    input: e.hadRecentInput,
                    sources: (e.sources ?? []).map((s) => {
                        const n = s.node;
                        if (!n || !n.tagName) return '#text';
                        return describe(n);
                    }),
                });
            }
        }).observe({ type: 'layout-shift', buffered: true });
    } catch {
        // no layout-shift entries in this browser
    }
    function describe(n) {
        const parts = [];
        let el = n;
        for (let i = 0; el && el.tagName && i < 3; i++, el = el.parentElement) {
            const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
            parts.unshift(el.tagName.toLowerCase() + (cls ? '.' + cls : ''));
        }
        const label = n.getAttribute?.('aria-label') || n.textContent?.trim().slice(0, 30) || '';
        return parts.join(' > ') + (label ? ` "${label}"` : '');
    }
    w.__describe = describe;
    const SEL = [
        '.page > *',
        '.page-title',
        '.card',
        '.card > *',
        '.row',
        '.setting',
        '.chip',
        '.btn',
        '.icon-btn',
        '.segmented',
        '.tf',
        '.select',
        '.empty',
        'dialog[open] header',
        'dialog[open] .body > *',
        'dialog[open] footer',
        '.linked > *',
        '.tile',
        '.menu',
        '.snack',
        'h1',
        'h2',
    ].join(',');
    const last = new Map();
    const history = new Map();
    let frame = 0;
    // An element is animated when it, or something around it, runs a CSS/Web animation right now
    function animated(el) {
        for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
            if (e.getAnimations && e.getAnimations().some((a) => a.playState === 'running')) return true;
        }
        return false;
    }
    // Where the block sits in its scrolled content: a scroll moves it on the screen, not in the page.
    // Fixed blocks (bars, snackbars, dialogs) don't scroll with the page.
    const fixedCache = new WeakMap();
    function fixed(el) {
        if (!fixedCache.has(el)) {
            let f = false;
            for (let e = el; e && !f; e = e.parentElement) {
                const pos = getComputedStyle(e).position;
                f = pos === 'fixed' || e.tagName === 'DIALOG';
            }
            fixedCache.set(el, f);
        }
        return fixedCache.get(el);
    }
    // A sticky block (a sheet dialog's header) stays put on the screen while its container scrolls
    const stickyCache = new WeakMap();
    function sticky(el) {
        if (!stickyCache.has(el)) {
            let f = false;
            for (let e = el; e && !f && e.tagName !== 'DIALOG'; e = e.parentElement)
                f = getComputedStyle(e).position === 'sticky';
            stickyCache.set(el, f);
        }
        return stickyCache.get(el);
    }
    function scrollOffset(el) {
        let x = 0;
        let y = 0;
        if (sticky(el)) return { x, y };
        const isFixed = fixed(el);
        for (let e = el.parentElement; e; e = e.parentElement) {
            if (isFixed && (e === document.documentElement || e === document.body)) continue;
            x += e.scrollLeft;
            y += e.scrollTop;
        }
        return { x, y };
    }
    // A sticky block moves on the screen with a scroll once it's no longer stuck: frames with a
    // scroll don't judge sticky blocks (their scroll offset can't be told from the scroll alone)
    let scrolledAt = -10;
    document.addEventListener('scroll', () => (scrolledAt = frame), { capture: true, passive: true });
    const known = new WeakSet();
    // Anything moving inside a container whose own animation runs is fine; so is a container whose
    // earlier sibling (or an ancestor's earlier sibling) is animating (a fold pushing the rest down).
    function pushedByAnimation(el) {
        for (let e = el; e && e !== document.body; e = e.parentElement) {
            for (let s = e.previousElementSibling; s; s = s.previousElementSibling) {
                if (s.getAnimations && s.getAnimations({ subtree: true }).some((a) => a.playState === 'running'))
                    return true;
            }
        }
        return false;
    }
    // Dialog heights from the first frame (see the header)
    w.__dialogs = [];
    w.__dialogsSeen = [];
    const dialogSeen = new Map();
    let lastInput = -1;
    for (const ev of ['pointerdown', 'keydown'])
        addEventListener(ev, () => (lastInput = performance.now()), { capture: true, passive: true });
    function dialogHeights() {
        const now = performance.now();
        const open = new Set(document.querySelectorAll('dialog[open]'));
        for (const d of [...dialogSeen.keys()]) if (!open.has(d)) dialogSeen.delete(d);
        for (const d of open) {
            let st = dialogSeen.get(d);
            const label = d.getAttribute('aria-label') || d.querySelector('h2')?.textContent?.trim() || '?';
            if (!st) {
                st = { t0: now, h: null, reported: false };
                dialogSeen.set(d, st);
                w.__dialogsSeen.push(label);
            }
            const h = d.offsetHeight;
            const age = now - st.t0;
            // Layout height (offsetHeight ignores the open animation's scale): it should be final from
            // the first frame, so any change during or after the opening counts
            if (age <= 1600 && lastInput < st.t0 && st.h !== null && Math.abs(h - st.h) > 1) {
                if (!st.reported)
                    w.__dialogs.push({
                        dialog: label,
                        t: Math.round(age),
                        from: st.h,
                        to: h,
                    });
                st.reported = true;
            }
            st.h = h;
        }
    }
    function tick() {
        frame++;
        if (w.__sampling) dialogHeights();
        if (w.__sampling) {
            const seen = new Set();
            const els = document.querySelectorAll(SEL);
            const n = Math.min(els.length, 3000);
            for (let i = 0; i < n; i++) {
                const el = els[i];
                const r = el.getBoundingClientRect();
                const isNew = !known.has(el);
                known.add(el);
                if (!r.width && !r.height) continue;
                if (r.bottom < 0 || r.top > innerHeight) continue;
                seen.add(el);
                const s = scrollOffset(el);
                const box = { x: r.left + s.x, y: r.top + s.y, w: r.width, h: r.height };
                const prev = last.get(el);
                const h = history.get(el) ?? [];
                if (!prev) {
                    // A new block: popped in when it shows at full opacity with nothing animating it
                    // (one that scrolls into view was there all along)
                    if (isNew && w.__settled && frame > 2) {
                        // what shows: its opacity times every ancestor's
                        let op = 1;
                        for (let e = el; e && e !== document.documentElement; e = e.parentElement)
                            op *= Number(getComputedStyle(e).opacity);
                        if (op > 0.95 && !animated(el) && !el.closest('.menu, [role=tooltip], .tip')) {
                            w.__pops.push({ frame, el: describe(el) });
                        }
                    }
                } else {
                    const d = Math.max(Math.abs(box.x - prev.x), Math.abs(box.y - prev.y));
                    h.push(d);
                    if (h.length > 3) h.shift();
                    history.set(el, h);
                    // h = [d(-2), d(-1), d(0)]: judge the middle frame once the next one is known
                    if (h.length === 3 && h[1] > 3 && h[0] < 0.5 && h[2] < 0.5 && !el.__moving) {
                        w.__jumps.push({ frame, d: Math.round(h[1]), el: describe(el) });
                    }
                    el.__moving = animated(el) || pushedByAnimation(el) || (sticky(el) && frame - scrolledAt <= 2);
                }
                last.set(el, box);
            }
            for (const el of [...last.keys()]) if (!seen.has(el)) last.delete(el);
        }
        requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}

const wait = (p, ms) => p.waitForTimeout(ms);
const settle = (p) => wait(p, 900);
// A tap on a touch screen (no hover, so no tooltip), a click with a mouse
async function click(p, locator) {
    await locator
        .first()
        .scrollIntoViewIfNeeded()
        .catch(() => {});
    if (p.__touch) await locator.first().tap();
    else await locator.first().click();
}
// A screenshot of the moment (with --shots): dialogs and menus while they're open
async function snap(p, label) {
    if (!SHOTS) return;
    await p.waitForTimeout(500);
    await p.screenshot({ path: join(SHOTS, `${p.__name}-${label}-${p.__width}.png`) }).catch(() => {});
}
const closeDialog = async (p) => {
    await p.keyboard.press('Escape');
    await wait(p, 600);
};

// The dialog still open after Escape closed the select or menu inside it
async function dialogStillOpen(p) {
    if (!(await p.locator('dialog[open]').count())) throw new Error('Escape closed the dialog too');
}

// The app's scenarios: { name, path (string, or a function of setup()'s state read when the scenario
// starts; null skips it), run(page), phoneOnly?, opt? (runs with --<opt>), selftest?, timeoutMs?,
// enter?(context, state) and leave?(context, state) around it (Frames: another account for one page) }.
// `context(context, state)`, when given, prepares each browser context (Frames: a cookie choosing the
// sample account).
const {
    scenarios: SCENARIOS,
    setup,
    cleanup,
    context: prepareContext,
} = config.jumpscan({ BASE, wait, settle, click, snap, closeDialog, dialogStillOpen });

// A scenario never takes this long; past it, it's stuck and the scan moves on
const SCENARIO_MS = 90000;
const withTimeout = (promise, ms, what) => {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${what} took over ${ms / 1000} s`)), ms);
        }),
    ]).finally(() => clearTimeout(timer));
};

async function main() {
    const browser = await launch();
    // The app makes what the scan needs (a song, a gallery) and remembers what was there before
    const state = (await setup?.(browser, BASE)) ?? null;
    const results = [];
    const todo = WIDTHS.length * SCENARIOS.filter((s) => (ONLY ? ONLY.includes(s.name) : !s.selftest && !s.opt)).length;
    let done = 0;
    for (const width of WIDTHS) {
        const phone = width < 700;
        const ctx = await browser.newContext({
            viewport: { width, height: phone ? 780 : 860 },
            deviceScaleFactor: 1,
            ...(phone ? { isMobile: true, hasTouch: true } : {}),
        });
        if (SHOTS) mkdirSync(SHOTS, { recursive: true });
        await ctx.addInitScript(probe);
        await prepareContext?.(ctx, state);
        for (const s of SCENARIOS) {
            if (ONLY ? !ONLY.includes(s.name) : s.selftest || (s.opt && !args.includes(`--${s.opt}`))) continue;
            if (s.phoneOnly && !phone) continue;
            const path = typeof s.path === 'function' ? s.path(state) : s.path;
            if (path == null) continue;
            await s.enter?.(ctx, state);
            const page = await ctx.newPage();
            page.setDefaultTimeout(5000);
            page.setDefaultNavigationTimeout(15000);
            // A native dialog (alert, confirm, beforeunload) would block the page and the scan with it
            page.on('dialog', (d) => d.dismiss().catch(() => {}));
            const started = Date.now();
            process.stderr.write(`[${++done}/${todo}] ${s.name} ${width}…`);
            page.__touch = phone;
            page.__name = s.name;
            page.__width = width;
            page.__dialogs = [];
            page.__dialogsSeen = [];
            const errors = [];
            page.on('pageerror', (e) => errors.push(e.message));
            let failed = '';
            try {
                await page.goto(BASE + path, { waitUntil: 'load' });
                await page.evaluate(() => {
                    window.__sampling = true;
                });
                await wait(page, 2000);
                await page.evaluate(() => {
                    window.__settled = true;
                });
                // A scenario that hangs (a page stuck, a wait that never ends) fails alone
                await withTimeout(s.run(page), s.timeoutMs ?? SCENARIO_MS, 'the scenario');
                await wait(page, 800);
            } catch (e) {
                failed = String(e.message).split('\n')[0];
            }
            const r = await withTimeout(
                page.evaluate(() => ({
                    shifts: window.__shifts ?? [],
                    jumps: window.__jumps ?? [],
                    pops: window.__pops ?? [],
                    dialogs: window.__dialogs ?? [],
                    seen: window.__dialogsSeen ?? [],
                })),
                10000,
                'reading the results'
            ).catch((e) => {
                failed ||= e.message;
                return { shifts: [], jumps: [], pops: [], dialogs: [], seen: [] };
            });
            process.stderr.write(` ${((Date.now() - started) / 1000).toFixed(1)} s${failed ? ' FAILED' : ''}\n`);
            const cls = r.shifts.filter((e) => !e.input).reduce((a, e) => a + e.value, 0);
            const clsInput = r.shifts.filter((e) => e.input).reduce((a, e) => a + e.value, 0);
            results.push({
                scenario: s.name,
                width,
                cls: +cls.toFixed(4),
                clsAfterInput: +clsInput.toFixed(4),
                jumps: r.jumps,
                pops: r.pops,
                dialogs: [...page.__dialogs, ...r.dialogs],
                dialogsSeen: [...page.__dialogsSeen, ...r.seen],
                shifts: r.shifts.filter((e) => !e.input && e.value > 0.0001),
                failed,
                errors,
            });
            if (SHOTS) {
                mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({ path: join(SHOTS, `${s.name}-${width}.png`) }).catch(() => {});
            }
            await withTimeout(page.close(), 10000, 'closing the page').catch(() => {});
            await s.leave?.(ctx, state);
        }
        await ctx.close();
    }
    await cleanup?.(browser, BASE, state);
    await browser.close();
    let bad = 0;
    console.log('scenario'.padEnd(18), 'width', 'CLS'.padStart(7), 'jumps', 'pops', 'note');
    for (const r of results) {
        const flag = r.cls > 0.001 || r.jumps.length || r.dialogs.length || r.failed;
        if (flag) bad++;
        console.log(
            r.scenario.padEnd(18),
            String(r.width).padStart(5),
            r.cls.toFixed(4).padStart(7),
            String(r.jumps.length).padStart(5),
            String(r.pops.length).padStart(4),
            r.failed ? `FAILED: ${r.failed}` : r.errors.length ? `errors: ${r.errors[0]}` : ''
        );
        if (args.includes('--verbose') || flag) {
            for (const s of r.shifts)
                console.log('    shift', s.value.toFixed(4), 'at', s.t, 'ms:', s.sources.join(' | '));
            for (const j of r.jumps.slice(0, 8)) console.log('    jump', j.d, 'px:', j.el);
            for (const d of r.dialogs)
                console.log(`    dialog "${d.dialog}" resized after opening: ${d.from} → ${d.to} px at ${d.t} ms`);
        }
        if (r.scenario === 'dialogs') {
            console.log(`    ${r.dialogsSeen.length} dialogs opened: ${r.dialogsSeen.join(', ')}`);
        }
        if (args.includes('--verbose')) for (const p of r.pops.slice(0, 8)) console.log('    pop:', p.el);
    }
    if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
    console.log(bad ? `\n${bad} scenario(s) with a jump or a dialog resizing.` : '\nNo jumps.');
    process.exitCode = bad ? 1 : 0;
}
await main();
