// What an app's src/index.ts looks like on the kit: its identity first, then its routes and the
// features it keeps. The items resource stands for the app's own.
import './app.ts';
import { createServer } from '../../src/index.ts';
import { notifyRouter } from '../../src/notify/index.ts';
import { storageRouter } from '../../src/storage/index.ts';
import { items } from './items.ts';

export const { app, listen } = createServer({
    permissions: { camera: true, 'publickey-credentials-get': true, 'publickey-credentials-create': true },
    push: notifyRouter(),
    storage: storageRouter(),
    routes(app, requireAuth) {
        app.use('/api/items', requireAuth, items);
    },
});

listen();
