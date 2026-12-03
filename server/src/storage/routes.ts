// /api/storage (signed in): the connections of this account, Google Drive, Telegram and Nextcloud. Status,
// connecting and disconnecting: what an app keeps there is its own business, built on driveFetch,
// useTelegram/telegramFiles and nextcloudFetch, and told of each connection through the hooks below.
// Google refuses to be framed (the Launcher shows the app in one), so the consent opens in a popup
// whose last page tells the app and closes itself.
//
//   GET    /                        -> each connection and its account (+ the app's own fields)
//   GET    /drive/connect           -> the consent page (a popup or a new tab)
//   GET    /drive/callback          -> the popup's last page: connected, or why not
//   POST   /drive/disconnect        { keepFiles? }
//   POST   /telegram/code   { phone }
//   POST   /telegram/signin { code }
//   POST   /telegram/password { password }
//   POST   /telegram/disconnect     { keepFiles? }
//   POST   /nextcloud/start { server } -> { login }: Nextcloud's sign-in page (a popup or a new tab)
//   GET    /nextcloud/flow  -> waiting, done or failed (this server polls Nextcloud meanwhile)
//   POST   /nextcloud/cancel
//   POST   /nextcloud/disconnect    { keepFiles? }
// An app adds its own routes (a favorite, the space used, sync now) in a router passed after this
// one to createServer({ storage: [storageRouter(), mine] }).
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { env } from '../config.ts';
import { fail } from '../fail.ts';
import { mac } from './secret.ts';
import { authUrl, connectDrive, disconnectDrive, driveAbout, driveAccount, driveConfigured } from './drive.ts';
import {
    telegramConfigured,
    telegramDisconnect,
    telegramPassword,
    telegramSendCode,
    telegramSignIn,
    telegramStatus,
} from './telegram.ts';
import {
    nextcloudCancel,
    nextcloudDisconnect,
    nextcloudFlow,
    nextcloudSpace,
    nextcloudStart,
    nextcloudStatus,
} from './nextcloud.ts';

export type Provider = 'drive' | 'telegram' | 'nextcloud';

export interface StorageOptions {
    /** The connections offered (default all three): the others answer 404 and say nothing in GET /. */
    providers?: Provider[];
    /** The space used and its limit on Drive and Nextcloud in GET / (asked at once, never blocking). */
    space?: boolean;
    /** Fields the app adds to an account in GET / (its sync state…). */
    account?: (owner: string, provider: Provider) => Record<string, unknown>;
    /** Fields the app adds to GET / (where new files go first, files kept on each…). */
    status?: (owner: string) => Record<string, unknown> | Promise<Record<string, unknown>>;
    /** A connection was just made (start syncing…). */
    onConnect?: (owner: string, provider: Provider) => void;
    /**
     * Before a connection is forgotten: `keepFiles` false means the person asked to delete what the
     * app put there (it still can, the connection is alive). Then the app forgets its caches.
     */
    onDisconnect?: (owner: string, provider: Provider, keepFiles: boolean) => void | Promise<void>;
    /**
     * The address Google sends the consent back to, when the app's Google client already lists
     * another one than /api/storage/drive/callback (Stash: /api/media/drive/callback). The app then
     * serves that path with the router's `driveCallback` handler (behind sign-in).
     */
    driveCallback?: string;
}

// The state binds Google's answer to this account's session, and expires
const STATE_TTL = 15 * 60 * 1000;

function makeState(sub: string) {
    const payload = Buffer.from(JSON.stringify({ t: Date.now(), n: randomBytes(9).toString('base64url') })).toString(
        'base64url'
    );
    return `${payload}.${mac('drive-state', `${sub}.${payload}`)}`;
}

function checkState(sub: string, state: unknown) {
    if (typeof state !== 'string') return false;
    const [payload = '', sig = ''] = state.split('.');
    const want = Buffer.from(mac('drive-state', `${sub}.${payload}`));
    if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), want)) return false;
    try {
        const { t } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { t: number };
        return Date.now() - t < STATE_TTL;
    } catch {
        return false;
    }
}

const redirectUri = (req: Request, path = '/api/storage/drive/callback') =>
    `${(env('PUBLIC_URL')?.trim() || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '')}${path}`;

/** The popup's last page: tells the app (its opener, or any of its tabs) and closes itself. */
function callbackPage(res: Response, ok: boolean, text: string) {
    const nonce = randomBytes(16).toString('base64');
    res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`
    );
    const msg = JSON.stringify({ type: 'storage-drive', ok, text }).replace(/</g, '\\u003c');
    const esc = text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    res.type('html').send(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google Drive</title>` +
            `<style nonce="${nonce}">body{font:15px system-ui;padding:24px;line-height:1.45}a{color:inherit}</style>` +
            `<p>${esc}</p><p><a href="/settings">Back to the app</a></p>` +
            `<script nonce="${nonce}">try{new BroadcastChannel('storage-drive').postMessage(${msg})}catch(e){}` +
            `try{opener&&opener.postMessage(${msg},location.origin)}catch(e){}${ok ? 'setTimeout(function(){close()},600)' : ''}</script>`
    );
}

export function storageRouter(opts: StorageOptions = {}): Router & { driveCallback: RequestHandler } {
    const offered = new Set<Provider>(opts.providers ?? ['drive', 'telegram', 'nextcloud']);
    const storage = Router();
    const keepFiles = (req: Request) => req.body?.keepFiles !== false;
    const connected = (owner: string, p: Provider) => opts.onConnect?.(owner, p);
    const extra = (owner: string, p: Provider) => opts.account?.(owner, p) ?? {};
    const back = (req: Request) => redirectUri(req, opts.driveCallback);

    // Every answer is this account's own; a connection the app doesn't offer isn't there
    storage.use((req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        const p = /^\/(drive|telegram|nextcloud)\//.exec(req.path)?.[1] as Provider | undefined;
        if (p && !offered.has(p)) throw fail(404, 'Not found.');
        next();
    });

    storage.get('/', async (req, res) => {
        const owner = req.user!.sub;
        const drive = offered.has('drive') ? driveAccount(owner) : null;
        const nc = offered.has('nextcloud') ? nextcloudStatus(owner) : null;
        const tg = offered.has('telegram') && telegramConfigured() ? telegramStatus(owner) : null;
        // The space left, when asked for: both at once, and a slow answer never blocks the page
        const [about, ncSpace] = opts.space
            ? await Promise.all([
                  drive && !drive.broken ? driveAbout(owner).catch(() => null) : null,
                  nc && !nc.error ? nextcloudSpace(owner) : null,
              ])
            : [null, null];
        const space = (s: { used: number | null; limit: number | null } | null) =>
            opts.space ? { used: s?.used ?? null, limit: s?.limit ?? null } : {};
        res.json({
            ...(offered.has('drive')
                ? {
                      drive: {
                          configured: driveConfigured(),
                          account:
                              drive && driveConfigured()
                                  ? {
                                        email: drive.email,
                                        name: drive.name,
                                        connected: drive.connected,
                                        error: drive.broken ? 'Google Drive refused access: connect it again.' : null,
                                        ...space(about),
                                        ...extra(owner, 'drive'),
                                    }
                                  : null,
                      },
                  }
                : {}),
            ...(offered.has('telegram')
                ? {
                      telegram: {
                          configured: telegramConfigured(),
                          account: tg ? { ...tg, ...extra(owner, 'telegram') } : null,
                      },
                  }
                : {}),
            // Nothing to set up on this server: the person names their own Nextcloud
            ...(offered.has('nextcloud')
                ? {
                      nextcloud: {
                          configured: true,
                          account: nc ? { ...nc, ...space(ncSpace), ...extra(owner, 'nextcloud') } : null,
                      },
                  }
                : {}),
            ...((await opts.status?.(owner)) ?? {}),
        });
    });

    // ---- Google Drive ----

    storage.get('/drive/connect', (req, res) => {
        if (!driveConfigured()) throw fail(404, 'Google Drive is not set up on this server.', 'drive_unconfigured');
        res.redirect(authUrl(makeState(req.user!.sub), back(req)));
    });

    // The consent's last stop: here, or at the app's own address (driveCallback)
    const driveCallback: RequestHandler = async (req, res) => {
        const owner = req.user!.sub;
        let ok = false;
        let text: string;
        try {
            if (!checkState(owner, req.query.state))
                throw fail(400, 'This connection expired or isn’t yours: try again.');
            if (req.query.error)
                throw fail(
                    400,
                    req.query.error === 'access_denied'
                        ? 'Google Drive was not connected: access was refused.'
                        : 'Google Drive was not connected.'
                );
            if (typeof req.query.code !== 'string') throw fail(400, 'Google Drive was not connected.');
            const acc = await connectDrive(owner, req.query.code, back(req));
            connected(owner, 'drive');
            ok = true;
            text = `Google Drive connected${acc.email ? ` (${acc.email})` : ''}.`;
        } catch (e) {
            text =
                e instanceof Error && (e as { status?: number }).status
                    ? e.message
                    : 'Google Drive was not connected: try again.';
            if (!(e as { status?: number }).status) console.error(e);
        }
        callbackPage(res, ok, text);
    };
    storage.get('/drive/callback', driveCallback);

    storage.post('/drive/disconnect', async (req, res) => {
        await opts.onDisconnect?.(req.user!.sub, 'drive', keepFiles(req));
        await disconnectDrive(req.user!.sub);
        res.json({ ok: true });
    });

    // ---- Telegram ----

    storage.post('/telegram/code', async (req, res) => {
        res.json(await telegramSendCode(req.user!.sub, req.body?.phone));
    });

    storage.post('/telegram/signin', async (req, res) => {
        const out = await telegramSignIn(req.user!.sub, req.body?.code);
        if (out.step === 'done') connected(req.user!.sub, 'telegram');
        res.json(out);
    });

    storage.post('/telegram/password', async (req, res) => {
        const out = await telegramPassword(req.user!.sub, req.body?.password);
        connected(req.user!.sub, 'telegram');
        res.json(out);
    });

    storage.post('/telegram/disconnect', async (req, res) => {
        await opts.onDisconnect?.(req.user!.sub, 'telegram', keepFiles(req));
        await telegramDisconnect(req.user!.sub);
        res.json({ ok: true });
    });

    // ---- Nextcloud ----

    storage.post('/nextcloud/start', async (req, res) => {
        res.json(await nextcloudStart(req.user!.sub, req.body?.server));
    });

    storage.get('/nextcloud/flow', (req, res) => {
        const f = nextcloudFlow(req.user!.sub);
        if (f.state === 'done') connected(req.user!.sub, 'nextcloud');
        res.json(f);
    });

    storage.post('/nextcloud/cancel', (req, res) => {
        nextcloudCancel(req.user!.sub);
        res.json({ ok: true });
    });

    storage.post('/nextcloud/disconnect', async (req, res) => {
        await opts.onDisconnect?.(req.user!.sub, 'nextcloud', keepFiles(req));
        await nextcloudDisconnect(req.user!.sub);
        res.json({ ok: true });
    });

    return Object.assign(storage, { driveCallback });
}
