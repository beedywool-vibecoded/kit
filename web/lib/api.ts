// API client. The session is an HttpOnly cookie set by the server: nothing is stored in
// the browser. A 401 sends the app back to the sign-in screen.
// Only the generic part lives here (fetch, errors, the session, offline copies, signing out); each
// app keeps its endpoints and their types in its own files (lib/<feature>.ts) that import api/post
// from here. What differs per app is handed once at startup with configureApi(): extra headers
// (a language, a bearer token), a longer timeout, its own error shape, and what else to forget on
// signing out.
import { reactive, ref } from 'vue';
import { kt } from './kitText';
import type { SessionUser } from './types';

export class ApiError extends Error {
    constructor(
        message: string,
        public status: number,
        public code?: string,
        /** The answer's body as the server sent it (fields an app reads itself: retry_after…) */
        public body?: unknown
    ) {
        super(message);
    }
}

/** What the server answered on an error, read once (empty object when it sent no JSON). */
export type ErrorBody = { detail?: unknown; code?: unknown; [k: string]: unknown };

/** What GET /api/session answers (an app may add fields: `lang`…). */
export interface SessionAnswer {
    loggedIn: boolean;
    user: SessionUser | null;
    sso: boolean;
    noAuth?: boolean;
    ssoAccount: string | null;
    [k: string]: unknown;
}

export interface ApiConfig {
    /** Prefix of every path ('/api'). */
    base?: string;
    /** ms before a request is given up (30 s; Parcel's carriers need 60). */
    timeout?: number;
    /** 'same-origin' (the session cookie); 'omit' for an app that sends a token instead. */
    credentials?: RequestCredentials;
    /** Read on every request: Forge's Accept-Language, a bearer token. */
    headers?: () => Record<string, string>;
    /** Turns an error answer into the message shown, for a server with its own error shape
     *  (`{ detail: { error, message } }`, `{ error, message }`). null: the default reading. */
    readError?: (res: Response, body: ErrorBody) => ApiError | null;
    /** Told of every error answer before it is thrown (Stash: a 423 closes a section). */
    onError?: (res: Response, body: ErrorBody) => void;
    /** Told after /api/session answered (Forge: the account's language wins). */
    onSession?: (s: SessionAnswer) => void;
    /** More to forget with the offline copies on signing out (IndexedDB songs, packs, lists). */
    onForget?: () => void | Promise<void>;
}

const config: Required<Pick<ApiConfig, 'base' | 'timeout' | 'credentials'>> & ApiConfig = {
    base: '/api',
    timeout: 30_000,
    credentials: 'same-origin',
};

/** Once at startup, before the first request. Later calls add to what was given. */
export function configureApi(c: ApiConfig) {
    Object.assign(config, c);
}

export const loggedIn = ref<boolean | null>(null);

/** GET answers the service worker served from its offline copy: path -> when that copy was saved.
 *  A page shows "Saved copy from …" for its path while it's there (public/sw.js, offlineApi). */
export const savedCopies = reactive<Record<string, number>>({});

export const session = reactive({
    user: null as SessionUser | null,
    sso: false,
    /** AUTH=none on the server: no sign-in, one local account */
    noAuth: false,
    ssoAccount: null as string | null,
});

const MESSAGES: Record<number, () => string> = {
    401: () => kt('http401'),
    404: () => kt('http404'),
    429: () => kt('http429'),
    502: () => kt('http502'),
};

export type ApiInit = RequestInit & {
    timeout?: number;
    /** A public page has no session: a 401 there must not flip loggedIn */
    quiet401?: boolean;
};

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), init.timeout ?? config.timeout);
    init.signal?.addEventListener('abort', () => ctrl.abort());
    let res: Response;
    try {
        res = await fetch(`${config.base}${path}`, {
            ...init,
            headers: { 'Content-Type': 'application/json', ...config.headers?.(), ...(init.headers ?? {}) },
            credentials: config.credentials,
            signal: ctrl.signal,
        });
    } catch (e) {
        if (init.signal?.aborted) throw e;
        throw new ApiError(navigator.onLine ? kt('serverUnreachable') : kt('youAreOffline'), 0);
    } finally {
        clearTimeout(timer);
    }
    if (res.ok) {
        if ((init.method ?? 'GET') === 'GET') {
            if (res.headers.get('x-offline-copy'))
                savedCopies[path] = Number(res.headers.get('x-saved-at')) || Date.now();
            else delete savedCopies[path];
        }
        if (res.status === 204) return undefined as T;
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
    }
    if (res.status === 401 && !init.quiet401) loggedIn.value = false;
    let body: ErrorBody = {};
    try {
        body = ((await res.json()) as ErrorBody) ?? {};
    } catch {
        // empty body: default message
    }
    config.onError?.(res, body);
    const own = config.readError?.(res, body);
    if (own) throw own;
    throw new ApiError(
        typeof body.detail === 'string'
            ? body.detail
            : (MESSAGES[res.status]?.() ?? kt('httpOther', String(res.status))),
        res.status,
        typeof body.code === 'string' ? body.code : undefined,
        body
    );
}

const json = (method: string, body: unknown, init: ApiInit) => ({ ...init, method, body: JSON.stringify(body) });
export const post = <T>(path: string, body: unknown = {}, init: ApiInit = {}) => api<T>(path, json('POST', body, init));
export const put = <T>(path: string, body: unknown, init: ApiInit = {}) => api<T>(path, json('PUT', body, init));
export const patch = <T>(path: string, body: unknown, init: ApiInit = {}) => api<T>(path, json('PATCH', body, init));
export const del = <T>(path: string, init: ApiInit = {}) => api<T>(path, { ...init, method: 'DELETE' });

export async function checkSession() {
    try {
        const s = await api<SessionAnswer>('/session');
        Object.assign(session, { user: s.user, sso: s.sso, noAuth: Boolean(s.noAuth), ssoAccount: s.ssoAccount });
        config.onSession?.(s);
        loggedIn.value = s.loggedIn;
        return s;
    } catch {
        loggedIn.value = false;
        return null;
    }
}

// Shown in a frame (the Launcher): kept here too for the apps that import it from api
export { isFramed } from './frame';

// Sign out of this app only: the BlackLight account stays signed in for the other apps. A server
// that must close more than its own cookie (an SSO session) answers { redirect }: the page goes there.
export async function signOut() {
    let redirect: string | null = null;
    try {
        const r = await api<{ redirect?: string | null } | undefined>('/logout', { method: 'POST' });
        redirect = r?.redirect ?? null;
    } catch {
        // the cookie is cleared server side anyway
    }
    await forgetOfflineCopies();
    session.user = null;
    loggedIn.value = false;
    if (redirect) window.location.href = redirect;
}

/** Nothing of the account stays on the device after signing out. */
export async function forgetOfflineCopies() {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_PRIVATE' });
    for (const k of Object.keys(savedCopies)) delete savedCopies[k];
    try {
        await config.onForget?.();
    } catch {
        // what the app keeps itself is best effort: signing out goes on
    }
}
