// Pictures fetched ahead of time, so the next one shows at once (the viewer's neighbours, a session's
// next pictures). Only pictures: a video is warmed by its poster, never by its bytes.
//
// Each page keeps its own preloader and tells it, on each move, which addresses come next (`want`,
// nearest first). It fetches them at low priority, two at a time, drops what is no longer wanted
// (the request is aborted), and remembers the last few it fetched (a small LRU that also keeps the
// Image objects alive: the browser's list of available images then hands them to the page's <img>
// without asking the network again, whatever the cache headers say).
//
// It never asks the API for anything: no history, no heartbeat, no Sync report. Fetching a picture
// isn't viewing it. The pages only pass addresses they are already allowed to show (their own list,
// already filtered), so nothing hidden is fetched.
//
// The connection decides how far ahead: offline nothing (a saved pack's blob: and data: pictures
// still decode), Save-Data nothing, 2G one picture.

/** The part of HTMLImageElement used here (a fake one in the tests). */
export interface ImgLike {
    src: string;
    decoding: string;
    fetchPriority?: string;
    onload: ((this: never, ev: never) => unknown) | null;
    onerror: ((this: never, ev: never) => unknown) | null;
    decode?: () => Promise<void>;
}

export interface ConnectionLike {
    saveData?: boolean;
    effectiveType?: string;
}

export interface PreloadEnv {
    makeImage: () => ImgLike;
    online: () => boolean;
    connection: () => ConnectionLike | undefined;
}

const browserEnv: PreloadEnv = {
    makeImage: () => new Image() as unknown as ImgLike,
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
    connection: () =>
        typeof navigator === 'undefined'
            ? undefined
            : (navigator as Navigator & { connection?: ConnectionLike }).connection,
};

/** How many of `wanted` pictures to fetch ahead on this connection. */
export function preloadBudget(wanted: number, online: boolean, conn: ConnectionLike | undefined): number {
    if (!online || conn?.saveData) return 0;
    if (conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') return Math.min(1, wanted);
    return wanted;
}

/** A picture on the device itself: free to decode, even offline or on Save-Data. */
const local = (url: string) => url.startsWith('blob:') || url.startsWith('data:');

interface Loading {
    img: ImgLike;
    done: Promise<boolean>;
    /** asked for by `ready`: the page shows it now, never cancelled */
    pinned: boolean;
    /** settles `done` (false: cancelled or failed) */
    settle: (ok: boolean) => void;
}

export interface Preloader {
    /** The addresses coming next, nearest first: fetches them (up to the budget), drops the rest. */
    want(urls: (string | null | undefined)[]): void;
    /** The picture about to be shown: fetched now at high priority and decoded. True once it can paint
     *  at once, false if it failed (the page then shows it the usual way, with its loader). */
    ready(url: string): Promise<boolean>;
    /** Fetched and kept already */
    isWarm(url: string): boolean;
    /** Stops everything (the page is left). */
    clear(): void;
    /** For the tests: what is being fetched now */
    readonly inFlight: string[];
}

export function createPreloader(opts: { concurrency?: number; keep?: number; env?: PreloadEnv } = {}): Preloader {
    const concurrency = opts.concurrency ?? 2;
    const keep = opts.keep ?? 12;
    const env = opts.env ?? browserEnv;
    // Map order is the LRU order: the oldest first
    const warm = new Map<string, ImgLike>();
    const loading = new Map<string, Loading>();
    let queue: string[] = [];

    function remember(url: string, img: ImgLike) {
        warm.delete(url);
        warm.set(url, img);
        while (warm.size > keep) warm.delete(warm.keys().next().value!);
    }

    function start(url: string, priority: 'low' | 'high'): Loading {
        const img = env.makeImage();
        img.decoding = 'async';
        img.fetchPriority = priority;
        let settle: (ok: boolean) => void = () => undefined;
        const done = new Promise<boolean>((resolve) => (settle = resolve));
        const l: Loading = { img, pinned: priority === 'high', done, settle };
        img.onload = () => {
            if (loading.get(url) === l) loading.delete(url);
            remember(url, img);
            settle(true);
            pump();
        };
        img.onerror = () => {
            if (loading.get(url) === l) loading.delete(url);
            settle(false);
            pump();
        };
        loading.set(url, l);
        img.src = url;
        return l;
    }

    function cancel(url: string) {
        const l = loading.get(url);
        if (!l || l.pinned) return;
        loading.delete(url);
        l.img.onload = null;
        l.img.onerror = null;
        // An empty src aborts the request
        l.img.src = '';
        l.settle(false);
    }

    /** Starts what the queue holds while there is room. The picture on screen (`ready`) goes first:
     *  nothing else starts while it loads, so it never shares the connection with what comes later. */
    function pump() {
        if ([...loading.values()].some((l) => l.pinned)) return;
        while (queue.length && loading.size < concurrency) {
            const url = queue.shift()!;
            if (warm.has(url) || loading.has(url)) continue;
            start(url, 'low');
        }
    }

    return {
        want(urls) {
            const seen = new Set<string>();
            const list: string[] = [];
            for (const u of urls)
                if (u && !seen.has(u)) {
                    seen.add(u);
                    list.push(u);
                }
            const net = list.filter((u) => !local(u));
            const budget = preloadBudget(net.length, env.online(), env.connection());
            const allowed = new Set([...net.slice(0, budget), ...list.filter(local)]);
            const next = list.filter((u) => allowed.has(u));
            for (const u of [...loading.keys()]) if (!allowed.has(u)) cancel(u);
            for (const u of next) if (warm.has(u)) remember(u, warm.get(u)!);
            queue = next.filter((u) => !warm.has(u) && !loading.has(u));
            pump();
        },
        async ready(url) {
            const w = warm.get(url);
            let img: ImgLike;
            if (w) img = w;
            else {
                const l = loading.get(url);
                if (l) l.pinned = true;
                const cur = l ?? start(url, 'high');
                if (!(await cur.done)) return false;
                img = cur.img;
            }
            try {
                await img.decode?.();
            } catch {
                // Decoding can fail on a detached image the browser dropped: the <img> still loads it
            }
            return true;
        },
        isWarm: (url) => warm.has(url),
        clear() {
            queue = [];
            for (const u of [...loading.keys()]) {
                const l = loading.get(u)!;
                l.pinned = false;
                cancel(u);
            }
        },
        get inFlight() {
            return [...loading.keys()];
        },
    };
}
