// /api/push (signed in): this browser's subscription to notifications. notifyRouter(options): the
// owner of a subscription (default the account) and the test notification's words are the app's.
//   GET  /key                                  -> { publicKey }
//   POST /subscribe   { subscription, details? } -> { subscribed: true, details }
//   POST /status      { endpoint }               -> { subscribed, details }
//   POST /unsubscribe { endpoint }               -> { subscribed: false }
//   POST /test        { endpoint }               -> { status } (HTTP status of the push service)
//   Through the Launcher (launcher.ts, launcher docs/notifications.md):
//   GET    /launcher               -> { available, linked, details }
//   POST   /launcher { key }       -> linked: this account's notifications go through it
//   PUT    /launcher { details }   -> { details }
//   POST   /launcher/test          -> sent through every linked Launcher
//   DELETE /launcher               -> unlinked here: the app pushes to the browsers again
import { Router, type Request } from 'express';
import { app, msg } from '../config.ts';
import { fail } from '../fail.ts';
import { vapid } from './vapid.ts';
import { deleteSub, getSub, saveSub } from './store.ts';
import { deliver } from './send.ts';
import {
    addLauncherLink,
    isKey,
    launcherLinks,
    launcherOrigin,
    relayToLauncher,
    removeLauncherLinks,
    setLauncherDetails,
} from './launcher.ts';

// Browsers' push services only: the server never posts to an address a client picked
const PUSH_HOSTS = [
    /^fcm\.googleapis\.com$/,
    /^android\.googleapis\.com$/,
    /(^|\.)push\.services\.mozilla\.com$/,
    /\.notify\.windows\.com$/,
    /(^|\.)push\.apple\.com$/,
];

export function validEndpoint(v: unknown): string {
    if (typeof v !== 'string' || v.length > 2000) throw fail(400, msg('push.invalid'));
    let u: URL;
    try {
        u = new URL(v);
    } catch {
        throw fail(400, msg('push.invalid'));
    }
    // A plain host only, and the address exactly as parsed: web-push sends with Node's older URL
    // parser, which reads `https://10.0.0.5;.push.apple.com/` as host 10.0.0.5
    if (
        u.protocol !== 'https:' ||
        u.port ||
        u.username ||
        u.password ||
        !/^[a-z0-9.-]+$/.test(u.hostname) ||
        u.href !== v ||
        !PUSH_HOSTS.some((h) => h.test(u.hostname))
    )
        throw fail(400, msg('push.unsupported'));
    return v;
}

export const keyOf = (v: unknown, bytes: number) => {
    if (typeof v !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(v) || Buffer.from(v, 'base64url').length !== bytes)
        throw fail(400, msg('push.invalid'));
    return v.replace(/=+$/, '');
};

export interface TestNotice {
    title: string;
    body: string;
    url?: string;
}

export interface PushOptions {
    /** Who the subscription belongs to (default: the signed-in account's sub). */
    ownerOf?: (req: Request) => string;
    /** The test notification, in the app's words (default: the app's name, "Notifications are on").
     *  A function when it depends on the request (Lock: a keyholder link's test opens its own page). */
    testNotice?: TestNotice | ((req: Request) => TestNotice);
    /** "Show details" for a browser not subscribed yet, as /status answers it (the web's
     *  `pushDetailsDefault` says the same). Default false */
    detailsDefault?: boolean;
}

export function notifyRouter(opts: PushOptions = {}) {
    const push = Router();
    const owner = opts.ownerOf ?? ((req: Request) => req.user!.sub);
    const test = (req: Request) => {
        const t = typeof opts.testNotice === 'function' ? opts.testNotice(req) : opts.testNotice;
        return {
            title: t?.title ?? app().appName,
            body: t?.body ?? msg('push.testBody'),
            url: t?.url ?? '/settings',
        };
    };

    push.get('/key', (_req, res) => {
        res.json({ publicKey: vapid().publicKey });
    });

    push.post('/subscribe', (req, res) => {
        const s = (req.body?.subscription ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
        const details = req.body?.details === true;
        saveSub(owner(req), {
            endpoint: validEndpoint(s.endpoint),
            p256dh: keyOf(s.keys?.p256dh, 65),
            auth: keyOf(s.keys?.auth, 16),
            details,
        });
        res.json({ subscribed: true, details });
    });

    push.post('/status', (req, res) => {
        const sub = typeof req.body?.endpoint === 'string' ? getSub(owner(req), req.body.endpoint) : null;
        res.json({ subscribed: Boolean(sub), details: sub?.details ?? opts.detailsDefault ?? false });
    });

    push.post('/unsubscribe', (req, res) => {
        if (typeof req.body?.endpoint === 'string') deleteSub(owner(req), req.body.endpoint);
        res.json({ subscribed: false });
    });

    push.post('/test', async (req, res) => {
        const sub = typeof req.body?.endpoint === 'string' ? getSub(owner(req), req.body.endpoint) : null;
        if (!sub) throw fail(404, msg('push.off'));
        const status = await deliver(sub, { ...test(req), tag: 'test' });
        if (status === 404 || status === 410) throw fail(410, msg('push.gone'), 'push_gone');
        // 0: no answer at all, the server can't reach the browser's push service (firewall, no internet)
        if (status === 0) throw fail(502, msg('push.unreachable', { host: new URL(sub.endpoint).host }));
        if (!(status >= 200 && status < 300)) throw fail(409, msg('push.refused', { status: String(status) }));
        res.json({ status });
    });

    push.get('/launcher', (req, res) => {
        const links = launcherLinks(owner(req));
        res.json({
            available: Boolean(launcherOrigin()),
            linked: links.length > 0,
            details: links.some((l) => l.details),
        });
    });

    push.post('/launcher', (req, res) => {
        if (!launcherOrigin()) throw fail(409, msg('push.noLauncherOrigin', { app: app().appName }));
        if (!isKey(req.body?.key)) throw fail(400, msg('push.badLink'));
        addLauncherLink(owner(req), req.body.key);
        res.json({ linked: true });
    });

    push.put('/launcher', (req, res) => {
        setLauncherDetails(owner(req), req.body?.details === true);
        res.json({ details: req.body?.details === true });
    });

    push.post('/launcher/test', async (req, res) => {
        const t = test(req);
        const statuses = await relayToLauncher(owner(req), { ...t, neutral: t.body, tag: 'test' });
        if (!statuses.length) throw fail(404, msg('push.notLinked'));
        if (!statuses.some((s) => s >= 200 && s < 300))
            throw fail(502, msg(statuses.includes(410) ? 'push.launcherUnlinked' : 'push.launcherUnreachable'));
        res.json({ ok: true });
    });

    push.delete('/launcher', (req, res) => {
        removeLauncherLinks(owner(req));
        res.json({ linked: false });
    });

    return push;
}
