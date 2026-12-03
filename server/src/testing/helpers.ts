// Starts the app on a free port with a fresh database and the fake BlackLight SSO, and signs
// accounts in through the real /auth flow. An app's test/helpers.ts is one line:
//   export const startApp = (env = {}) => startKitApp({ entry: new URL('../src/index.ts', import.meta.url), env });
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { Express } from 'express';
import { fakeSso, CLIENT_SECRET, type FakeUser } from './fake-sso.ts';

export const USERS = {
    admin: { sub: 'sub-admin-0001', email: 'admin@example.com', email_verified: true, name: 'Admin' },
    friend: { sub: 'sub-friend-0002', email: 'friend@example.com', email_verified: true, name: 'Friend' },
    unverified: { sub: 'sub-unver-0003', email: 'unverified@example.com', email_verified: false, name: 'Unverified' },
} satisfies Record<string, FakeUser>;

export interface StartOptions<U extends Record<string, FakeUser>> {
    /** The app's src/index.ts: it calls defineApp() and createServer(), and exports `app`. */
    entry: URL | string;
    env?: Record<string, string>;
    /** The accounts of the fake SSO (default USERS); an app adds its own (co-writers, guests…). */
    users?: U;
    /** Called with the listening server (attach a WebSocket upgrade…). */
    onServer?: (server: Server) => void;
}

export async function startApp<U extends Record<string, FakeUser> = typeof USERS>(opts: StartOptions<U>) {
    const users = (opts.users ?? USERS) as U;
    Object.assign(process.env, {
        DATA_DIR: mkdtempSync(join(tmpdir(), 'kit-test-')),
        NO_LISTEN: '1',
        ADMINS: 'admin@example.com',
        ...opts.env,
    });
    const mod = (await import(String(opts.entry))) as { app: Express };
    const { app } = await import('../config.ts');
    const sso = await fakeSso(structuredClone(users), { clientId: app().appId });
    Object.assign(process.env, {
        SSO_ISSUER: sso.issuer,
        SSO_CLIENT_ID: app().appId,
        SSO_CLIENT_SECRET: CLIENT_SECRET,
        ...opts.env,
    });
    const server: Server = mod.app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    opts.onServer?.(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { sso: client } = await import('../auth/session.ts');
    client.publicUrl = base;

    async function signIn(who: keyof U & string, next = '/'): Promise<{ cookie: string; landed: string }> {
        const start = await fetch(`${base}/auth/login?next=${encodeURIComponent(next)}`, { redirect: 'manual' });
        const authorize = new URL(start.headers.get('location')!);
        authorize.searchParams.set('as', who);
        const back = await fetch(authorize, { redirect: 'manual' });
        const cb = await fetch(back.headers.get('location')!, { redirect: 'manual' });
        return {
            cookie: (cb.headers.get('set-cookie') ?? '').split(';')[0]!,
            landed: cb.headers.get('location') ?? '',
        };
    }
    const api = (cookie: string, path: string, init: RequestInit = {}) =>
        fetch(`${base}/api${path}`, {
            ...init,
            headers: { cookie, 'content-type': 'application/json', ...(init.headers ?? {}) },
        });

    return {
        base,
        signIn,
        api,
        close: () => (server.closeAllConnections(), server.close(), sso.close()),
    };
}
