// A small in-memory limit per key (an account, a phone number): at most `max` hits in a sliding
// window of `windowMs`. For actions that cost something outside this server on every call: a login
// code texted by Telegram, a request to a Nextcloud, an invite that lets an address in. Kept in
// memory: a restart forgets it, which only ever gives a little more room.
import { msg } from '../config.ts';
import { fail } from '../fail.ts';

export interface Limiter {
    /** Counts one hit for `key`; past the limit, throws a 429 saying how long to wait. */
    hit(key: string): void;
    /** Forgets every key (tests). */
    reset(): void;
}

export const waitText = (ms: number) => {
    const s = Math.ceil(ms / 1000);
    return s >= 90 ? `${Math.ceil(s / 60)} minutes` : `${Math.max(1, s)} seconds`;
};

export function rateLimit(opts: { max: number; windowMs: number; code?: string }): Limiter {
    const hits = new Map<string, number[]>();
    let sweptAt = Date.now();
    return {
        hit(key) {
            const now = Date.now();
            // Keys nobody used for a whole window go, so the map never grows with every account
            if (now - sweptAt > opts.windowMs) {
                sweptAt = now;
                for (const [k, v] of hits) if (!v.length || v[v.length - 1]! <= now - opts.windowMs) hits.delete(k);
            }
            const list = (hits.get(key) ?? []).filter((t) => t > now - opts.windowMs);
            if (list.length >= opts.max) {
                hits.set(key, list);
                throw fail(
                    429,
                    msg('http.tooMany', { wait: waitText(list[0]! + opts.windowMs - now) }),
                    opts.code ?? 'too_many'
                );
            }
            list.push(now);
            hits.set(key, list);
        },
        reset() {
            hits.clear();
        },
    };
}
