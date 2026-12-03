// Installing as a PWA: registers the service worker and keeps the browser's install prompt to open
// it from our own button. Update messages are kept as kitText keys and read when shown, so a
// language switched after the message came still reads right.
import { computed, ref } from 'vue';
import { kt, type KitTextKey } from './kitText';

interface InstallPrompt extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const canInstall = ref(false);
export const installed = ref(
    window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as { standalone?: boolean }).standalone === true
);
export const updateAvailable = ref(false);
export const updateChecking = ref(false);
const updateKey = ref<KitTextKey | ''>('');
/** The last update status, in the app's words ('' when there is none). */
export const updateMessage = computed(() => (updateKey.value ? kt(updateKey.value) : ''));
let swUrl = '/sw.js';
let registration: ServiceWorkerRegistration | null = null;
let watchedRegistration: ServiceWorkerRegistration | null = null;
let reloadOnControllerChange = false;

function watchRegistration(reg: ServiceWorkerRegistration) {
    registration = reg;
    updateAvailable.value = Boolean(reg.waiting);
    if (watchedRegistration === reg) return;
    watchedRegistration = reg;

    const watchInstalling = () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                updateAvailable.value = Boolean(reg.waiting);
                updateKey.value = reg.waiting ? 'updateReadyToInstall' : 'updateInstalled';
            }
        });
    };
    reg.addEventListener('updatefound', watchInstalling);
    watchInstalling();
}

// iOS has no install prompt: Settings explains Share, then Add to Home Screen
export const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

let deferred: InstallPrompt | null = null;

/** `sw`: the service worker's address, when an app serves it elsewhere than /sw.js. */
export function initPWA(opts: { sw?: string } = {}) {
    swUrl = opts.sw ?? swUrl;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferred = e as InstallPrompt;
        canInstall.value = true;
    });
    window.addEventListener('appinstalled', () => {
        installed.value = true;
        canInstall.value = false;
        deferred = null;
    });
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (reloadOnControllerChange) window.location.reload();
        });
        navigator.serviceWorker
            .register(swUrl)
            .then((reg) => watchRegistration(reg))
            .catch(() => {
                updateKey.value = 'updateCheckUnavailable';
            });
    } else {
        updateKey.value = 'updateByBrowser';
    }
}

export async function checkForUpdate(): Promise<void> {
    if (!('serviceWorker' in navigator)) {
        updateKey.value = 'updateReloadToCheck';
        return;
    }
    updateChecking.value = true;
    try {
        const reg = registration ?? (await navigator.serviceWorker.getRegistration());
        if (!reg) {
            updateKey.value = 'updateReload';
            return;
        }
        watchRegistration(reg);
        await reg.update();
        const installing = reg.installing;
        if (installing) {
            await new Promise<void>((resolve) => {
                if (installing.state === 'installed' || installing.state === 'redundant') return resolve();
                const onStateChange = () => {
                    if (installing.state !== 'installed' && installing.state !== 'redundant') return;
                    installing.removeEventListener('statechange', onStateChange);
                    resolve();
                };
                installing.addEventListener('statechange', onStateChange);
                setTimeout(() => {
                    installing.removeEventListener('statechange', onStateChange);
                    resolve();
                }, 10_000);
            });
        }
        updateAvailable.value = Boolean(reg.waiting);
        updateKey.value = updateAvailable.value ? 'updateReady' : 'updateLatest';
    } catch {
        updateKey.value = 'updateCheckFailed';
    } finally {
        updateChecking.value = false;
    }
}

export async function applyUpdate(): Promise<void> {
    const reg = registration ?? (await navigator.serviceWorker.getRegistration());
    if (!reg?.waiting) {
        updateAvailable.value = false;
        updateKey.value = 'updateNone';
        return;
    }
    reloadOnControllerChange = true;
    updateKey.value = 'updating';
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
}

export async function install(): Promise<boolean> {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    canInstall.value = false;
    return outcome === 'accepted';
}

/** The service worker's address (initPWA's `sw`), for push to register it when it isn't yet. */
export const serviceWorkerUrl = () => swUrl;
