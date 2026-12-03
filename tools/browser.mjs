// Playwright for the scans: `playwright` if the app has it, otherwise `playwright-core` from
// PW_MODULES (a node_modules folder) with Chromium from Playwright's cache (CHROMIUM overrides).
// One copy for jumpscan, aligncheck and screenshots (each app had its own).
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

export async function loadChromium() {
    const require = createRequire(join(process.cwd(), '/'));
    for (const name of ['playwright', 'playwright-core']) {
        try {
            return { chromium: require(name).chromium, core: name === 'playwright-core' };
        } catch {
            // next
        }
    }
    if (process.env.PW_MODULES) {
        const r = createRequire(join(process.env.PW_MODULES, '/'));
        return { chromium: r('playwright-core').chromium, core: true };
    }
    throw new Error('Install playwright, or set PW_MODULES to a node_modules folder holding playwright-core.');
}
export function chromiumPath() {
    if (process.env.CHROMIUM) return process.env.CHROMIUM;
    const cache = join(homedir(), '.cache/ms-playwright');
    if (!existsSync(cache)) return undefined;
    for (const d of readdirSync(cache).sort().reverse()) {
        if (!d.startsWith('chromium')) continue;
        for (const sub of readdirSync(join(cache, d))) {
            for (const exe of ['chrome-headless-shell', 'chrome']) {
                const p = join(cache, d, sub, exe);
                if (existsSync(p)) return p;
            }
        }
    }
    return undefined;
}

export async function launch() {
    const { chromium, core } = await loadChromium();
    const exe = core ? chromiumPath() : undefined;
    return chromium.launch(exe ? { executablePath: exe } : {});
}

/** The app's tools/scan.config.mjs: its port, scenarios, pages, toolbars, dialogs and cleanup. */
export async function appConfig() {
    const file = resolve(process.env.SCAN_CONFIG ?? 'tools/scan.config.mjs');
    if (!existsSync(file)) throw new Error(`${file} is missing: the app's scenarios and pages live there.`);
    return (await import(pathToFileURL(file).href)).default;
}

export function cliArgs(port) {
    const args = process.argv.slice(2);
    const opt = (name) => {
        const i = args.indexOf(`--${name}`);
        return i >= 0 ? args[i + 1] : undefined;
    };
    return {
        args,
        opt,
        BASE: (args.find((a) => /^https?:/.test(a)) ?? `http://localhost:${port ?? 8080}`).replace(/\/$/, ''),
        WIDTHS: (opt('widths') ?? '360,1280').split(',').map(Number),
    };
}
