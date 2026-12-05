// Web Push for this browser. One browser subscription (per service worker) is registered on the
// server for the signed-in account (/api/push). Turning notifications off removes that
// registration. Notifications are discreet unless "Show details" is on (see server/src/notify).
// An app whose push isn't tied to an account (Parcel: the subscription is the only key) keeps its own
// store and routes, built on the exported pieces: pushSupported, browserRegistration,
// currentSubscription, subscribeBrowser, onPushMessage.
import { reactive } from 'vue';
import { ApiError, api, post } from './api';
import { installed, isIOS, serviceWorkerUrl } from './pwa';
import { b64urlToBytes, bytesToB64url } from './b64url';
import { kitApp } from './kitConfig';
import { kt } from './kitText';

export const pushSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

/** iOS and iPadOS only offer Web Push to an app opened from the home screen. */
export const pushNeedsInstall = () => isIOS && !installed.value;

// A new version of the service worker waits for "Update now" (lib/pwa.ts); the old one may not
// show notifications at all. Before turning them on or testing, the waiting one takes over (no
// reload: pwa.ts only reloads after "Update now"), so a push always finds a worker that shows it.
async function activateWaiting(reg: ServiceWorkerRegistration) {
    const waiting = reg.waiting;
    if (!waiting) return;
    await new Promise<void>((resolve) => {
        const done = () => resolve();
        navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
        waiting.addEventListener('statechange', () => waiting.state === 'activated' && done());
        setTimeout(done, 5000);
        waiting.postMessage({ type: 'SKIP_WAITING' });
    });
}

/** The service worker, registered and active (a waiting new version takes over first). */
export async function browserRegistration(): Promise<ServiceWorkerRegistration> {
    const reg =
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.register(serviceWorkerUrl()));
    await activateWaiting(reg);
    if (reg.active) return reg;
    return navigator.serviceWorker.ready;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
    if (!pushSupported) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
}

export interface PushState {
    /** Status read from the server for this browser. */
    ready: boolean;
    on: boolean;
    details: boolean;
    busy: boolean;
    permission: NotificationPermission | 'unsupported';
    message: string;
    error: string;
}

/** `base`: '/push' for the account (another base for a public page with its own push routes).
 *  `detailsDefault`: what "Show details" is for a device the server doesn't know yet (default off). */
export function usePush(base: string, opts: { quiet401?: boolean; detailsDefault?: boolean } = {}) {
    const state = reactive<PushState>({
        ready: false,
        on: false,
        details: opts.detailsDefault ?? false,
        busy: false,
        permission: pushSupported ? Notification.permission : 'unsupported',
        message: '',
        error: '',
    });
    const init = { quiet401: opts.quiet401 };
    const call = <T>(path: string, body: unknown) => post<T>(`${base}${path}`, body, init);

    async function run(fn: () => Promise<void>) {
        state.busy = true;
        state.error = '';
        try {
            await fn();
        } catch (e) {
            state.error = e instanceof Error ? e.message : String(e);
        } finally {
            state.busy = false;
        }
    }

    async function refresh() {
        if (!pushSupported) {
            state.ready = true;
            return;
        }
        state.permission = Notification.permission;
        try {
            const sub = await currentSubscription();
            const s =
                sub && state.permission === 'granted'
                    ? await call<{ subscribed: boolean; details: boolean }>('/status', { endpoint: sub.endpoint })
                    : null;
            state.on = Boolean(s?.subscribed);
            // The server's answer when it was asked (it may remember an unsubscribed device's choice);
            // without a browser subscription nobody knows this device yet: the app's default
            state.details = s ? Boolean(s.details) : (opts.detailsDefault ?? false);
        } catch {
            // keep the last known status
        }
        state.ready = true;
    }

    async function register(details: boolean) {
        const { publicKey } = await api<{ publicKey: string }>(`${base}/key`, init);
        const sub = await subscribeBrowser(publicKey);
        const r = await call<{ subscribed: boolean; details: boolean }>('/subscribe', {
            subscription: sub.toJSON(),
            details,
        });
        state.on = r.subscribed;
        state.details = r.details;
    }

    const enable = () =>
        run(async () => {
            if (!pushSupported)
                throw new Error(pushNeedsInstall() ? kt('pushAddToHome', kitApp().name) : kt('pushUnavailable'));
            state.permission = await Notification.requestPermission();
            if (state.permission !== 'granted') throw new Error(kt('pushBlocked'));
            await register(state.details);
            state.message = '';
        });

    const disable = () =>
        run(async () => {
            const sub = await currentSubscription();
            if (sub) await call('/unsubscribe', { endpoint: sub.endpoint });
            state.on = false;
            state.message = '';
        });

    const setOn = (v: boolean) => (v ? enable() : disable());

    const setDetails = (v: boolean) =>
        run(async () => {
            state.details = v;
            if (state.on) await register(v);
        });

    const test = () =>
        run(async () => {
            await browserRegistration();
            const sub = await currentSubscription();
            if (!sub) throw new Error(kt('pushNotOn'));
            try {
                await call('/test', { endpoint: sub.endpoint });
                state.message = kt('pushTestSent');
            } catch (e) {
                // The push service forgot this browser (410): it subscribes again when turned on
                if (e instanceof ApiError && (e.code === 'push_gone' || e.status === 410)) state.on = false;
                throw e;
            }
        });

    return { state, refresh, setOn, setDetails, test };
}

/** This browser's push subscription for the server key `publicKey` (a new one when the server's
 *  keys changed: the old subscription can no longer be used). */
export async function subscribeBrowser(publicKey: string): Promise<PushSubscription> {
    const reg = await browserRegistration();
    let sub = await reg.pushManager.getSubscription();
    const key = sub?.options.applicationServerKey;
    if (sub && key && bytesToB64url(key) !== publicKey) {
        await sub.unsubscribe();
        sub = null;
    }
    return (
        sub ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(publicKey) }))
    );
}

/** Before signing out: this browser stops getting the account's notifications. */
export async function forgetAccountPush() {
    try {
        const sub = await currentSubscription();
        if (sub) await post('/push/unsubscribe', { endpoint: sub.endpoint });
    } catch {
        // signing out goes on anyway
    }
}

/** The service worker tells open pages when a notification arrives (to refresh what they show). */
export function onPushMessage(fn: (data: { tag: string; url: string }) => void): () => void {
    if (!pushSupported) return () => {};
    const h = (e: MessageEvent) => {
        if (e.data?.type === 'push') fn(e.data);
    };
    navigator.serviceWorker.addEventListener('message', h);
    return () => navigator.serviceWorker.removeEventListener('message', h);
}
