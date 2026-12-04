// The kit's Vite plugin, added once to the app's vite.config.ts: `plugins: [vue(), kitPlugin()]`.
// It keeps the kit out of Vite's dependency pre-bundling, puts the app's version and the kit's in
// the build (lib/version.ts, Settings → About), and puts the files the kit owns in the
// app's public folder without a copy in each repo: today the service worker engine (/sw-kit.js,
// loaded by the app's own public/sw.js). In development it is served from the kit; in a build it is
// emitted next to the app's files.
// Plain JavaScript (types in vite.d.ts): Vite loads its config with Node, and Node does not strip
// TypeScript inside node_modules.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {Record<string, string>} */
const PUBLIC = {
    'sw-kit.js': fileURLToPath(new URL('./public/sw-kit.js', import.meta.url)),
};

/** @param {string} file */
const versionOf = (file) => {
    try {
        const v = JSON.parse(readFileSync(file, 'utf8')).version;
        return typeof v === 'string' ? v : '';
    } catch {
        return '';
    }
};

/**
 * The build-time constants lib/version.ts reads: the app's version (its package.json, next to its
 * vite.config.ts unless `appPackage` says where) and the kit's.
 * @param {string} root
 * @param {{ appPackage?: string }} [opts]
 * @returns {Record<string, string>}
 */
export function versionDefines(root, opts = {}) {
    const app = versionOf(resolve(root, opts.appPackage ?? 'package.json'));
    const kit = versionOf(fileURLToPath(new URL('../package.json', import.meta.url)));
    return { __KIT_APP_VERSION__: JSON.stringify(app), __KIT_VERSION__: JSON.stringify(kit) };
}

/**
 * @param {{ appPackage?: string }} [opts]
 * @returns {import('vite').Plugin}
 */
export function kitPlugin(opts = {}) {
    return {
        name: 'beedywool-kit',
        // The kit is source with module state (its config, the snackbar, the theme): pre-bundling its
        // entry would give index.ts its own copy of lib/ while components imported by path use another
        config: (config) => ({
            optimizeDeps: { exclude: ['@beedywool/kit'] },
            define: versionDefines(config.root ?? process.cwd(), opts),
        }),
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const name = req.url?.split('?')[0]?.slice(1) ?? '';
                const file = PUBLIC[name];
                if (!file) return next();
                // The worker's script is never cached by HTTP: a new kit reaches the next update check
                res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
                res.setHeader('Cache-Control', 'no-cache');
                res.end(readFileSync(file));
            });
        },
        generateBundle() {
            for (const [fileName, file] of Object.entries(PUBLIC))
                this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
        },
    };
}

export default kitPlugin;
