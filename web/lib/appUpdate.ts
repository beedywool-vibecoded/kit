// Updates for an app that isn't updated by its service worker: a native shell (a Capacitor APK) that
// gets its new versions from somewhere else. The app hands an `AppUpdater` (lib/updateSource.ts) to
// the install (`app.use(kit, { updates })`); Settings → About then checks with it instead of the
// service worker, says what it found and offers the next step: install the new version, or open the
// page where it is when the app can't reach it by itself.
// Off by default: without `updates`, About keeps the service worker's update line.
import { reactive } from 'vue';
import type { AppUpdateFound, AppUpdater } from './updateSource';

export type { AppUpdateFound, AppUpdater } from './updateSource';

let updater: AppUpdater | null = null;

/** The state About shows: what the last check found, and whether one is running. */
export const appUpdate = reactive<{ found: AppUpdateFound | null; checking: boolean; installing: boolean }>({
    found: null,
    checking: false,
    installing: false,
});

export function configureAppUpdater(u: AppUpdater | null | undefined) {
    updater = u ?? null;
}

/** The updater given at install, or null (the service worker updates the app). */
export const appUpdater = () => updater;

export async function checkAppUpdate(): Promise<AppUpdateFound | null> {
    if (!updater) return null;
    appUpdate.checking = true;
    try {
        appUpdate.found = await updater.check();
        return appUpdate.found;
    } finally {
        appUpdate.checking = false;
    }
}

export async function installAppUpdate(): Promise<void> {
    const found = appUpdate.found;
    if (!updater || found?.state !== 'available') return;
    appUpdate.installing = true;
    try {
        await updater.install(found);
    } finally {
        appUpdate.installing = false;
    }
}

export async function openAppUpdatePage(): Promise<void> {
    const found = appUpdate.found;
    const page = found && found.state !== 'latest' ? found.page : undefined;
    if (!page) return;
    if (updater?.open) await updater.open(page);
    else window.open(page, '_blank', 'noopener');
}
