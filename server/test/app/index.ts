// What an app's src/index.ts looks like on the kit: its identity first, then its routes and the
// features it keeps. The items resource stands for the app's own.
import './app.ts';
import { createServer, scoped } from '../../src/index.ts';
import { notifyRouter } from '../../src/notify/index.ts';
import { storageRouter } from '../../src/storage/index.ts';
import { items } from './items.ts';

export const { app, listen } = createServer({
    permissions: { camera: true, 'publickey-credentials-get': true, 'publickey-credentials-create': true },
    push: notifyRouter(),
    storage: storageRouter(),
    // Personal API tokens: one read scope and one write scope
    tokens: {
        scopes: [
            { id: 'items:read', label: 'Read your items' },
            { id: 'items:write', label: 'Add items' },
        ],
        rate: { max: 5, windowMs: 60_000 },
    },
    routes(app, requireAuth) {
        // Open to a token with items:read (and to the session, as usual)
        app.get('/api/items/summary', scoped('items:read'), (req, res) => {
            res.json({ sub: req.user!.sub, token: Boolean(req.apiToken) });
        });
        app.use('/api/items', requireAuth, items);
    },
});

listen();
