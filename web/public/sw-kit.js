// The kit's service worker. An app's own public/sw.js holds only its settings and extra routes,
// then loads this file (served next to it: the kit copies it into the build as /sw-kit.js):
//
//   self.KIT_SW = { app: 'recur', name: 'Recur', offlineApi: /^\/api\/(session|subs|budget)$/ };
//   importScripts('/sw-kit.js');
//
// - The interface is served from the cache: instant start, and it opens offline after one visit.
// - The /api answers matching `offlineApi` are kept (network first) so their pages stay readable
//   offline; a copy served offline carries x-offline-copy and x-saved-at, and the page says so
//   (lib/api.ts, savedCopies). Signing out deletes them (CLEAR_PRIVATE). No `offlineApi`: every
//   /api call goes to the network (Lock, Parcel: a state must never come from a stale copy).
// - Every other /api call and /auth always go to the network.
// - Push: shows the notification, tapping it opens its page in a window of the app.
//
// Settings (self.KIT_SW), all optional but `app`:
//   app            the same as the app's id (kitConfig): prefixes the caches
//   name           default notification title
//   offlineApi     RegExp of /api paths kept for offline reading
//   precache       more same-origin files to keep at install (['/pdfjs.json'…]); a function
//                  `async (cache) => {}` may add its own (Press: pdf.js's fonts)
//   onDemand       RegExp of build files not precached (Forge's 1.6 MB camera SDK)
//   cacheFirst     [{ test: (url) => bool, cache: 'logos-v2' }]: other origins' images kept once seen
//                  (Escale's airline logos, PoGo's sprites); the cache name is prefixed with the app
//   privateCaches  more cache names (prefixed) that CLEAR_PRIVATE deletes (Cadence's saved audio)
//   offlineGuard   async (path) => Response | null: answers instead of a saved copy (Stash: a
//                  section closed by its schedule stays closed offline)
//   routes         [(event, url) => boolean]: tried first on every fetch, POST included; one that
//                  calls event.respondWith returns true (Press's share target, Verse's dictionaries,
//                  Cadence's saved audio, VPS Admin's paired servers on other origins)
//   staticRoutes   install-time routes for the Static Routing API (Cadence: streams skip the worker)
//   onInstall      async () => {}: more work at install, not awaited by the page (Verse's dictionaries)
//   badge          the status bar icon (default /icons/badge-96.png; '' for none)
//   defaultBody    the notification text when the server sent none ('Something changed')
// The Launcher keeps its own worker: it relays other apps' notifications and caches their icons.
const CFG = self.KIT_SW || {};
const APP = CFG.app || 'app';
const SHELL = `${APP}-shell-v1`;
const PRIVATE = `${APP}-private-v1`;
const OFFLINE_API = CFG.offlineApi || null;
const PRIVATE_CACHES = [PRIVATE, ...(CFG.privateCaches || []).map((c) => `${APP}-${c}`)];
const CACHE_FIRST = (CFG.cacheFirst || []).map((r) => ({ test: r.test, cache: `${APP}-${r.cache}` }));

// A build file's name: name-HASH.ext, referenced as /assets/x, "assets/x" (lazy pages listed in the
// main script) or ./x (one build file importing another). Dots in the name and .mjs/.wasm too:
// pdf.js's worker is pdf.worker.min-HASH.mjs (Press), a driver may bring a .wasm
const REF = /(?:\/assets\/|["'`(]assets\/|\.\/)([\w.-]+-[\w-]{8}\.(?:m?js|css|woff2?|svg|png|webp|jpg|wasm))/g;
const refs = (text) => [...text.matchAll(REF)].map((m) => m[1]).filter((n) => !(CFG.onDemand && CFG.onDemand.test(n)));

// The page and every build file of this version: its scripts and styles, the fonts they use (the
// kit's fonts are build files too: Vite bundles them from styles.css), and
// the code of every page, opened or not. A page left open while a new version is deployed can
// then still open its other pages (the server only has the new files), and every page works
// offline. The list is kept to drop the files of older versions once this one is active.
async function precache() {
    const c = await caches.open(SHELL);
    await c.addAll(['/manifest.webmanifest', '/favicon.svg', ...(Array.isArray(CFG.precache) ? CFG.precache : [])]);
    if (typeof CFG.precache === 'function') await CFG.precache(c).catch(() => undefined);
    const page = await fetch('/', { cache: 'no-cache' });
    if (!page.ok) return;
    await c.put('/', page.clone());
    const seen = new Set(refs(await page.text()));
    let wave = [...seen];
    while (wave.length) {
        const next = [];
        await Promise.all(
            wave.map(async (name) => {
                const res = await fetch(`/assets/${name}`).catch(() => null);
                if (!res?.ok) return;
                await c.put(`/assets/${name}`, res.clone());
                if (!/\.m?(js|css)$/.test(name)) return;
                for (const n of refs(await res.text())) {
                    if (seen.has(n)) continue;
                    seen.add(n);
                    next.push(n);
                }
            })
        );
        wave = next;
    }
    await c.put('/assets.json', new Response(JSON.stringify([...seen])));
}

// Build files of older versions: nothing uses them once this version is active
async function prune() {
    const c = await caches.open(SHELL);
    const list = await c.match('/assets.json');
    if (!list) return;
    const keep = new Set((await list.json()).map((n) => `/assets/${n}`));
    for (const req of await c.keys()) {
        const path = new URL(req.url).pathname;
        if (path.startsWith('/assets/') && !keep.has(path)) await c.delete(req);
    }
}

self.addEventListener('install', (e) => {
    if (CFG.staticRoutes) {
        try {
            e.addRoutes?.(CFG.staticRoutes());
        } catch {
            // no Static Routing API: the fetch handler lets them through anyway
        }
    }
    if (CFG.onInstall) CFG.onInstall().catch(() => undefined);
    e.waitUntil(precache());
});

self.addEventListener('message', (e) => {
    if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
    // Signed out: nothing of the account stays on the device
    if (e.data?.type === 'CLEAR_PRIVATE') e.waitUntil(Promise.all(PRIVATE_CACHES.map((c) => caches.delete(c))));
});

self.addEventListener('activate', (e) => {
    // Older versions of each kept cache (`<app>-<name>-vN`) go too
    const current = new Set([SHELL, ...PRIVATE_CACHES, ...CACHE_FIRST.map((r) => r.cache)]);
    const family = (k) => k.replace(/-v\d+$/, '');
    const families = new Set([...current].map(family));
    e.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(keys.filter((k) => families.has(family(k)) && !current.has(k)).map((k) => caches.delete(k)))
            )
            .then(prune)
            .then(() => self.clients.claim())
    );
});

// Network first; a good answer is kept with its time. Offline: the last copy, marked.
async function networkThenSaved(req) {
    const cache = await caches.open(PRIVATE);
    try {
        const res = await fetch(req);
        if (res.ok) {
            const headers = new Headers(res.headers);
            headers.set('x-saved-at', String(Date.now()));
            cache.put(
                req,
                new Response(await res.clone().blob(), { status: res.status, statusText: res.statusText, headers })
            );
        } else if (res.status === 401 || res.status === 404) cache.delete(req);
        return res;
    } catch (err) {
        const hit = await cache.match(req);
        if (!hit) throw err;
        const guarded = CFG.offlineGuard ? await CFG.offlineGuard(new URL(req.url).pathname) : null;
        if (guarded) return guarded;
        const headers = new Headers(hit.headers);
        headers.set('x-offline-copy', '1');
        return new Response(await hit.blob(), { status: hit.status, statusText: hit.statusText, headers });
    }
}

// Other origins' images, kept once seen (an opaque answer too: logos and sprites without CORS)
async function cacheFirst(name, req) {
    const cache = await caches.open(name);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
    return res;
}

/** For an app's routes: the saved-copy reading of an /api answer, from its own conditions. */
self.kitNetworkThenSaved = networkThenSaved;

self.addEventListener('fetch', (e) => {
    const req = e.request;
    const url = new URL(req.url);
    for (const route of CFG.routes || []) if (route(e, url)) return;
    if (req.method !== 'GET') return;
    if (url.origin !== location.origin) {
        const rule = CACHE_FIRST.find((r) => r.test(url));
        if (rule) e.respondWith(cacheFirst(rule.cache, req));
        return;
    }
    if (url.pathname.startsWith('/api/')) {
        if (OFFLINE_API && OFFLINE_API.test(url.pathname)) e.respondWith(networkThenSaved(req));
        return;
    }
    if (url.pathname.startsWith('/auth/')) return;

    // Navigation: network first for the latest version, the cached page offline
    if (req.mode === 'navigate') {
        e.respondWith(
            fetch(req)
                .then((res) => {
                    if (res.ok) {
                        const copy = res.clone();
                        caches.open(SHELL).then((c) => c.put('/', copy));
                    }
                    return res;
                })
                .catch(() => caches.match('/'))
        );
        return;
    }
    // Build files (hashed names): the cache is enough
    if (url.pathname.startsWith('/assets/')) {
        e.respondWith(
            caches.open(SHELL).then(async (cache) => {
                const hit = await cache.match(req);
                if (hit) return hit;
                const res = await fetch(req);
                if (res.ok) cache.put(req, res.clone());
                return res;
            })
        );
        return;
    }
    // Same names across versions (icons, manifest, fonts): network first, the copy offline
    e.respondWith(
        fetch(req)
            .then((res) => {
                if (res.ok) {
                    const copy = res.clone();
                    caches.open(SHELL).then((c) => c.put(req, copy));
                }
                return res;
            })
            .catch(() => caches.match(req).then((hit) => hit ?? Response.error()))
    );
});

self.addEventListener('push', (e) => {
    let data;
    try {
        data = e.data ? e.data.json() : {};
    } catch {
        data = {};
    }
    const title = typeof data.title === 'string' && data.title ? data.title : CFG.name || APP;
    const body = typeof data.body === 'string' && data.body ? data.body : CFG.defaultBody || 'Something changed';
    const tag = typeof data.tag === 'string' && data.tag ? data.tag : APP;
    const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/';
    const badge = CFG.badge === undefined ? '/icons/badge-96.png' : CFG.badge; // white glyph (tools/build-badge.mjs)
    e.waitUntil(
        Promise.all([
            self.registration.showNotification(title, {
                body,
                tag,
                renotify: true,
                icon: '/icons/icon-192.png',
                ...(badge ? { badge } : {}),
                data: { url },
            }),
            // Open pages refresh what they show
            self.clients
                .matchAll({ type: 'window', includeUncontrolled: true })
                .then((list) => list.forEach((c) => c.postMessage({ type: 'push', tag, url }))),
        ])
    );
});

// Open the notification's page, reusing a window of the app when there is one
self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
    e.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
            const same = list.find((c) => c.url === url);
            if (same) return same.focus();
            const any = list.find((c) => new URL(c.url).origin === self.location.origin);
            if (any) {
                const nav = await any.navigate(url).catch(() => null);
                return (nav ?? any).focus();
            }
            return self.clients.openWindow(url);
        })
    );
});
