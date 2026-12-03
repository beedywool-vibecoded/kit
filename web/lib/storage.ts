// The connections (GET /api/storage), shared by the Settings card: a Google Drive account, a
// Telegram account and a Nextcloud account, all optional, one of each per account. Google refuses to be shown in a frame (the
// Launcher shows the app in one), so its consent opens in a popup whose last page tells this window (an
// opener message, or a BroadcastChannel when the opener was cut); the status is read again after that.
// Neither the Google token, the Telegram session nor the Nextcloud app password ever reaches the browser.
// What each provider is asked to keep belongs to the app: a field only its server sends (the space
// used, a sync status, the files kept there) is added to these interfaces from the app by
// declaration merging (`declare module '@beedywool/kit/lib/storage' { interface DriveConnection { … } }`),
// and its own routes (usage, sync, restore) stay in the app's files.
import { ref } from 'vue';
import { api, post, put } from './api';
import { kt } from './kitText';
import { toast } from './ui';

export type Provider = 'drive' | 'telegram' | 'nextcloud';
export const PROVIDERS: Provider[] = ['drive', 'telegram', 'nextcloud'];
export const PROVIDER_NAME: Record<Provider, string> = {
    drive: 'Google Drive',
    telegram: 'Telegram',
    nextcloud: 'Nextcloud',
};

/** What Settings shows of a connected Google Drive account (server/src/storage/routes.ts). */
export interface DriveConnection {
    email: string;
    name: string;
    /** When it was connected, in ms. */
    connected: number;
    /** Google refused the token (a withdrawn consent): connect again. */
    error: string | null;
}

/** What Settings shows of a connected Telegram account; never the session. */
export interface TelegramConnection {
    name: string;
    username: string;
    phone: string;
    /** The private channel the files go in, when the app keeps files there */
    channel?: string;
    error: string | null;
}

/** What Settings shows of a connected Nextcloud account; never the app password. */
export interface NextcloudConnection {
    /** The server without its scheme: "cloud.example.com". */
    server: string;
    user: string;
    name: string;
    email: string;
    connected: number;
    /** Nextcloud refused the app password (removed from the account): connect again. */
    error: string | null;
}

export interface StorageStatus {
    drive: { configured: boolean; account: DriveConnection | null };
    telegram: { configured: boolean; account: TelegramConnection | null };
    nextcloud: { configured: boolean; account: NextcloudConnection | null };
    /** Where new files go first, for an app whose server keeps a favorite (the next connected one
     *  takes over when it fails); absent when the app has no such choice */
    favorite?: Provider | null;
}

export const storage = ref<StorageStatus | null>(null);
export const storageError = ref('');

export async function loadStorage() {
    try {
        storage.value = await api<StorageStatus>('/storage');
        storageError.value = '';
    } catch (e) {
        storageError.value = e instanceof Error ? e.message : kt('storageUnavailable');
    }
    return storage.value;
}

/** The connected accounts, in order. */
export const connected = (s: StorageStatus | null = storage.value): Provider[] =>
    PROVIDERS.filter((p) => Boolean(s?.[p].account));

/** Connected and working (no error to fix): something can be kept there now. */
export const usable = (s: StorageStatus | null = storage.value): Provider[] =>
    PROVIDERS.filter((p) => {
        const a = s?.[p].account;
        return Boolean(a && !a.error);
    });

/** For a server that keeps a favorite (PUT /api/storage/favorite). */
export async function setFavorite(favorite: Provider) {
    const r = await put<{ favorite?: Provider | null } | undefined>('/storage/favorite', { favorite });
    if (storage.value) storage.value = { ...storage.value, favorite: r?.favorite ?? favorite };
}

/** Disconnects one provider. `body` goes to the server as is (Verse's `{ keepFiles }`). */
export async function disconnect(provider: Provider, body: Record<string, unknown> = {}) {
    await post(`/storage/${provider}/disconnect`, body);
    await loadStorage();
}

// Back in the app (another tab, the consent popup closed): the connection may have changed
if (typeof window !== 'undefined') window.addEventListener('focus', () => storage.value && void loadStorage());

let listening = false;
function onResult(data: unknown) {
    const d = data as { type?: string; ok?: boolean; text?: string } | null;
    if (d?.type !== 'storage-drive') return;
    if (d.text) toast(d.text, !d.ok);
    void loadStorage();
}
function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('message', (e) => e.origin === location.origin && onResult(e.data));
    try {
        new BroadcastChannel('storage-drive').onmessage = (e) => onResult(e.data);
    } catch {
        // no BroadcastChannel: the focus check above still catches it
    }
}

export function connectDrive() {
    listen();
    const w = window.open('/api/storage/drive/connect', 'storage-drive', 'popup,width=520,height=700');
    if (!w) toast(kt('storageAllowPopups'), true);
}

export const disconnectDrive = () => disconnect('drive');

// ---- Telegram: a user account, signed in once (the session stays sealed on the server) ----

export type TelegramStep =
    | { step: 'code'; viaApp: boolean }
    | { step: 'password'; hint: string }
    | { step: 'done'; telegram: TelegramConnection | null };

export const telegramCode = (phone: string) => post<TelegramStep>('/storage/telegram/code', { phone });
export const telegramSignIn = (code: string) => post<TelegramStep>('/storage/telegram/signin', { code });
export const telegramPassword = (password: string) => post<TelegramStep>('/storage/telegram/password', { password });

export const disconnectTelegram = () => disconnect('telegram');

// ---- Nextcloud: Login Flow v2. The person signs in on their Nextcloud's own page (a popup, since
// the Launcher's frame can't show it); the server polls Nextcloud and keeps the app password ----

export type NextcloudFlow =
    | { state: 'none' }
    | { state: 'waiting' }
    | { state: 'failed'; detail: string }
    | { state: 'done'; nextcloud: NextcloudConnection | null };

export const nextcloudStart = (server: string) => post<{ login: string }>('/storage/nextcloud/start', { server });
export const nextcloudFlow = () => api<NextcloudFlow>('/storage/nextcloud/flow');
export const nextcloudCancel = () => post('/storage/nextcloud/cancel');

export const disconnectNextcloud = () => disconnect('nextcloud');
