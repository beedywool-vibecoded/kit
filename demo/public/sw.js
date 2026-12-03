// The demo's service worker: its settings, then the kit's engine (served by the kit's Vite plugin).
self.KIT_SW = {
    app: 'kitdemo',
    name: 'Kit demo',
    offlineApi: /^\/api\/session$/,
};
importScripts('/sw-kit.js');
