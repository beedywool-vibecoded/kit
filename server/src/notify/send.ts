// Sending push notifications. Everything is asynchronous: a request never waits for, nor fails
// because of, a push. Discreet by default: the title is the app's name and the text neutral; a
// browser with "Show details" on gets the real title and text.
import webpush from 'web-push';
import { app } from '../config.ts';
import { vapid } from './vapid.ts';
import { dropEndpoint, markSent, subscribedOwners, subsOf, type PushSub } from './store.ts';
import { linkedOwners, relayToLauncher, viaLauncher } from './launcher.ts';

/** What the service worker receives (web/public/sw.js). */
export interface PushPayload {
    title: string;
    body: string;
    /** One notification per tag: the next one replaces it */
    tag: string;
    /** Page opened when the notification is tapped (a local path) */
    url: string;
}

export interface Notice {
    tag: string;
    url: string;
    /** Shown only to browsers with "Show details" on */
    title: string;
    body: string;
    /** Shown otherwise: never names anything, e.g. "Something changed" */
    neutral: string;
}

// Replaceable by the tests
export const sender = {
    /** HTTP status of the push service (2xx accepted, 404/410 subscription gone). */
    async send(sub: PushSub, payload: string, urgency: 'normal' | 'high', topic?: string): Promise<number> {
        const v = vapid();
        try {
            const r = await webpush.sendNotification(
                { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
                payload,
                {
                    vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey },
                    TTL: 24 * 3600,
                    urgency,
                    ...(topic ? { topic } : {}),
                    timeout: 15_000,
                }
            );
            return r.statusCode;
        } catch (e) {
            if (e instanceof webpush.WebPushError) return e.statusCode;
            throw e;
        }
    },
};

/** One delivery; a subscription the push service no longer knows is removed. `topic` (optional,
 *  32 URL-safe characters at most): a newer message with the same topic replaces one the push
 *  service still holds for an offline browser (Lock: one per box). */
export async function deliver(
    sub: PushSub,
    payload: PushPayload,
    urgency: 'normal' | 'high' = 'normal',
    topic?: string
): Promise<number> {
    let status: number;
    try {
        status = await sender.send(sub, JSON.stringify(payload), urgency, topic);
    } catch (e) {
        console.warn(`push: ${new URL(sub.endpoint).host} unreachable (${e instanceof Error ? e.message : String(e)})`);
        return 0;
    }
    if (status === 404 || status === 410) dropEndpoint(sub.endpoint);
    else if (status >= 200 && status < 300) markSent(sub.endpoint);
    else console.warn(`push: ${new URL(sub.endpoint).host} answered ${status}`);
    return status;
}

export const payloadFor = (sub: PushSub, n: Notice): PushPayload =>
    sub.details
        ? {
              title: n.title.slice(0, 80) || app().appName,
              body: n.body.slice(0, 200) || n.neutral,
              tag: n.tag,
              url: n.url,
          }
        : { title: app().appName, body: n.neutral, tag: n.tag, url: n.url };

/** Notify an account: through its linked Launcher when there is one (launcher.ts), else every
 *  browser it turned notifications on in. When no Launcher took it (unlinked there, unreachable),
 *  the browsers get it all the same. Never throws, never blocks the caller. */
export function notifyUser(user: string, n: Notice) {
    void (async () => {
        if (viaLauncher(user)) {
            const statuses = await relayToLauncher(user, n);
            if (statuses.some((s) => s >= 200 && s < 300)) return;
        }
        await Promise.all(subsOf(user).map((sub) => deliver(sub, payloadFor(sub, n))));
    })().catch((e: unknown) => console.warn('notify:', e));
}

/** Every owner a notification can reach (a browser subscribed, or a Launcher linked). */
export const notifiableOwners = () => [...new Set([...subscribedOwners(), ...linkedOwners()])];
