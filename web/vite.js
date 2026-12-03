// The kit's Vite plugin, added once to the app's vite.config.ts: `plugins: [vue(), kitPlugin()]`.
// It keeps the kit out of Vite's dependency pre-bundling, and puts the files the kit owns in the
// app's public folder without a copy in each repo: today the service worker engine (/sw-kit.js,
// loaded by the app's own public/sw.js). In development it is served from the kit; in a build it is
// emitted next to the app's files.
// Plain JavaScript (types in vite.d.ts): Vite loads its config with Node, and Node does not strip
// TypeScript inside node_modules.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @type {Record<string, string>} */
const PUBLIC = {
    'sw-kit.js': fileURLToPath(new URL('./public/sw-kit.js', import.meta.url)),
};

/** @returns {import('vite').Plugin} */
export function kitPlugin() {
    return {
        name: 'beedywool-kit',
        // The kit is source with module state (its config, the snackbar, the theme): pre-bundling its
        // entry would give index.ts its own copy of lib/ while components imported by path use another
        config: () => ({ optimizeDeps: { exclude: ['@beedywool/kit'] } }),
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
