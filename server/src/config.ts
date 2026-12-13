// The app's identity and wording, given once by the app (its src/app.ts) before anything else of
// the kit runs: the SSO client, the session cookie and the database file are named after `appId`,
// notifications and the Nextcloud folder after `appName`. Everything an app may change without
// editing the kit is here or in the options of createServer() and the feature routers.
export interface Messages {
    'auth.required': string;
    'auth.adminsOnly': string;
    'auth.membersOnly': string;
    'auth.expired': string;
    'auth.unavailable': string;
    'auth.failed': string;
    'auth.cancelled': string;
    'auth.noAccess': string;
    'auth.signingIn': string;
    'auth.popupDone': string;
    'auth.popupFailed': string;
    'auth.email': string;
    'auth.devName': string;
    'auth.defaultName': string;
    'token.invalid': string;
    'token.scope': string;
    'token.notHere': string;
    'token.name': string;
    'token.scopes': string;
    'token.tooMany': string;
    'http.notFound': string;
    'http.internal': string;
    'http.unreadable': string;
    'http.tooLarge': string;
    'http.tooMany': string;
    'http.crossSite': string;
    'push.invalid': string;
    'push.unsupported': string;
    'push.off': string;
    'push.gone': string;
    'push.unreachable': string;
    'push.refused': string;
    'push.testBody': string;
    'push.noLauncherOrigin': string;
    'push.badLink': string;
    'push.notLinked': string;
    'push.launcherUnlinked': string;
    'push.launcherUnreachable': string;
    'media.type': string;
    'media.empty': string;
    'media.tooLarge': string;
    'media.notStored': string;
    'media.range': string;
    'media.noThumb': string;
    'media.thumbTooLarge': string;
    'media.uploadGone': string;
    'media.uploadOffset': string;
    'media.uploadStep': string;
    'media.uploadPiece': string;
    'media.uploadBusy': string;
    'media.uploadIncomplete': string;
}

// Written for people (CLAUDE.md, "Text"): shown as they are. {name} is filled from `vars`.
const EN: Messages = {
    'auth.required': 'Sign-in required.',
    'auth.adminsOnly': 'Administrators only.',
    'auth.membersOnly': 'Only what is shared with you is open to your account.',
    'auth.expired': 'This sign-in expired. Try again.',
    'auth.unavailable': 'Sign-in unavailable.',
    'auth.failed': 'Sign-in failed.',
    'auth.cancelled': 'Sign-in cancelled.',
    'auth.noAccess': 'No access for {who}.',
    'auth.signingIn': 'Signing in',
    'auth.popupDone': 'You are signed in. Go back to the app.',
    'auth.popupFailed': 'Sign-in failed. Go back to the app.',
    'auth.email': 'Enter the e-mail address of a BlackLight account.',
    'auth.devName': 'A name of lowercase letters, like ben.',
    'auth.defaultName': 'Account',
    'token.invalid': 'This token doesn’t work anymore. Make a new one in Settings.',
    'token.scope': 'This token isn’t allowed to do that.',
    'token.notHere': 'Tokens can’t be used here.',
    'token.name': 'Give the token a name.',
    'token.scopes': 'Choose what the token may do.',
    'token.tooMany': 'Too many tokens: revoke one first.',
    'http.notFound': 'Not found.',
    'http.internal': 'Something went wrong.',
    'http.unreadable': 'This request can’t be read.',
    'http.tooLarge': 'This is too large to send.',
    'http.tooMany': 'Too many tries: wait {wait}.',
    'http.crossSite': 'This request came from another site.',
    'push.invalid': 'Invalid push subscription.',
    'push.unsupported': 'This push service is not supported.',
    'push.off': 'Notifications are not on in this browser.',
    'push.gone': 'This browser is no longer subscribed. Turn notifications on again.',
    'push.unreachable': 'The server can’t reach the push service ({host}).',
    'push.refused': 'The push service refused the test ({status}): turn notifications off and on.',
    'push.testBody': 'Notifications are on',
    'push.noLauncherOrigin': 'This {app} server has no LAUNCHER_ORIGIN, so it can’t send through the Launcher.',
    'push.badLink': 'Invalid Launcher link.',
    'push.notLinked': 'Not linked to the Launcher.',
    'push.launcherUnlinked': 'The Launcher unlinked this app. Link it again there.',
    'push.launcherUnreachable': 'The Launcher could not be reached.',
    'media.type': 'Only photos and videos can be added.',
    'media.empty': 'This file is empty.',
    'media.tooLarge': 'This file is too large ({max} at most).',
    'media.notStored': 'This file is not stored yet.',
    'media.range': 'This part of the file does not exist.',
    'media.noThumb': 'This file has no thumbnail.',
    'media.thumbTooLarge': 'This thumbnail is too large.',
    'media.uploadGone': 'This upload is no longer open: send the file again.',
    'media.uploadOffset': 'This upload expects the bytes from {from}.',
    'media.uploadStep': 'This upload got out of step: send the file again.',
    'media.uploadPiece': 'This piece of the file has the wrong size.',
    'media.uploadBusy': 'This upload is already receiving a piece.',
    'media.uploadIncomplete': 'Part of this file is missing: send it again.',
};

export type MessageKey = keyof Messages;

export interface AppConfig {
    /** Lowercase id: SSO client id, cookie prefix, database file, localStorage prefix on the web side. */
    appId: string;
    /** The name people see: notifications, the Nextcloud folder, Telegram's device list. */
    appName: string;
    /** Port when PORT is unset (each app has its own in development). */
    port?: number;
    /**
     * The old prefix of this app's variables, read when the plain name is unset: with 'LOCK_',
     * SSO_ISSUER is read, then LOCK_SSO_ISSUER (Lock and Escale's deployments used prefixed names;
     * they keep working, and a deployment moves to the plain names at its own pace).
     */
    envPrefix?: string;
    /** Wording replaced (an app written in another language, or with its own tone). */
    messages?: Partial<Messages>;
    /**
     * Called for every message before the defaults: an app with several languages answers in its
     * reader's (Forge's i18n reads the request's language from its own AsyncLocalStorage). Undefined
     * falls back to `messages`, then to English.
     */
    translate?: (key: MessageKey, vars: Record<string, string>) => string | undefined;
}

let current: (AppConfig & { port: number; envPrefix: string }) | null = null;

/** Called once, first thing, by the app's src/app.ts. */
export function defineApp(config: AppConfig) {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(config.appId)) throw new Error('appId: lowercase letters, digits and dashes.');
    current = { port: 8080, envPrefix: '', ...config };
    return current;
}

/** The app's configuration; a clear error when src/app.ts wasn't imported first. */
export function app() {
    if (!current) throw new Error('defineApp() was not called: import ./app.ts first in src/index.ts and the tests.');
    return current;
}

/**
 * An environment variable: the plain name, else the app's old prefixed one (envPrefix). Empty counts
 * as unset: Docker Compose's `${NAME:-}` passes "" for a variable left out of .env, and the defaults
 * (the app id as SSO client, localhost as PUBLIC_URL…) must still apply then.
 */
export function env(name: string): string | undefined {
    const prefix = current?.envPrefix ?? '';
    return process.env[name] || (prefix ? process.env[prefix + name] : undefined) || undefined;
}

/** A message for people, in the app's words. */
export function msg(key: MessageKey, vars: Record<string, string> = {}): string {
    const c = current;
    const text = c?.translate?.(key, vars) ?? c?.messages?.[key] ?? EN[key];
    return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}
