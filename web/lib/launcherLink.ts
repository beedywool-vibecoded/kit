// The Launcher side of this app's notifications (launcher docs/notifications.md). In the Launcher's
// frame, after the hello (lib/theme.ts says `relay: 1`):
// - "launcher:link" { key }: the person linked this app in the Launcher; the key goes to this
//   app's server for the signed-in account, which then sends its notifications through the Launcher.
//   The answer ("launcher:linked") says if it worked; signed out, the Launcher tries again later.
// - "launcher:navigate" { path }: a notification was tapped while the app was open: go there.
// Options: an app without accounts links the device instead (`link`, Parcel), and an app that sends
// no notifications only follows "launcher:navigate" (`link: false`, Verse; its hello has no relay).
import { watch } from 'vue';
import type { Router } from 'vue-router';
import { kitApp } from './kitConfig';
import { loggedIn, post } from './api';
import { kt } from './kitText';
import { toast } from './ui';

export interface LauncherLinkOptions {
    /** What to do with the key. Default: POST /push/launcher for the signed-in account (waiting for
     *  the session check first). false: this app never links, it only follows the Launcher's links. */
    link?: ((key: string) => Promise<void>) | false;
}

// The key comes right after the hello, at startup: wait for the session check to know who is in
function signedIn(): Promise<boolean> {
    if (loggedIn.value !== null) return Promise.resolve(loggedIn.value);
    return new Promise((resolve) => {
        const stop = watch(loggedIn, (v) => {
            if (v === null) return;
            stop();
            resolve(v);
        });
        setTimeout(() => (stop(), resolve(Boolean(loggedIn.value))), 15_000);
    });
}

async function linkAccount(key: string) {
    if (!(await signedIn())) throw new Error(kt('launcherSignInFirst', kitApp().name));
    await post('/push/launcher', { key });
}

export function initLauncherLink(router: Router, opts: LauncherLinkOptions = {}) {
    if (typeof window === 'undefined' || window.parent === window) return;
    const link = opts.link === undefined ? linkAccount : opts.link;
    window.addEventListener('message', async (e) => {
        if (e.source !== window.parent) return;
        const d = e.data as { type?: unknown; v?: unknown; key?: unknown; path?: unknown } | null;
        if (!d || d.v !== 1) return;
        if (d.type === 'launcher:navigate') {
            if (typeof d.path === 'string' && d.path.startsWith('/') && !d.path.startsWith('//'))
                void router.push(d.path);
            return;
        }
        if (!link || d.type !== 'launcher:link' || typeof d.key !== 'string') return;
        const answer = (ok: boolean, error?: string) =>
            window.parent.postMessage({ type: 'launcher:linked', v: 1, ok, ...(error ? { error } : {}) }, e.origin);
        try {
            await link(d.key);
            answer(true);
            toast(kt('launcherLinked'));
        } catch (err) {
            answer(false, err instanceof Error ? err.message : String(err));
        }
    });
}
