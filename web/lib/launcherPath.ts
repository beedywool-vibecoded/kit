// Back on the same page in the Launcher (launcher docs/embedding.md, "Back on the same page"): in its
// frame, the app tells the Launcher which page it is on ("launcher:path"), once the router has
// settled and after every navigation. After a reload the Launcher opens the frame there again
// instead of the start page. Opened directly or installed, nothing is sent.
// Pages holding a one-time secret are never sent, and secret query parameters are dropped.
import type { Router } from 'vue-router';

/** Pages whose address is a secret or a one-time action: opening them again would replay it */
const SECRET_PAGES = [
    /^\/join\//,
    /^\/s\//,
    /^\/invite\//,
    /^\/k\//,
    /^\/v\//,
    /^\/share\//,
    /^\/auth\//,
    /^\/sessions\/invite\//,
];
/** Query parameters that carry a sign-in code or a token */
const SECRET_PARAMS = ['code', 'state', 'token', 'key', 'secret', 'access_token', 'id_token'];
const MAX = 1000;

/** The page to send, or null when it must not leave the app */
export function shareablePath(path: string): string | null {
    if (!path.startsWith('/') || path.startsWith('//') || path.length > MAX) return null;
    let u: URL;
    try {
        u = new URL(path, 'http://app.invalid');
    } catch {
        return null;
    }
    if (u.origin !== 'http://app.invalid' || SECRET_PAGES.some((re) => re.test(u.pathname))) return null;
    // Only touched when needed: any change re-encodes the whole query
    if (SECRET_PARAMS.some((p) => u.searchParams.has(p))) for (const p of SECRET_PARAMS) u.searchParams.delete(p);
    // A token handed in the fragment (OAuth implicit flow and the like) goes too
    const hash = /[#&](access_token|id_token|token|code|key)=/.test(u.hash) ? '' : u.hash;
    return u.pathname + u.search + hash;
}

function framed() {
    try {
        return window.top !== window.self;
    } catch {
        return true;
    }
}

export function initLauncherPath(router: Router) {
    if (typeof window === 'undefined' || !framed()) return;
    // Sent to the Launcher's origin only, learned from its first message (its answer to the hello in
    // lib/theme.ts); until then the latest page waits
    let launcher = '';
    let latest: string | null = null;
    let sent: string | null = null;
    const send = () => {
        if (!launcher || latest === null || latest === sent) return;
        window.parent.postMessage({ type: 'launcher:path', v: 1, path: latest }, launcher);
        sent = latest;
    };
    window.addEventListener('message', (e) => {
        if (launcher || e.source !== window.parent) return;
        const d = e.data as { type?: unknown } | null;
        if (typeof d?.type !== 'string' || !d.type.startsWith('launcher:')) return;
        launcher = e.origin;
        send();
    });
    // The address bar is already updated when afterEach runs
    const report = () => {
        const path = shareablePath(location.pathname + location.search + location.hash);
        if (path === null) return;
        latest = path;
        send();
    };
    void router.isReady().then(() => {
        report();
        router.afterEach((_to, _from, failure) => {
            if (!failure) report();
        });
    });
}
