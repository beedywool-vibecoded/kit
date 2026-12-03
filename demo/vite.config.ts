import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { kitPlugin } from '@beedywool/kit/vite';

// The demo has no server: these few answers let the cards that read one (access, connections,
// notifications) show a filled state. Everything else under /api answers 404.
const now = Date.now();
const ANSWERS: Record<string, unknown> = {
    '/api/session': { user: { sub: '1', email: 'ada@example.com', name: 'Ada', picture: '', admin: true } },
    '/api/admin/allowlist': {
        allowlist: [{ entry: 'grace@example.com', addedBy: 'ada@example.com', added: now - 86400e3, note: '' }],
    },
    '/api/admin/users': {
        users: [
            {
                sub: '1',
                email: 'ada@example.com',
                name: 'Ada Lovelace',
                picture: '',
                lastLogin: now - 3600e3,
                admin: true,
                allowed: true,
            },
        ],
        envAdmins: ['ada@example.com'],
    },
    '/api/storage': {
        drive: {
            configured: true,
            account: { email: 'ada@example.com', name: 'Ada', connected: now - 7 * 86400e3, error: null },
        },
        telegram: { configured: true, account: null },
        nextcloud: { configured: false, account: null },
    },
    '/api/push/launcher': { linked: false, details: false },
    '/api/push/status': { on: false, details: false },
};

function mockApi(): Plugin {
    return {
        name: 'kit-demo-api',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const path = req.url?.split('?')[0] ?? '';
                if (!path.startsWith('/api/')) return next();
                const body = ANSWERS[path];
                res.statusCode = body === undefined ? 404 : 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(body ?? { error: 'Not in the demo.' }));
            });
        },
    };
}

export default defineConfig({
    plugins: [vue(), kitPlugin(), mockApi()],
    build: { target: 'es2022' },
});
